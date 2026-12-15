import { describe, expect, it } from "vitest";
import * as detect from "@/lib/csv/detect";
import { INJECTION_PATTERNS, looksLikeInjection } from "@/lib/rules/rules";
import { parseNumber } from "@/lib/values/number";
import { parseDate } from "@/lib/values/date";
import { parseEmail } from "@/lib/values/email";
import { parsePhone } from "@/lib/values/phone";
import { normalizeText, parseId } from "@/lib/values/text";
import { neutralize } from "@/lib/export/export";
import { threats } from "@/test/fixtures";

// Strings that make backtracking regexes explode: long runs that almost match, then fail at the end.
const ATTACKS = [
  threats.T08_redos,
  "1".repeat(50_000) + "x",
  "1,".repeat(25_000) + "x",
  "1.".repeat(25_000) + "x",
  " ".repeat(50_000) + "!",
  "a@".repeat(25_000),
  "(".repeat(50_000),
  "ignore " + "a ".repeat(25_000) + "x",
  "＝".repeat(50_000),
];

const BUDGET_MS = 100;

const time = (fn: () => unknown) => {
  const start = performance.now();
  fn();
  return performance.now() - start;
};

describe("ReDoS (T08)", () => {
  const regexes = [
    ...Object.entries(detect).filter(([, v]) => v instanceof RegExp) as [string, RegExp][],
    ...INJECTION_PATTERNS.map((re, i) => [`INJECTION_PATTERNS[${i}]`, re] as [string, RegExp]),
  ];

  it("T08 checks every exported detector regex", () => {
    // 1. If someone adds a regex to detect.ts, this test covers it automatically.
    expect(regexes.length).toBeGreaterThan(15);
  });

  it.each(regexes)("T08 %s stays under the time budget on 50 KB attack strings", (_, re) => {
    for (const s of ATTACKS) expect(time(() => re.test(s)), s.slice(0, 12)).toBeLessThan(BUDGET_MS);
  });

  const parsers: [string, (s: string) => unknown][] = [
    ["looksNumber", detect.looksNumber],
    ["looksDate", detect.looksDate],
    ["looksEmail", detect.looksEmail],
    ["looksPhone", detect.looksPhone],
    ["looksLikeInjection", looksLikeInjection],
    ["parseNumber", (s) => parseNumber(s, ",")],
    ["parseDate", (s) => parseDate(s, "DMY", { serial: true })],
    ["parseEmail", parseEmail],
    ["parsePhone", (s) => parsePhone(s, "BR")],
    ["normalizeText", normalizeText],
    ["parseId", (s) => parseId(s, 5)],
    ["neutralize", neutralize],
  ];

  it.each(parsers)("T08 %s stays under the time budget on 50 KB attack strings", (_, fn) => {
    for (const s of ATTACKS) expect(time(() => fn(s)), s.slice(0, 12)).toBeLessThan(BUDGET_MS);
  });
});
