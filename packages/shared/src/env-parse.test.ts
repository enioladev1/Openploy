import { describe, expect, it } from "vitest";
import { formatEnvFileText, parseEnvFileText } from "./env-parse";

describe("parseEnvFileText", () => {
  it("parses simple KEY=VALUE lines", () => {
    expect(parseEnvFileText("FOO=bar\nBAZ=qux")).toEqual([
      { key: "FOO", value: "bar" },
      { key: "BAZ", value: "qux" },
    ]);
  });

  it("skips blank lines and comment lines", () => {
    const text = "FOO=bar\n\n# a comment\nBAZ=qux\n";
    expect(parseEnvFileText(text)).toEqual([
      { key: "FOO", value: "bar" },
      { key: "BAZ", value: "qux" },
    ]);
  });

  it("only splits on the first = so values may contain =", () => {
    expect(parseEnvFileText("CONN=postgres://user:pass@host/db?sslmode=require")).toEqual([
      { key: "CONN", value: "postgres://user:pass@host/db?sslmode=require" },
    ]);
  });

  it("strips matching surrounding quotes from the value", () => {
    expect(parseEnvFileText('FOO="bar baz"\nBAR=\'single quoted\'')).toEqual([
      { key: "FOO", value: "bar baz" },
      { key: "BAR", value: "single quoted" },
    ]);
  });

  it("does not strip mismatched quotes", () => {
    expect(parseEnvFileText(`FOO="bar'`)).toEqual([{ key: "FOO", value: `"bar'` }]);
  });

  it("trims whitespace around key and value", () => {
    expect(parseEnvFileText("  FOO  =  bar  ")).toEqual([{ key: "FOO", value: "bar" }]);
  });

  it("skips a line with no = at all", () => {
    expect(parseEnvFileText("FOO=bar\nnotanenvline\nBAZ=qux")).toEqual([
      { key: "FOO", value: "bar" },
      { key: "BAZ", value: "qux" },
    ]);
  });

  it("allows an empty value", () => {
    expect(parseEnvFileText("FOO=")).toEqual([{ key: "FOO", value: "" }]);
  });

  it("returns an empty array for empty or all-comment input", () => {
    expect(parseEnvFileText("")).toEqual([]);
    expect(parseEnvFileText("# just a comment\n# another")).toEqual([]);
  });
});

describe("formatEnvFileText", () => {
  it("round-trips through parseEnvFileText", () => {
    const entries = [
      { key: "FOO", value: "bar" },
      { key: "BAZ", value: "qux" },
    ];
    expect(parseEnvFileText(formatEnvFileText(entries))).toEqual(entries);
  });
});

import { parseEnvFile, renderEnvFileText } from "./env-parse";

describe("parseEnvFile and renderEnvFileText", () => {
  const values = (text: string) => parseEnvFile(text).entries;

  it("finds the same variables as parseEnvFileText", () => {
    const text = "# top\nFOO=bar\n\n  BAZ = \"qux y\"  \nnot a variable\nQ='x'\nEMPTY=\n";
    expect(values(text)).toEqual(parseEnvFileText(text));
  });

  it.each([
    ["comments and blank lines in between", "# Database\nDB_HOST=localhost\n\n\n# App\nAPP_NAME=Openploy\n"],
    ["two blank lines between variables", "APP_NAME=x\n\n\nOTHER=y"],
    ["spaces around =", "KEY = value\n  INDENTED=1\nTRAILING=2   "],
    ["quotes", 'A="has spaces"\nB=\'single\'\nC=plain'],
    ["empty values", "A=\nB=   \nC=\"\""],
    ["a line that is not a variable", "just some notes\nA=1"],
    ["windows line endings", "A=1\r\n\r\n# c\r\nB=2\r\n"],
    ["a comment that looks like a variable", "# OLD_KEY=old\nNEW_KEY=new"],
    ["an empty text", ""],
  ])("gives back exactly what was typed: %s", (_label, text) => {
    const { entries, layout } = parseEnvFile(text);
    expect(renderEnvFileText(entries, layout)).toBe(text);
  });

  it("keeps lines in the order they were written, not the order the variables are stored in", () => {
    const { layout } = parseEnvFile("APP_NAME=a\nB=b\nC=c\nDB_USERNAME=d");
    const stored = [
      { key: "DB_USERNAME", value: "d" },
      { key: "C", value: "c" },
      { key: "APP_NAME", value: "a" },
      { key: "B", value: "b" },
    ];
    expect(renderEnvFileText(stored, layout)).toBe("APP_NAME=a\nB=b\nC=c\nDB_USERNAME=d");
  });

  it("shows a changed value in the same place, and keeps its quotes", () => {
    const { layout } = parseEnvFile('# note\nTOKEN = "old"\n');
    expect(renderEnvFileText([{ key: "TOKEN", value: "new" }], layout)).toBe('# note\nTOKEN = "new"\n');
  });

  it("drops the quotes rather than break the value when it now contains that quote", () => {
    const { layout } = parseEnvFile('A="x"');
    expect(renderEnvFileText([{ key: "A", value: 'say "hi"' }], layout)).toBe('A=say "hi"');
  });

  it("drops a variable that was removed, and puts a new one at the end, above a final newline", () => {
    const { layout } = parseEnvFile("A=1\nGONE=2\nB=3\n");
    const stored = [
      { key: "B", value: "3" },
      { key: "A", value: "1" },
      { key: "ADDED", value: "9" },
    ];
    expect(renderEnvFileText(stored, layout)).toBe("A=1\nB=3\nADDED=9\n");
  });

  it("lists variables in the given order when there is no layout yet", () => {
    expect(renderEnvFileText([{ key: "A", value: "1" }, { key: "B", value: "2" }], null)).toBe("A=1\nB=2");
  });

  it("never stores a value in the layout", () => {
    const { layout } = parseEnvFile('SECRET="hunter2"\nOTHER=topsecret');
    expect(JSON.stringify(layout)).not.toContain("hunter2");
    expect(JSON.stringify(layout)).not.toContain("topsecret");
  });
});
