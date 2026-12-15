import { describe, expect, it } from "vitest";
import { globSync, readFileSync } from "node:fs";

// Proved outside the unit tests: T16 by `npm run audit` and the committed lockfile (SECURITY.md).
const PROVED_ELSEWHERE = new Set(["T16"]);

const ids = (file: string, prefix: "C" | "T") =>
  [...new Set(readFileSync(file, "utf8").match(new RegExp(`\\*\\*${prefix}\\d{2}\\b`, "g")) ?? [])].map((m) => m.slice(2));

const tests = [...globSync("src/**/*.test.{ts,tsx}"), ...globSync("e2e/**/*.spec.ts")]
  .filter((f) => !f.endsWith("ids.test.ts"))
  .map((f) => readFileSync(f, "utf8"))
  .join("\n");

describe("every researched issue and threat has a test", () => {
  it.each([
    ["docs/csv-issues.md", "C"],
    ["docs/security-research.md", "T"],
  ] as const)("%s: each ID appears in a test", (file, prefix) => {
    const all = ids(file, prefix);
    // 1. The docs list C01–C44 and T01–T19; a typo in the heading format would make this list short.
    expect(all.length).toBeGreaterThan(15);
    // 2. Grep the tests for each ID: a missing one means a documented measure has no proof.
    const missing = all.filter((id) => !PROVED_ELSEWHERE.has(id) && !new RegExp(`\\b${id}\\b`).test(tests));
    expect(missing).toEqual([]);
  });
});
