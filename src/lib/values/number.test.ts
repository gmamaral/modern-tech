import { describe, expect, it } from "vitest";
import { inferDecimal, parseNumber } from "./number";
import { cells } from "@/test/fixtures";

describe("numbers: which mark is the decimal (C21)", () => {
  it("C21 reads a pt-BR column as comma-decimal", () => {
    // 1. "1.234,56" and "980,00": the comma comes last, so it is the decimal mark.
    expect(inferDecimal(["1.234,56", "980,00", "2.450,00"])).toBe(",");
  });

  it("C21 reads a US column as dot-decimal", () => {
    // 1. "$1,249.00" and "39.9": here the dot is the decimal mark.
    expect(inferDecimal(["$1,249.00", "39.9", "24.99"])).toBe(".");
  });

  it("C21 gives no answer when the column has no evidence", () => {
    // 1. "1,234" alone could be either; we don't pick.
    expect(inferDecimal(["1,234", "12"])).toBeNull();
  });
});

describe("numbers: parsing values (C21–C26)", () => {
  it.each([
    [cells.C21_numbers.br, ",", "1234.56"],
    [cells.C21_numbers.us, ".", "1234.56"],
    ["R$ 1.234,56", ",", "1234.56"],
    ["$1,234.56", ".", "1234.56"],
    ["USD 12", ".", "12"],
    ["12 €", ",", "12"],
    ["(1,234.00)", ".", "-1234"],
    ["(150,00)", ",", "-150"],
    ["12%", ".", "12"],
    ["12,5 %", ",", "12.5"],
    ["'123", ".", "123"],
    ['="123"', ".", "123"],
    ["1.5E+3", ".", "1500"],
    ["1.234.567", ",", "1234567"],
  ])("C21–C26 parses %s (decimal %s) as %s", (input, decimal, expected) => {
    // 1. Separators, currency, percent, parentheses and Excel text guards are presentation.
    // 2. We keep the plain number, so the column sorts and sums correctly.
    expect(parseNumber(input, decimal as "," | ".")).toMatchObject({ kind: "ok", value: expected });
  });

  it("C22 C23 names the currency and percent it removed", () => {
    // 1. The unit is information, so the reason keeps it even though the value drops it.
    expect(parseNumber("R$ 980,00", ",")).toMatchObject({ currency: "R$" });
    expect(parseNumber("12%", ".")).toMatchObject({ percent: true });
  });

  it.each([cells.C21_numbers.ambiguousComma, cells.C21_numbers.ambiguousDot])(
    "C21 flags %s as ambiguous with both readings when the column gives no evidence",
    (input) => {
      // 1. "1,234" is one thousand two hundred and thirty-four in the US, about one in Brazil.
      // 2. With no evidence we never guess: we return both readings for a person to choose.
      expect(parseNumber(input, null)).toEqual({ kind: "ambiguous", readings: ["1234", "1.234"] });
    },
  );

  it("C21 uses the column's decimal mark to settle 1,234", () => {
    // 1. In a US column, "1,234" is a thousands separator.
    expect(parseNumber("1,234", ".")).toMatchObject({ kind: "ok", value: "1234" });
    // 2. In a pt-BR column it is a decimal comma.
    expect(parseNumber("1,234", ",")).toMatchObject({ kind: "ok", value: "1.234" });
  });

  it("rejects text that is not a number", () => {
    // 1. Words are not numbers; the format rule reports them later.
    expect(parseNumber("about ten", ".")).toEqual({ kind: "invalid" });
  });
});
