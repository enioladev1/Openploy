import Image from "next/image";
import { HugeiconsIcon } from "@hugeicons/react";
import type { IconSvgElement } from "@hugeicons/react";
import { Database02Icon, Layers01Icon, SourceCodeIcon } from "@hugeicons/core-free-icons";
import { TEMPLATE_CATALOG } from "@openploy/shared";
import { cn } from "@/lib/utils";

const SERVICE_TYPE_ICONS: Record<string, IconSvgElement> = {
  application: SourceCodeIcon,
  database: Database02Icon,
  compose: Layers01Icon,
};

const ENGINE_LOGOS: Record<string, string> = {
  postgres: "/logos/postgresql.png",
  mysql: "/logos/mysql.png",
  mariadb: "/logos/mariadb.png",
  redis: "/logos/redis.png",
  clickhouse: "/logos/clickhouse.png",
  mongodb: "/logos/mongodb.png",
};

const TEMPLATE_LOGOS: Record<string, string> = Object.fromEntries(
  TEMPLATE_CATALOG.flatMap((t) => (t.logo ? [[t.id, t.logo] as const] : [])),
);

interface ServiceIconProps {
  type: string;
  engine: string | null;
  templateId: string | null;
  /** Edge length in px. */
  size?: number;
  /** Accessible name; omit when a visible name sits right next to the icon. */
  label?: string;
  className?: string;
}

/** A template's own artwork fills the tile; a database engine's logo sits inset; anything else gets its type icon. */
export function ServiceIcon({ type, engine, templateId, size = 32, label, className }: ServiceIconProps) {
  const logo = templateId ? TEMPLATE_LOGOS[templateId] : engine ? ENGINE_LOGOS[engine] : undefined;
  const inner = templateId ? size : Math.round(size * 0.55);

  return (
    <span
      title={label}
      className={cn(
        "flex shrink-0 items-center justify-center overflow-hidden rounded-xl bg-background ring-1 ring-foreground/10",
        className,
      )}
      style={{ width: size, height: size }}
    >
      {logo ? (
        <Image src={logo} alt={label ?? ""} width={inner} height={inner} className="object-cover" />
      ) : (
        <HugeiconsIcon
          icon={SERVICE_TYPE_ICONS[type] ?? SourceCodeIcon}
          size={Math.round(size * 0.5)}
          strokeWidth={1.75}
          className="text-foreground/70"
          aria-label={label}
          aria-hidden={label ? undefined : true}
        />
      )}
    </span>
  );
}
