import { describe, expect, it } from "vitest";
import { decodeBytes, repairMojibake } from "./decode";
import { bytes, files } from "@/test/fixtures";

describe("decode: encoding and BOM", () => {
  it("C01 strips a UTF-8 BOM so the first header matches", () => {
    // 1. Excel's "CSV UTF-8" export puts three invisible bytes before the first header.
    const out = decodeBytes(files.C01_bom);
    // 2. We remove them, so "name" is really "name" and not "﻿name".
    expect(out.text.startsWith("name,")).toBe(true);
    // 3. ...and we say we did it, for the ingestion report.
    expect(out).toMatchObject({ encoding: "utf-8", bomRemoved: true });
  });

  it("C02 falls back to Windows-1252 when the bytes are not valid UTF-8", () => {
    // 1. An old Excel export stores "ã" as one byte, which is invalid UTF-8.
    const out = decodeBytes(files.C02_windows1252);
    // 2. We decode it as Windows-1252, so the accents survive.
    expect(out.encoding).toBe("windows-1252");
    expect(out.text).toContain("São Paulo");
    expect(out.text).toContain("Brasília");
  });

  it("C02 maps Windows-1252 smart quotes, dashes and euro, not C1 controls", () => {
    // 1. Bytes 0x80–0x9F are “ ” – € in Windows-1252, but Latin-1 decoders turn them into invisible controls.
    // 2. Node's built-in decoder does exactly that, so we decode with our own table and get the same text everywhere.
    const out = decodeBytes(Uint8Array.from([0x93, 0x57, 0x94, 0x20, 0x96, 0x20, 0x80, 0x35, 0xe9]));
    expect(out.text).toBe("“W” – €5é");
  });

  it("C02 reads plain UTF-8 as UTF-8", () => {
    // 1. A clean UTF-8 file is the common case and is decoded as is.
    const out = decodeBytes(bytes.utf8("name\nJosé\n"));
    expect(out).toEqual({ text: "name\nJosé\n", encoding: "utf-8", bomRemoved: false });
  });
});

describe("decode: mojibake repair (C03)", () => {
  it.each([
    ["SÃ£o Paulo", "São Paulo"],
    ["JosÃ©", "José"],
    ["BrasÃ­lia", "Brasília"],
    ["Itâ€™s", "It’s"],
    ["CafÃ© â€“ 5â‚¬", "Café – 5€"],
  ])("C03 repairs %s to %s", (broken, fixed) => {
    // 1. UTF-8 bytes were once read as Windows-1252 and saved again: "ã" became "Ã£".
    // 2. Re-encoding as Windows-1252 and decoding as UTF-8 gives the intended text back.
    expect(repairMojibake(broken)).toBe(fixed);
  });

  it.each(["São Paulo", "Ãgua", "plain ascii", "price â€ 5"])(
    "C03 leaves %s alone",
    (text) => {
      // 1. Correct text, or text where the round trip is not valid UTF-8, is never touched.
      // 2. A false repair would corrupt good data, so "no change" is the safe default.
      expect(repairMojibake(text)).toBeNull();
    },
  );
});
