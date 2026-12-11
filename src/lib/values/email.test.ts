import { describe, expect, it } from "vitest";
import { parseEmail } from "./email";
import { cells } from "@/test/fixtures";

describe("emails (C36–C39)", () => {
  it("C36 trims and lower-cases the domain, keeping the local part", () => {
    // 1. Spaces and a shouting domain come from copy-paste.
    // 2. Domains are case-insensitive; the part before @ may not be, so we leave its case.
    expect(parseEmail(cells.C36_email_case)).toEqual({ kind: "ok", value: "John.Doe@example.com" });
  });

  it("C37 strips a mailto: prefix", () => {
    // 1. A link was pasted instead of an address.
    expect(parseEmail(cells.C37_mailto)).toEqual({ kind: "ok", value: "ana@example.com" });
  });

  it.each([
    ["ana@gmial.com", "ana@gmail.com"],
    ["bia@hotmial.com", "bia@hotmail.com"],
    ["caio@yaho.com", "caio@yahoo.com"],
    ["duda@gmail.con", "duda@gmail.com"],
  ])("C38 suggests %s → %s for a typo in a common domain", (input, fixed) => {
    // 1. The domain is one or two keystrokes away from a well-known one.
    // 2. It's a suggestion with lower confidence, because the typo might be a real domain.
    expect(parseEmail(input)).toEqual({ kind: "typo", value: fixed });
  });

  it.each(cells.C39_invalid_email)("C39 rejects the invalid address %s", (input) => {
    // 1. No @, two @, nothing after @ or a space: no mail server would accept it.
    expect(parseEmail(input)).toEqual({ kind: "invalid" });
  });

  it("C39 rejects an address over the RFC 5321 length limit", () => {
    // 1. 254 characters is the most an address can be.
    expect(parseEmail(`${"a".repeat(64)}@${"b".repeat(190)}.com`)).toEqual({ kind: "invalid" });
  });

  it("leaves a correct address unchanged", () => {
    expect(parseEmail("ana@example.com")).toEqual({ kind: "ok", value: "ana@example.com" });
  });
});
