import { describe, expect, it } from "vitest";
import { inferBooleanStyle, parseBoolean } from "./boolean";

describe("booleans (C40)", () => {
  it("C40 keeps the column's own style instead of forcing true/false", () => {
    // 1. Most of this column says sim/não, so that is the style a Brazilian team expects.
    const style = inferBooleanStyle(["sim", "não", "sim", "Y", "1", "no"]);
    expect(style).toEqual(["sim", "não"]);
    // 2. The odd ones out are suggested in that style.
    expect(parseBoolean("Y", style)).toEqual({ kind: "ok", value: "sim" });
    expect(parseBoolean("1", style)).toEqual({ kind: "ok", value: "sim" });
    expect(parseBoolean("no", style)).toEqual({ kind: "ok", value: "não" });
    expect(parseBoolean("nao", style)).toEqual({ kind: "ok", value: "não" });
  });

  it("C40 keeps the column's casing", () => {
    // 1. "Y"/"N" in capitals stays in capitals.
    const style = inferBooleanStyle(["Y", "N", "Y", "TRUE", "yes", "F"]);
    expect(style).toEqual(["Y", "N"]);
    expect(parseBoolean("TRUE", style)).toEqual({ kind: "ok", value: "Y" });
    expect(parseBoolean("F", style)).toEqual({ kind: "ok", value: "N" });
  });

  it("C40 rejects a value that is not a boolean", () => {
    expect(parseBoolean("maybe", ["yes", "no"])).toEqual({ kind: "invalid" });
  });
});
