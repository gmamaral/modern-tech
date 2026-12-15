import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";

test("load a sample, review, export a clean and safe CSV", async ({ page }) => {
  // 1. Any CSP violation in the console fails the test: the strict policy must not break the app (T14).
  const violations: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error" && /Content Security Policy/i.test(m.text())) violations.push(m.text());
  });

  // 2. The page arrives with a nonce CSP and the security headers.
  const response = await page.goto("/");
  const headers = response!.headers();
  expect(headers["content-security-policy"]).toMatch(/script-src 'self' 'nonce-[^']+' 'strict-dynamic'/);
  expect(headers["x-content-type-options"]).toBe("nosniff");

  // 3. Load the messy CRM sample: the report and the types appear.
  await page.getByRole("button", { name: "Messy CRM export" }).click();
  await expect(page.getByTestId("file-summary")).toContainText("21 rows · 11 columns");
  await expect(page.getByText("Delimiter: semicolon.")).toBeVisible();
  await expect(page.getByText(/AI suggestions are off|This sends \d+ rows/)).toBeVisible();
  await expect(page.getByTestId("counter")).toContainText("76 found");

  // 4. The injection cell is flagged by a rule, shown as text and never followed (T02).
  await expect(page.getByText("Reads like an instruction to an AI, not data.")).toBeVisible();

  // 5. Settle the ambiguous date by picking the day-first reading.
  const date = page.getByTestId("suggestion").filter({ hasText: '"03/04/2025" is' });
  await date.getByRole("button", { name: "Use 2025-04-03" }).click();
  await expect(date).toContainText("edited");

  // 6. Accept every format fix at once, undo it, then accept again.
  await page.getByLabel("Issue type").selectOption("format");
  await page.getByRole("button", { name: /^Accept \d+ shown$/ }).click();
  await expect(page.getByRole("button", { name: "Accept 0 shown" })).toBeDisabled();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("button", { name: "Accept 0 shown" })).toHaveCount(0);
  await page.getByRole("button", { name: /^Accept \d+ shown$/ }).click();

  // 7. Export: the original delimiter, UTF-8 with a BOM, accepted changes in, the formula neutralised (T01).
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download clean CSV" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("messy-crm-export-clean.csv");
  const csv = readFileSync((await file.path())!, "utf8");
  expect(csv.startsWith("﻿")).toBe(true);
  expect(csv.split("\r\n")[0]).toBe("﻿customer_id;full_name;company;email;phone;city;signup_date;last_order_value;status;vip;notes");
  expect(csv).toContain("+5511987654321");
  expect(csv).toContain("2025-04-03");
  expect(csv).toContain(`"'=HYPERLINK(`);
  await expect(page.getByTestId("export-report")).toContainText("Neutralised");

  expect(violations).toEqual([]);
});

test("the API takes only same-origin JSON POSTs (T13)", async ({ request, baseURL }) => {
  expect((await request.get("/api/suggest")).status()).toBe(405);
  expect((await request.post("/api/suggest", { data: {} })).status()).toBe(403);
  const sameOrigin = await request.post("/api/suggest", { data: {}, headers: { origin: baseURL! } });
  expect(sameOrigin.status()).toBe(400);
});
