import { describe, expect, it } from "vitest";
import { inferCountry, parsePhone } from "./phone";
import { cells } from "@/test/fixtures";

describe("phones (C34, C35)", () => {
  it("C34 takes the default country from the column's numbers that have a +code", () => {
    // 1. Most numbers that carry a country code are +55, so local numbers are Brazilian.
    expect(inferCountry(["+55 11 98765-4321", "(11) 91234-5678", "+55 21 99876-5432", "+1 650 555 0101"])).toBe("BR");
  });

  it("C34 gives no default country when no number has a +code", () => {
    // 1. Without evidence we don't assume a country.
    expect(inferCountry(["(11) 91234-5678", "11 3456-7890"])).toBeNull();
  });

  it.each([
    ["(11) 98765-4321", "BR", "+5511987654321"],
    ["+55 11 98765 4321", null, "+5511987654321"],
    ["11 3456-7890", "BR", "+551134567890"],
    ["415.555.0134", "US", "+14155550134"],
    ["+1-212-555-0188 ext. 12", null, "+12125550188;ext=12"],
  ])("C34 formats %s as E.164 %s", (input, country, expected) => {
    // 1. Punctuation and spacing vary; E.164 is one canonical form: +, country code, digits.
    // 2. An extension is kept after ";ext=", so it is not lost.
    expect(parsePhone(input, country as "BR" | "US" | null)).toEqual({ kind: "ok", value: expected });
  });

  it("C34 flags a local number when the country is unknown instead of guessing", () => {
    // 1. "555.123.4567" could be from many countries; we ask instead of picking one.
    expect(parsePhone("555.123.4567", null)).toEqual({ kind: "no_country" });
  });

  it("C35 flags a phone destroyed by Excel's scientific notation", () => {
    // 1. "5.51199E+12" kept only 6 significant digits; the rest are gone for good.
    // 2. We can't repair it, so we say it needs re-exporting from the source.
    expect(parsePhone(cells.C35_phone_scientific, "BR")).toEqual({ kind: "damaged" });
  });

  it("rejects something that can't be a phone number", () => {
    // 1. Too few digits for any country.
    expect(parsePhone("12-34", "BR")).toEqual({ kind: "invalid" });
  });
});
