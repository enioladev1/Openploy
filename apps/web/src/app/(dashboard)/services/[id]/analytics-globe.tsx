"use client";

import { geoBounds, geoContains, geoOrthographic, geoPath, type GeoPermissibleObjects } from "d3-geo";
import { useTheme } from "next-themes";
import { useEffect, useMemo, useRef, useState } from "react";
import { type CountryFeature, countryName, featureCenter, visitorColor } from "@/lib/analytics-geo";

interface CountryVisitors {
  code: string;
  visitors: number;
}

const PALETTE = {
  light: { sphere: "#e7e7e7", land: "#cdcdcd", border: "#e7e7e7", low: "#bfdbfe", high: "#1d4ed8", hover: "#737373" },
  dark: { sphere: "#262626", land: "#454545", border: "#262626", low: "#1e3a8a", high: "#60a5fa", hover: "#a3a3a3" },
} as const;

/** Degrees per second while it turns on its own; degrees per pixel while it is dragged. */
const SPIN = 8;
const DRAG = 0.3;
const RESUME_AFTER_MS = 4000;
const MAX_TILT = 70;

let geometryRequest: Promise<CountryFeature[]> | null = null;

/** The country shapes are a static file; fetched once per page view, kept for later tab switches. */
function loadCountries(): Promise<CountryFeature[]> {
  geometryRequest ??= fetch("/geo/countries.geo.json")
    .then((response) => {
      if (!response.ok) throw new Error("Could not load the map");
      return response.json() as Promise<{ features: CountryFeature[] }>;
    })
    .then((collection) => collection.features.filter((feature) => feature.properties.iso2 !== "AQ"))
    .catch((error) => {
      geometryRequest = null;
      throw error;
    });
  return geometryRequest;
}

interface View {
  /** Rotation in degrees: [longitude shift, latitude tilt]. */
  lambda: number;
  phi: number;
  dragging: boolean;
  /** Time (performance.now) from which it may turn on its own again. */
  autoFrom: number;
  hovered: string | null;
}

/**
 * A flat 2D canvas drawn with an orthographic projection. One loop owns the
 * rotation and runs only while something moves, so it stays smooth on any
 * machine (the earlier WebGL version rendered 175 meshes per frame).
 */
export default function AnalyticsGlobe({ countries }: { countries: CountryVisitors[] }) {
  const { resolvedTheme } = useTheme();
  const palette = PALETTE[resolvedTheme === "dark" ? "dark" : "light"];

  const wrapperRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const [features, setFeatures] = useState<CountryFeature[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [tooltip, setTooltip] = useState<{ code: string; x: number; y: number } | null>(null);

  const view = useRef<View>({ lambda: 0, phi: -15, dragging: false, autoFrom: 0, hovered: null });
  const redraw = useRef<() => void>(() => {});

  const visitorsByCode = useMemo(() => new Map(countries.map((c) => [c.code, c.visitors])), [countries]);
  const max = countries[0]?.visitors ?? 0;
  const topCode = countries[0]?.code;

  // What the drawing loop reads; updated on every render so the loop itself never restarts.
  const paint = useRef({ palette, visitorsByCode, max });
  paint.current = { palette, visitorsByCode, max };

  useEffect(() => {
    loadCountries().then(setFeatures, () => setFailed(true));
  }, []);

  useEffect(() => {
    const element = wrapperRef.current;
    if (!element) return;
    const measure = () => {
      const width = element.clientWidth;
      const height = element.clientHeight;
      setSize((previous) => (previous && previous.width === width && previous.height === height ? previous : { width, height }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const bounds = useMemo(() => (features ? features.map((f) => geoBounds(f as unknown as GeoPermissibleObjects)) : null), [features]);

  // Face the country with the most visitors.
  useEffect(() => {
    if (!features || !topCode) return;
    const feature = features.find((f) => f.properties.iso2 === topCode);
    const center = feature ? featureCenter(feature) : null;
    if (center) {
      view.current.lambda = -center.lng;
      view.current.phi = -Math.max(-MAX_TILT, Math.min(MAX_TILT, center.lat));
      redraw.current();
    }
  }, [features, topCode]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !size || !features || !bounds) return;
    const context = canvas.getContext("2d");
    if (!context) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(size.width * dpr);
    canvas.height = Math.round(size.height * dpr);
    const radius = Math.max(40, Math.min(size.width, size.height) / 2 - 6);
    const projection = geoOrthographic().scale(radius).translate([size.width / 2, size.height / 2]).clipAngle(90);
    const path = geoPath(projection, context);
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let frame = 0;
    let wake: ReturnType<typeof setTimeout> | undefined;
    let last = 0;

    const draw = () => {
      const { palette: colors, visitorsByCode: visits, max: busiest } = paint.current;
      const state = view.current;
      projection.rotate([state.lambda, state.phi]);
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      context.clearRect(0, 0, size.width, size.height);

      context.beginPath();
      path({ type: "Sphere" });
      context.fillStyle = colors.sphere;
      context.fill();

      // Countries without visitors share one path and one fill.
      context.beginPath();
      for (const feature of features) {
        if (!visits.get(feature.properties.iso2)) path(feature as unknown as GeoPermissibleObjects);
      }
      context.fillStyle = colors.land;
      context.fill();
      context.lineWidth = 0.6;
      context.strokeStyle = colors.border;
      context.stroke();

      for (const feature of features) {
        const count = visits.get(feature.properties.iso2) ?? 0;
        if (!count) continue;
        context.beginPath();
        path(feature as unknown as GeoPermissibleObjects);
        context.fillStyle = visitorColor(count, busiest, colors.low, colors.high);
        context.fill();
        context.stroke();
      }

      const hovered = state.hovered && features.find((f) => f.properties.iso2 === state.hovered);
      if (hovered) {
        context.beginPath();
        path(hovered as unknown as GeoPermissibleObjects);
        context.lineWidth = 1.5;
        context.strokeStyle = colors.hover;
        context.stroke();
      }
    };

    const turning = (now: number) => !reduceMotion && !view.current.dragging && now >= view.current.autoFrom;

    const tick = (now: number) => {
      frame = 0;
      const state = view.current;
      if (turning(now)) {
        // Time-based and capped, so a slow frame or a returning tab never makes it jump.
        const elapsed = last ? Math.min(now - last, 50) : 0;
        state.lambda += (SPIN * elapsed) / 1000;
        last = now;
      } else {
        last = 0;
      }
      draw();
      if (turning(now)) frame = requestAnimationFrame(tick);
      else if (!reduceMotion && !state.dragging) {
        clearTimeout(wake);
        wake = setTimeout(schedule, Math.max(0, state.autoFrom - now) + 16);
      }
    };

    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(tick);
    };
    redraw.current = schedule;
    schedule();

    const featureAt = (x: number, y: number): string | null => {
      const point = projection.invert?.([x, y]);
      if (!point || !Number.isFinite(point[0]) || !Number.isFinite(point[1])) return null;
      // Only measure the sphere's own disc, not the corners of the canvas.
      if (Math.hypot(x - size.width / 2, y - size.height / 2) > radius) return null;
      const [lng, lat] = point;
      for (let i = 0; i < features.length; i++) {
        const [[west, south], [east, north]] = bounds[i]!;
        if (lat < south || lat > north) continue;
        if (west <= east ? lng < west || lng > east : lng < west && lng > east) continue;
        if (geoContains(features[i] as unknown as GeoPermissibleObjects, point)) return features[i]!.properties.iso2;
      }
      return null;
    };

    let pointerX = 0;
    let pointerY = 0;
    const local = (event: PointerEvent) => {
      const box = canvas.getBoundingClientRect();
      return { x: event.clientX - box.left, y: event.clientY - box.top };
    };
    const setHover = (code: string | null, x: number, y: number) => {
      if (view.current.hovered !== code) {
        view.current.hovered = code;
        schedule();
      }
      setTooltip((previous) => {
        if (!code) return previous ? null : previous;
        return { code, x, y };
      });
    };

    const onDown = (event: PointerEvent) => {
      canvas.setPointerCapture(event.pointerId);
      ({ x: pointerX, y: pointerY } = local(event));
      view.current.dragging = true;
      setHover(null, 0, 0);
    };
    const onMove = (event: PointerEvent) => {
      const { x, y } = local(event);
      const state = view.current;
      if (state.dragging) {
        state.lambda += (x - pointerX) * DRAG;
        state.phi = Math.max(-MAX_TILT, Math.min(MAX_TILT, state.phi - (y - pointerY) * DRAG));
        pointerX = x;
        pointerY = y;
        schedule();
      } else {
        setHover(featureAt(x, y), x, y);
      }
    };
    const onUp = (event: PointerEvent) => {
      if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
      view.current.dragging = false;
      view.current.autoFrom = performance.now() + RESUME_AFTER_MS;
      schedule();
    };
    const onLeave = () => setHover(null, 0, 0);

    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerup", onUp);
    canvas.addEventListener("pointercancel", onUp);
    canvas.addEventListener("pointerleave", onLeave);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(wake);
      redraw.current = () => {};
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointercancel", onUp);
      canvas.removeEventListener("pointerleave", onLeave);
    };
  }, [size, features, bounds]);

  // New data or a theme change: repaint (and keep turning if it is).
  useEffect(() => {
    redraw.current();
  }, [palette, visitorsByCode, max]);

  const hoveredVisitors = tooltip ? (visitorsByCode.get(tooltip.code) ?? 0) : 0;

  return (
    <div ref={wrapperRef} className="relative h-full min-h-[320px] w-full overflow-hidden">
      {failed && <p className="absolute inset-0 flex items-center justify-center text-sm text-muted-foreground">The map could not be loaded.</p>}
      {size && features && (
        <canvas
          ref={canvasRef}
          role="img"
          aria-label="Globe showing where visitors come from"
          style={{ width: size.width, height: size.height, touchAction: "pan-y" }}
          className="cursor-grab active:cursor-grabbing"
        />
      )}
      {tooltip && (
        <div
          className="pointer-events-none absolute z-10 rounded-xl bg-neutral-900/90 px-2.5 py-1.5 text-xs font-medium text-white"
          style={{ left: Math.min(tooltip.x + 12, Math.max(0, (size?.width ?? 0) - 150)), top: tooltip.y + 12 }}
        >
          {countryName(tooltip.code)}
          <div className="font-normal opacity-70">
            {hoveredVisitors > 0 ? `${hoveredVisitors.toLocaleString()} visitor${hoveredVisitors === 1 ? "" : "s"}` : "No visitors"}
          </div>
        </div>
      )}
    </div>
  );
}
