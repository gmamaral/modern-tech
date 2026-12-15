// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen, fireEvent, waitFor } from "@testing-library/react";
import { ColumnTypes, IngestionReport } from "./report";
import { SuggestionList } from "./suggestions";
import { CleanupApp } from "./cleanup-app";
import { initialReview } from "@/lib/review/review";
import type { Suggestion } from "@/lib/suggestions/types";
import { threats } from "@/test/fixtures";
import { globSync, readFileSync } from "node:fs";

afterEach(cleanup);

/** Nothing a payload could become: no script, image, frame or SVG, and no inline event handler anywhere. */
const expectInert = (root: HTMLElement) => {
  expect(root.querySelector("script, img, iframe, svg, object, embed")).toBeNull();
  for (const el of root.querySelectorAll("*"))
    for (const attr of el.attributes) expect(attr.name.startsWith("on")).toBe(false);
  for (const a of root.querySelectorAll("a")) expect(a.getAttribute("href")).not.toMatch(/^javascript:/i);
};

describe("rendering hostile values (T04)", () => {
  it.each(threats.T04_xss)("T04 shows %j as text in the report, types and suggestions", (payload) => {
    const table = { headers: [payload], rows: [[payload]], rowIds: [1] };
    const s: Suggestion = {
      id: "x", row: 0, column: 0, oldValue: payload, newValue: payload + "!", action: "set",
      issue: "suspicious", reason: payload, confidence: 0.9, source: "ai",
    };
    // 1. The payload goes everywhere it could appear: report text, a header, an old and new value, a reason.
    const { container } = render(
      <div>
        <IngestionReport report={[{ code: "x", message: payload, columns: [payload] }]} />
        <ColumnTypes columns={[{ index: 0, name: payload, type: "text", confidence: 1, filled: 1 }]} />
        <SuggestionList suggestions={[s]} table={table} review={initialReview} dispatch={() => {}} />
      </div>,
    );
    // 2. React escapes it: it's visible as characters and creates no element or handler.
    expect(container.textContent).toContain(payload.slice(0, 20));
    expectInert(container);
  });

  it("T04 shows a hostile file name as text after an upload", async () => {
    const { container } = render(<CleanupApp providers={[]} />);
    const name = '"><svg onload=alert(1)>.csv';
    // 1. Upload a small valid CSV under a hostile name.
    const file = new File(["a,b\n1,2\n"], name, { type: "text/csv" });
    fireEvent.change(screen.getByTestId("upload"), { target: { files: [file] } });
    // 2. The name is shown as text, and the page stays inert.
    await waitFor(() => expect(screen.getByTestId("file-summary").textContent).toContain(name));
    expectInert(container);
  });

  it("T04 no source file uses dangerouslySetInnerHTML (lint also bans it)", () => {
    const files = globSync("src/**/*.{ts,tsx}").filter((f) => !f.endsWith(".test.tsx") && !f.endsWith(".test.ts"));
    expect(files.length).toBeGreaterThan(10);
    for (const f of files) expect(readFileSync(f, "utf8"), f).not.toContain("dangerouslySetInnerHTML");
  });
});
