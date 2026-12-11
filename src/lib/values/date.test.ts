import { describe, expect, it } from "vitest";
import { inferDateOrder, parseDate } from "./date";
import { cells } from "@/test/fixtures";

describe("dates: day-first or month-first (C28)", () => {
  it("C28 reads a column as day-first when a value has a day over 12", () => {
    // 1. "15/03/2025" can only be 15 March, so the column is DD/MM.
    expect(inferDateOrder(["03/04/2025", "15/03/2025"])).toBe("DMY");
  });

  it("C28 reads a column as month-first when a value has a day over 12 in second place", () => {
    // 1. "01/15/2024" can only be 15 January, so the column is MM/DD.
    expect(inferDateOrder(["01/15/2024", "02/03/2024"])).toBe("MDY");
  });

  it("C28 gives no answer without evidence", () => {
    // 1. Every value fits both orders, so we refuse to decide for the whole column.
    expect(inferDateOrder(["03/04/2025", "12/11/2025", "2025-01-01"])).toBeNull();
  });

  it("C28 flags an ambiguous date with both readings instead of guessing", () => {
    // 1. "03/04/2025" is 3 April in Brazil and 4 March in the US.
    // 2. With no evidence in the column, a person picks: we return both ISO readings.
    expect(parseDate(cells.C28_ambiguous_date, null)).toEqual({
      kind: "ambiguous",
      readings: ["2025-04-03", "2025-03-04"],
    });
  });

  it("C28 uses the column order once it is known", () => {
    // 1. In a day-first column, 03/04/2025 is 3 April.
    expect(parseDate("03/04/2025", "DMY")).toMatchObject({ kind: "ok", value: "2025-04-03" });
    expect(parseDate("03/04/2025", "MDY")).toMatchObject({ kind: "ok", value: "2025-03-04" });
  });

  it("C28 does not call a date ambiguous when both readings are the same day", () => {
    // 1. "05/05/2025" is 5 May either way.
    expect(parseDate("05/05/2025", null)).toMatchObject({ kind: "ok", value: "2025-05-05" });
  });
});

describe("dates: formats (C29–C33)", () => {
  it.each([
    ["2025-03-04", "2025-03-04"],
    ["Mar 4, 2025", "2025-03-04"],
    ["4-Mar-25", "2025-03-04"],
    ["4 mar 2025", "2025-03-04"],
    ["04/03/2025", "2025-03-04"],
  ])("C29 turns %s into ISO %s", (input, iso) => {
    // 1. Mixed formats in one column become one format: ISO 8601, YYYY-MM-DD.
    expect(parseDate(input, "DMY")).toMatchObject({ kind: "ok", value: iso });
  });

  it("C30 converts an Excel serial number in a date column", () => {
    // 1. 45720 is how Excel stores 2025-03-04 when the cell lost its date format.
    // 2. We count from 1899-12-30, which corrects Excel's fake 29 Feb 1900.
    expect(parseDate(cells.C30_excel_serial, null, { serial: true })).toMatchObject({
      kind: "ok",
      value: "2025-03-04",
      note: expect.stringMatching(/Excel serial/),
    });
  });

  it("C30 leaves numbers alone when serials are not allowed", () => {
    // 1. Outside a date column, 45720 is just a number.
    expect(parseDate("45720", null)).toEqual({ kind: "invalid", reason: "not a date" });
  });

  it("C31 expands a two-digit year and says so", () => {
    // 1. "04/03/25" becomes 2025; "75" would become 1975. The pivot is in the reason.
    expect(parseDate(cells.C31_two_digit_year, "DMY")).toMatchObject({
      kind: "ok",
      value: "2025-03-04",
      note: expect.stringMatching(/two-digit year/),
    });
    expect(parseDate("04/03/75", "DMY")).toMatchObject({ value: "1975-03-04" });
  });

  it.each(cells.C32_iso_tz)("C32 keeps %s exactly, offset included", (input) => {
    // 1. A timestamp with a zone is already unambiguous ISO 8601.
    // 2. We never shift it to the browser's time zone.
    expect(parseDate(input, null)).toEqual({ kind: "ok", value: input });
  });

  it.each(cells.C33_impossible)("C33 rejects the impossible date %s", (input) => {
    // 1. 30 February, 31 April and 29 February 1900 never happened.
    expect(parseDate(input, "DMY")).toEqual({ kind: "invalid", reason: "impossible date" });
  });
});
