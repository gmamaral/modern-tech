import { describe, expect, it, vi } from "vitest";
import { logEvent } from "./log";

describe("server logs carry no data (T15)", () => {
  it("T15 writes counts and codes only", () => {
    // 1. A batch result is logged: provider, model, counts, drop reasons.
    const spy = vi.spyOn(console, "info").mockImplementation(() => {});
    logEvent("ai_batch", { provider: "anthropic", rows: 21, kept: 3, dropped: 1, reasons: "row_out_of_batch" });
    // 2. One JSON line, nothing else.
    expect(JSON.parse(spy.mock.calls[0][0] as string)).toMatchObject({ event: "ai_batch", rows: 21 });
    spy.mockRestore();
  });

  it("T15 refuses free text that could hold a cell value", () => {
    // 1. A string field longer than a short code could be a cell, an email or a prompt.
    const spy = vi.spyOn(console, "info").mockImplementation(() => {});
    logEvent("ai_batch", { provider: "anthropic", note: "Ana Souza, ana.souza@example.com, +55 11 98765-4321" });
    const line = spy.mock.calls[0][0] as string;
    // 2. It is replaced by a marker, so no customer data reaches the logs.
    expect(line).not.toContain("Ana");
    expect(line).toContain("[redacted]");
    spy.mockRestore();
  });
});
