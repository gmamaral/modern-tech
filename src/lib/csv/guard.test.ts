import { describe, expect, it } from "vitest";
import { guardFile } from "./guard";
import { LIMITS } from "../limits";
import { big, files } from "@/test/fixtures";

describe("guard: size (T05, C13)", () => {
  it("T05 rejects a file over the byte limit", () => {
    // 1. Someone drops a file one byte over the limit.
    const result = guardFile(big.bytes(LIMITS.maxBytes));
    // 2. It is refused before we read a single row, with a message that says why.
    expect(result).toMatchObject({ ok: false, code: "too_large" });
    if (!result.ok) expect(result.message).toMatch(/2 MB/);
  });

  it("T05 accepts a small file", () => {
    // 1. A normal export passes the guard untouched.
    expect(guardFile(files.C04_crlf)).toEqual({ ok: true });
  });

  it("T06 rejects an empty file", () => {
    // 1. An empty file has nothing to clean, so we say so instead of showing an empty table.
    expect(guardFile(files.T06_empty)).toMatchObject({ ok: false, code: "empty" });
  });
});

describe("guard: content, not extension (T06)", () => {
  it.each([
    ["zip (also .xlsx)", files.T06_zip],
    ["gzip", files.T06_gzip],
  ])("T06 rejects a %s file renamed .csv", (_, file) => {
    // 1. The bytes start with a compression signature, whatever the file is called.
    // 2. We reject it as compressed, which also covers xlsx (a zip) and zip bombs.
    expect(guardFile(file)).toMatchObject({ ok: false, code: "compressed" });
  });

  it.each([
    ["pdf", files.T06_pdf],
    ["png", files.T06_png],
    ["windows exe", files.T06_exe],
    ["linux elf", files.T06_elf],
    ["text with NUL bytes", files.T06_nul_bytes],
  ])("T06 rejects a %s file renamed .csv", (_, file) => {
    // 1. A known binary signature, or NUL bytes, means this is not text.
    // 2. It never reaches the parser.
    const result = guardFile(file);
    expect(result).toMatchObject({ ok: false, code: "binary" });
    if (!result.ok) expect(result.message).toMatch(/binary or compressed/i);
  });

  it("T06 accepts Windows-1252 text, which is binary-looking but legitimate", () => {
    // 1. Old Excel exports use single bytes above 0x7F for accents.
    // 2. Those are text, not binary, so the guard lets them through to the decoder.
    expect(guardFile(files.C02_windows1252)).toEqual({ ok: true });
  });
});
