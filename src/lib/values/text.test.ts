import { describe, expect, it } from "vitest";
import { normalizeText, padIdWidth, parseId } from "./text";
import { cells } from "@/test/fixtures";

describe("text (C16)", () => {
  it("C16 turns smart quotes and dashes into plain ones", () => {
    // 1. Word processors swap " and ' for curly versions; they break matching and exports.
    expect(normalizeText(cells.C16_smart)).toBe('"Acme" O\'Brien - HQ');
  });

  it("C16 collapses runs of spaces inside text", () => {
    expect(normalizeText("Ana   Souza")).toBe("Ana Souza");
  });

  it("returns null when nothing changes", () => {
    // 1. No suggestion is made for text that is already clean.
    expect(normalizeText("Acme")).toBeNull();
  });
});

describe("IDs (C25, C26, C27)", () => {
  it("C27 learns the usual width of a zero-padded ID column", () => {
    // 1. Most IDs are 5 digits with leading zeros, so Excel dropped zeros from the short ones.
    expect(padIdWidth(["00041", "00042", "43", "00044"])).toBe(5);
  });

  it("C27 has no width when the column was never zero-padded", () => {
    expect(padIdWidth(["41", "42", "143"])).toBeNull();
  });

  it("C27 restores the lost zeros", () => {
    // 1. "43" in a 5-wide column was "00043" before a spreadsheet treated it as a number.
    expect(parseId("43", 5)).toEqual({ kind: "ok", value: "00043" });
  });

  it("C26 removes Excel text guards", () => {
    // 1. '123 and ="123" were ways to keep Excel from reformatting; the value is 123.
    expect(parseId(cells.C26_text_number[0], null)).toEqual({ kind: "ok", value: "123" });
    expect(parseId(cells.C26_text_number[1], null)).toEqual({ kind: "ok", value: "123" });
  });

  it("C25 flags an ID destroyed by scientific notation", () => {
    // 1. "1.23457E+11" kept 6 of 12 digits. No rule can bring them back.
    expect(parseId(cells.C25_scientific, null)).toEqual({ kind: "damaged" });
  });
});
