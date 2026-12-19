/** How one audit-log detail (e.g. `upserted: [...]`) should be shown. */
export type MetadataDisplay =
  | { kind: "inline"; text: string }
  /** Collapsed behind a toggle: a list of short items, e.g. the names of 60 env vars. */
  | { kind: "list"; items: string[] }
  /** Collapsed behind a toggle: long text or a nested object, shown as-is. */
  | { kind: "text"; text: string };

const INLINE_LIST_MAX_ITEMS = 3;
const INLINE_MAX_CHARS = 60;
const LONG_TEXT_CHARS = 80;

function stringify(value: unknown): string {
  return typeof value === "object" && value !== null ? JSON.stringify(value) : String(value);
}

/**
 * Short values stay inline next to their key; anything long (a big list of
 * names, a long string, a nested object) goes behind a toggle so one audit
 * entry can't fill the page.
 */
export function classifyMetadataValue(value: unknown): MetadataDisplay {
  if (Array.isArray(value)) {
    if (value.length === 0) return { kind: "inline", text: "none" };
    const allPrimitive = value.every((item) => typeof item !== "object" || item === null);
    if (!allPrimitive) return { kind: "text", text: JSON.stringify(value, null, 2) };

    const items = value.map(stringify);
    const joined = items.join(", ");
    if (items.length <= INLINE_LIST_MAX_ITEMS && joined.length <= INLINE_MAX_CHARS) return { kind: "inline", text: joined };
    return { kind: "list", items };
  }

  if (typeof value === "object" && value !== null) {
    if (Object.keys(value).length === 0) return { kind: "inline", text: "none" };
    const compact = JSON.stringify(value);
    return compact.length <= INLINE_MAX_CHARS ? { kind: "inline", text: compact } : { kind: "text", text: JSON.stringify(value, null, 2) };
  }

  const text = stringify(value);
  return text.length > LONG_TEXT_CHARS ? { kind: "text", text } : { kind: "inline", text };
}
