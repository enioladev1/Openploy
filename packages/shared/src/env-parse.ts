import { z } from "zod";

export interface ParsedEnvEntry {
  key: string;
  value: string;
}

/**
 * One line of the env editor's text, kept so the text can be shown back
 * exactly as it was written. A "raw" line is everything that isn't a variable:
 * comments, blank lines, and lines with no "=". An "entry" line remembers how a
 * variable was written around its value - what came before it (indent, the key,
 * spaces around "="), the quote it was wrapped in, and any trailing spaces - but
 * never the value itself, which lives (encrypted) with the variable.
 */
export const envLayoutLineSchema = z.discriminatedUnion("t", [
  z.object({ t: z.literal("raw"), text: z.string().max(65536).regex(/^[^\n]*$/) }),
  z.object({
    t: z.literal("entry"),
    key: z.string().min(1).max(200),
    pre: z.string().max(1000).regex(/^[^\n]*$/),
    quote: z.enum(["", '"', "'"]),
    post: z.string().max(1000).regex(/^[^\n]*$/),
  }),
]);
export type EnvLayoutLine = z.infer<typeof envLayoutLineSchema>;

export const envLayoutSchema = z.array(envLayoutLineSchema).max(5000);
export type EnvLayout = z.infer<typeof envLayoutSchema>;

/**
 * Parses pasted .env-style text (KEY=VALUE per line) for the bulk env var
 * editor. Follows common dotenv conventions: blank lines and #-comments are
 * skipped, only the first "=" splits key from value (so values may contain
 * "="), and a value wrapped in matching quotes has them stripped.
 */
export function parseEnvFileText(text: string): ParsedEnvEntry[] {
  const entries: ParsedEnvEntry[] = [];

  for (const rawLine of text.split("\n")) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;

    const eqIndex = line.indexOf("=");
    if (eqIndex === -1) continue;

    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();

    const isQuoted =
      value.length >= 2 &&
      ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")));
    if (isQuoted) value = value.slice(1, -1);

    if (key) entries.push({ key, value });
  }

  return entries;
}

/** Inverse of parseEnvFileText, for rendering the current stored values back into the textarea. */
export function formatEnvFileText(entries: ParsedEnvEntry[]): string {
  return entries.map((entry) => `${entry.key}=${entry.value}`).join("\n");
}

/**
 * Like parseEnvFileText, but also keeps the layout (see EnvLayoutLine) so
 * renderEnvFileText can give the same text back. The variables it finds are
 * exactly the ones parseEnvFileText finds.
 */
export function parseEnvFile(text: string): { entries: ParsedEnvEntry[]; layout: EnvLayout } {
  const entries: ParsedEnvEntry[] = [];
  const layout: EnvLayout = [];

  for (const rawLine of text.split("\n")) {
    const trimmed = rawLine.trim();
    const eqIndex = rawLine.indexOf("=");
    const key = eqIndex === -1 ? "" : rawLine.slice(0, eqIndex).trim();
    if (!trimmed || trimmed.startsWith("#") || !key) {
      layout.push({ t: "raw", text: rawLine });
      continue;
    }

    const afterEquals = rawLine.slice(eqIndex + 1);
    const leading = afterEquals.slice(0, afterEquals.length - afterEquals.trimStart().length);
    const core = afterEquals.slice(leading.length);
    const valueText = core.trimEnd();
    const post = core.slice(valueText.length);

    const quote = valueText.length >= 2 && (valueText[0] === '"' || valueText[0] === "'") && valueText.endsWith(valueText[0]!) ? valueText[0]! : "";
    const value = quote ? valueText.slice(1, -1) : valueText;

    entries.push({ key, value });
    layout.push({ t: "entry", key, pre: rawLine.slice(0, eqIndex + 1) + leading, quote: quote as "" | '"' | "'", post });
  }

  return { entries, layout };
}

/**
 * Builds the editor text from the variables as stored plus the layout saved
 * with them. Lines come out in the order they were written; a variable that
 * has since been removed drops out, and one the layout doesn't know (added
 * another way, such as from a template) goes at the end. With no layout, the
 * variables are simply listed in the order given.
 */
export function renderEnvFileText(entries: readonly ParsedEnvEntry[], layout: EnvLayout | null | undefined): string {
  const valueByKey = new Map(entries.map((entry) => [entry.key, entry.value]));
  const placed = new Set<string>();
  const lines: string[] = [];

  for (const line of layout ?? []) {
    if (line.t === "raw") {
      lines.push(line.text);
      continue;
    }
    const value = valueByKey.get(line.key);
    if (value === undefined) continue;
    placed.add(line.key);
    // Keep the original quotes, unless the value now contains that quote and would no longer read back the same.
    const quote = line.quote && !value.includes(line.quote) ? line.quote : "";
    lines.push(`${line.pre}${quote}${value}${quote}${line.post}`);
  }

  const unplaced = entries.filter((entry) => !placed.has(entry.key)).map((entry) => `${entry.key}=${entry.value}`);
  // A text that ended with a newline ends in an empty line; new variables go above it, not after it.
  const last = lines.length - 1;
  if (unplaced.length > 0 && last >= 0 && lines[last] === "") lines.splice(last, 0, ...unplaced);
  else lines.push(...unplaced);

  return lines.join("\n");
}
