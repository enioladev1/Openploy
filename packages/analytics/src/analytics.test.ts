import { describe, expect, it } from "vitest";
import {
  AnalyticsAggregator,
  MAX_KEYS_PER_BUCKET,
  classifyUserAgent,
  isPageView,
  lookupCountry,
  normalizeIp,
  pageKey,
  parseAccessLogLine,
  referrerKey,
} from "./index";

const DOMAIN_ID = "018e5a3e-0000-7000-8000-0000000000d1";
const SERVICE_ID = "svc-1";
const CHROME_MAC =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";
const SAFARI_IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";

function logLine(overrides: Record<string, unknown> = {}) {
  return JSON.stringify({
    ClientHost: "8.8.8.8",
    DownstreamContentSize: 1234,
    DownstreamStatus: 200,
    Duration: 25_000_000,
    RequestHost: "app.example.com",
    RequestMethod: "GET",
    RequestPath: "/pricing",
    RouterName: `router-${DOMAIN_ID}@file`,
    StartUTC: "2026-12-19T10:15:30.123456789Z",
    "request_User-Agent": CHROME_MAC,
    "request_Referer": "https://news.ycombinator.com/item?id=1",
    "request_Accept": "text/html,application/xhtml+xml",
    ...overrides,
  });
}

describe("parseAccessLogLine", () => {
  it("reads a service request, converting nanoseconds and recovering the domain id", () => {
    expect(parseAccessLogLine(logLine())).toEqual({
      domainId: DOMAIN_ID,
      at: new Date("2026-12-19T10:15:30.123Z"),
      clientIp: "8.8.8.8",
      host: "app.example.com",
      method: "GET",
      path: "/pricing",
      status: 200,
      bytes: 1234,
      durationMs: 25,
      userAgent: CHROME_MAC,
      referer: "https://news.ycombinator.com/item?id=1",
      accept: "text/html,application/xhtml+xml",
    });
  });

  it("ignores Traefik's own routers and the platform dashboard", () => {
    expect(parseAccessLogLine(logLine({ RouterName: "web-to-websecure@internal" }))).toBeNull();
    expect(parseAccessLogLine(logLine({ RouterName: "router-platform-dashboard@file" }))).toBeNull();
    expect(parseAccessLogLine(logLine({ RouterName: `router-${DOMAIN_ID}@docker` }))).toBeNull();
  });

  it("ignores Traefik's ordinary text log lines and malformed JSON", () => {
    expect(parseAccessLogLine('time="2026-12-19T10:00:00Z" level=info msg="Configuration loaded"')).toBeNull();
    expect(parseAccessLogLine("{not json")).toBeNull();
    expect(parseAccessLogLine("[]")).toBeNull();
    expect(parseAccessLogLine("")).toBeNull();
  });

  it("rejects entries with a bad time, status or client", () => {
    expect(parseAccessLogLine(logLine({ StartUTC: "yesterday" }))).toBeNull();
    expect(parseAccessLogLine(logLine({ DownstreamStatus: 0 }))).toBeNull();
    expect(parseAccessLogLine(logLine({ DownstreamStatus: "200" }))).toBeNull();
    expect(parseAccessLogLine(logLine({ ClientHost: "" }))).toBeNull();
  });

  it("drops the query string and fragment, so tokens in URLs are never kept", () => {
    expect(parseAccessLogLine(logLine({ RequestPath: "/login?token=SECRET123&next=/admin" }))!.path).toBe("/login");
    expect(parseAccessLogLine(logLine({ RequestPath: "/?token=SECRET123" }))!.path).toBe("/");
    expect(parseAccessLogLine(logLine({ RequestPath: "/docs#section?x=1" }))!.path).toBe("/docs");
    expect(parseAccessLogLine(logLine({ RequestPath: "?only=query" }))!.path).toBe("/");
    // A long path followed by a query: the query is gone, the path is capped.
    const parsed = parseAccessLogLine(logLine({ RequestPath: `/${"a".repeat(700)}?token=SECRET123` }))!;
    expect(parsed.path).toHaveLength(500);
    expect(parsed.path).not.toContain("SECRET");
  });

  it("caps field lengths and refuses oversized lines", () => {
    const long = "a".repeat(5000);
    const parsed = parseAccessLogLine(logLine({ "request_User-Agent": long, RequestPath: `/${long}` }));
    expect(parsed!.userAgent).toHaveLength(300);
    expect(parsed!.path).toHaveLength(500);
    expect(parseAccessLogLine(logLine({ "request_Referer": "x".repeat(20_000) }))).toBeNull();
  });

  it("does not trust wrong types", () => {
    const parsed = parseAccessLogLine(logLine({ DownstreamContentSize: "big", Duration: {}, "request_User-Agent": 5 }));
    expect(parsed).toMatchObject({ bytes: 0, durationMs: 0, userAgent: "" });
  });
});

describe("classifyUserAgent", () => {
  it("recognises browsers, systems and devices", () => {
    expect(classifyUserAgent(CHROME_MAC)).toEqual({ isBot: false, browser: "Chrome", os: "macOS", device: "Desktop" });
    expect(classifyUserAgent(SAFARI_IPHONE)).toEqual({ isBot: false, browser: "Safari", os: "iOS", device: "Mobile" });
    expect(classifyUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0 Safari/537.36 Edg/126.0")).toMatchObject({
      browser: "Edge",
      os: "Windows",
    });
    expect(classifyUserAgent("Mozilla/5.0 (X11; Linux x86_64; rv:127.0) Gecko/20100101 Firefox/127.0")).toMatchObject({
      browser: "Firefox",
      os: "Linux",
    });
    expect(classifyUserAgent("Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 Chrome/126.0 Safari/537.36").device).toBe("Tablet");
    expect(classifyUserAgent("Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/126.0 Mobile Safari/537.36").device).toBe("Mobile");
  });

  it("flags crawlers, scripts, scanners and missing user agents as bots", () => {
    for (const ua of [
      "",
      "Googlebot/2.1 (+http://www.google.com/bot.html)",
      "Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)",
      "curl/8.4.0",
      "python-requests/2.31.0",
      "Go-http-client/1.1",
      "Mozilla/5.0 (X11; Linux x86_64) HeadlessChrome/126.0 Safari/537.36",
      "UptimeRobot/2.0",
      "Mozilla/5.0 (compatible; AhrefsBot/7.0)",
    ]) {
      expect(classifyUserAgent(ua).isBot, ua).toBe(true);
    }
  });

  it("does not mistake an ordinary browser for a bot", () => {
    expect(classifyUserAgent(CHROME_MAC).isBot).toBe(false);
    expect(classifyUserAgent(SAFARI_IPHONE).isBot).toBe(false);
  });
});

describe("page helpers", () => {
  it("counts only successful HTML GETs for pages, not assets or API calls", () => {
    expect(isPageView("GET", "/pricing", "text/html,*/*", 200)).toBe(true);
    expect(isPageView("GET", "/old", "text/html", 301)).toBe(true);
    expect(isPageView("GET", "/app.js", "text/html", 200)).toBe(false);
    expect(isPageView("GET", "/logo.PNG", "text/html", 200)).toBe(false);
    expect(isPageView("GET", "/api/users", "application/json", 200)).toBe(false);
    expect(isPageView("POST", "/form", "text/html", 200)).toBe(false);
    expect(isPageView("GET", "/missing", "text/html", 404)).toBe(false);
  });

  it("treats /about and /about/ as one page", () => {
    expect(pageKey("/about/")).toBe("/about");
    expect(pageKey("/")).toBe("/");
    expect(pageKey("/" + "a".repeat(400))).toHaveLength(200);
  });

  it("reduces a referrer to its site, and own-site navigation to direct", () => {
    expect(referrerKey("https://www.google.com/search?q=x", "app.example.com")).toBe("google.com");
    expect(referrerKey("", "app.example.com")).toBe("Direct / none");
    expect(referrerKey("https://app.example.com/home", "app.example.com")).toBe("Direct / none");
    expect(referrerKey("android-app://com.google.android.gm", "app.example.com")).toBe("Direct / none");
    expect(referrerKey("not a url", "app.example.com")).toBe("Direct / none");
  });
});

describe("country lookup", () => {
  it("resolves public addresses offline", () => {
    expect(lookupCountry("8.8.8.8")).toBe("US");
    expect(lookupCountry("1.1.1.1")).toBe("AU");
    expect(lookupCountry("::ffff:8.8.8.8")).toBe("US");
  });

  it("returns null for private, local and invalid addresses", () => {
    expect(lookupCountry("10.0.0.5")).toBeNull();
    expect(lookupCountry("127.0.0.1")).toBeNull();
    expect(lookupCountry("not-an-ip")).toBeNull();
  });

  it("normalizes mapped and bracketed addresses", () => {
    expect(normalizeIp("::ffff:1.2.3.4")).toBe("1.2.3.4");
    expect(normalizeIp("[2001:db8::1]")).toBe("2001:db8::1");
  });
});

describe("AnalyticsAggregator", () => {
  function aggregator() {
    return new AnalyticsAggregator({ lookupCountry, saltForDay: (day) => `salt-${day}` });
  }
  const entry = (overrides: Record<string, unknown> = {}) => parseAccessLogLine(logLine(overrides))!;

  it("totals requests, page views, bytes, errors and time per hour", () => {
    const agg = aggregator();
    agg.add(SERVICE_ID, entry());
    agg.add(SERVICE_ID, entry({ RequestPath: "/app.js", request_Accept: "*/*" }));
    agg.add(SERVICE_ID, entry({ DownstreamStatus: 404 }));
    agg.add(SERVICE_ID, entry({ DownstreamStatus: 502 }));
    const { hourly } = agg.result();
    expect(hourly).toHaveLength(1);
    expect(hourly[0]).toMatchObject({
      serviceId: SERVICE_ID,
      bucket: new Date("2026-12-19T10:00:00.000Z"),
      requests: 4,
      pageviews: 1,
      botRequests: 0,
      bytes: 4 * 1234,
      status4xx: 1,
      status5xx: 1,
      durationMsSum: 100,
    });
  });

  it("counts bots separately and keeps them out of visitors and breakdowns", () => {
    const agg = aggregator();
    agg.add(SERVICE_ID, entry({ "request_User-Agent": "Googlebot/2.1" }));
    const { hourly, breakdown, visitors } = agg.result();
    expect(hourly[0]).toMatchObject({ requests: 0, botRequests: 1, pageviews: 0 });
    expect(breakdown).toHaveLength(0);
    expect(visitors).toHaveLength(0);
  });

  it("breaks page views down by page, referrer, browser, system and device", () => {
    const agg = aggregator();
    agg.add(SERVICE_ID, entry());
    agg.add(SERVICE_ID, entry({ RequestPath: "/pricing/" }));
    agg.add(SERVICE_ID, entry({ RequestPath: "/", "request_User-Agent": SAFARI_IPHONE, request_Referer: "" }));
    const rows = new Map(agg.result().breakdown.map((r) => [`${r.dimension}:${r.key}`, r.count]));
    expect(rows.get("page:/pricing")).toBe(2);
    expect(rows.get("page:/")).toBe(1);
    expect(rows.get("referrer:ycombinator.com")).toBeUndefined();
    expect(rows.get("referrer:news.ycombinator.com")).toBe(2);
    expect(rows.get("referrer:Direct / none")).toBe(1);
    expect(rows.get("browser:Chrome")).toBe(2);
    expect(rows.get("os:iOS")).toBe(1);
    expect(rows.get("device:Mobile")).toBe(1);
  });

  it("counts one visitor once per day, with their country, and never stores the IP", () => {
    const agg = aggregator();
    agg.add(SERVICE_ID, entry());
    agg.add(SERVICE_ID, entry({ StartUTC: "2026-12-19T11:00:00Z" }));
    agg.add(SERVICE_ID, entry({ ClientHost: "1.1.1.1" }));
    const { visitors } = agg.result();
    expect(visitors).toHaveLength(2);
    const us = visitors.find((v) => v.country === "US")!;
    expect(us.firstSeen).toEqual(new Date("2026-12-19T10:15:30.123Z"));
    expect(us.lastSeen).toEqual(new Date("2026-12-19T11:00:00.000Z"));
    expect(JSON.stringify(visitors)).not.toContain("8.8.8.8");
    expect(JSON.stringify(visitors)).not.toContain("Mozilla");
  });

  it("gives the same person a different hash each day, and on each service", () => {
    const agg = aggregator();
    agg.add(SERVICE_ID, entry());
    agg.add(SERVICE_ID, entry({ StartUTC: "2026-12-20T10:00:00Z" }));
    agg.add("svc-2", entry());
    const hashes = agg.result().visitors.map((v) => v.hash);
    expect(new Set(hashes).size).toBe(3);
  });

  it("folds keys past the per-hour cap into (other) so strangers can't grow storage without bound", () => {
    const agg = aggregator();
    for (let i = 0; i < MAX_KEYS_PER_BUCKET + 25; i++) agg.add(SERVICE_ID, entry({ RequestPath: `/random-${i}` }));
    const pages = agg.result().breakdown.filter((r) => r.dimension === "page");
    expect(pages).toHaveLength(MAX_KEYS_PER_BUCKET + 1);
    expect(pages.find((r) => r.key === "(other)")!.count).toBe(25);
  });
});
