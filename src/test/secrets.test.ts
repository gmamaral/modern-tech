import { describe, expect, it } from "vitest";
import { existsSync, globSync, readFileSync } from "node:fs";

const KEY_NAMES = ["ANTHROPIC_API_KEY", "OPENAI_API_KEY", "OPENROUTER_API_KEY"];
const KEY_SHAPES = /sk-ant-[\w-]{10,}|sk-or-[\w-]{10,}|sk-proj-[\w-]{10,}/;

const source = globSync("src/**/*.{ts,tsx}").filter((f) => !/\.test\.tsx?$/.test(f));
const read = (f: string) => readFileSync(f, "utf8");

describe("secret exposure (T11)", () => {
  it("T11 never uses a NEXT_PUBLIC_ variable, so no env value is inlined into the browser bundle", () => {
    for (const f of source) expect(read(f), f).not.toContain("NEXT_PUBLIC_");
  });

  it("T11 reads keys and imports provider SDKs only in server-only modules", () => {
    // 1. Any file that touches a key or an SDK must import "server-only": the build fails if a browser module imports it.
    const sensitive = source.filter((f) => {
      const text = read(f);
      return KEY_NAMES.some((k) => text.includes(k)) || /from "(?:@anthropic-ai\/sdk|openai)"/.test(text);
    });
    expect(sensitive).toEqual(["src/lib/ai/providers.ts"]);
    for (const f of sensitive) expect(read(f)).toMatch(/^import "server-only";/m);
  });

  it("T11 client components never import the provider module", () => {
    const client = source.filter((f) => read(f).startsWith('"use client"'));
    expect(client.length).toBeGreaterThan(0);
    for (const f of client) expect(read(f), f).not.toContain("ai/providers");
  });

  it("T11 commits only an empty .env.example, and git ignores every other .env file", () => {
    for (const line of read(".env.example").split("\n").filter((l) => /^[A-Z_]+=/.test(l)))
      expect(line, "values must be empty").toMatch(/=$/);
    expect(read(".gitignore")).toMatch(/^\.env\*$/m);
  });

  it.skipIf(!existsSync(".next/static"))("T11 the built browser bundle holds no key names or key-shaped strings", () => {
    // 1. Runs after `npm run build`: greps every file the browser can download.
    const files = globSync(".next/static/**/*.{js,css,html,json}");
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) {
      const text = read(f);
      for (const k of KEY_NAMES) expect(text.includes(k), `${k} in ${f}`).toBe(false);
      expect(KEY_SHAPES.test(text), f).toBe(false);
    }
  });
});
