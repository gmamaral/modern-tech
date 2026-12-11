import { describe, expect, it } from "vitest";
import { sanitizeValues } from "./sanitize-values";
import { ingest, type Ingested } from "../csv/ingest";
import { messyCrmCsv } from "@/samples/messy-crm";
import { productCatalogBytes } from "@/samples/product-catalog";

const load = (b: Uint8Array) => {
  const r = ingest(b);
  if (!r.ok) throw new Error(r.code);
  return r;
};
const crm = load(new TextEncoder().encode(messyCrmCsv));
const catalog = load(productCatalogBytes());

const find = (data: Ingested, column: string, oldValue: string) => {
  const col = data.table.headers.indexOf(column);
  return sanitizeValues(data.table, data.columns).find((s) => s.column === col && s.oldValue === oldValue);
};

describe("value sanitize on the samples: every change is a suggestion", () => {
  it("C21 suggests a plain number for a pt-BR amount", () => {
    // 1. "1.234,56" in a comma-decimal column is 1234.56.
    // 2. It is a suggestion from the sanitizer, not a silent change: a person approves it.
    expect(find(crm, "last_order_value", "1.234,56")).toMatchObject({
      newValue: "1234.56", action: "set", issue: "format", source: "sanitize",
    });
  });

  it("C22 C24 handles currency and accounting negatives", () => {
    expect(find(crm, "last_order_value", "R$ 980,00")).toMatchObject({ newValue: "980", reason: expect.stringMatching(/R\$/) });
    expect(find(crm, "last_order_value", "(150,00)")).toMatchObject({ newValue: "-150" });
  });

  it("C28 flags an ambiguous CRM date with both readings", () => {
    // 1. The CRM's signup dates never show a day over 12, so 04/03/2025 can't be settled.
    // 2. The suggestion has no value of its own, only the two readings to pick from.
    expect(find(crm, "signup_date", "04/03/2025")).toMatchObject({
      action: "flag", issue: "ambiguous", newValue: null, alternatives: ["2025-03-04", "2025-04-03"],
    });
  });

  it("C29 C30 converts other date formats to ISO", () => {
    expect(find(crm, "signup_date", "Mar 4, 2025")).toMatchObject({ newValue: "2025-03-04" });
    expect(find(crm, "signup_date", "45720")).toMatchObject({ newValue: "2025-03-04", reason: expect.stringMatching(/Excel/) });
  });

  it("C28 uses the catalog's month-first evidence", () => {
    // 1. The catalog has 01/15/2024, so its column is month-first and 03/22/2024 is safe to convert.
    expect(find(catalog, "launch_date", "03/22/2024")).toMatchObject({ newValue: "2024-03-22" });
  });

  it("C34 formats phones to E.164 using the column's country", () => {
    expect(find(crm, "phone", "(11) 91234-5678")).toMatchObject({ newValue: "+5511912345678" });
  });

  it("C36 C37 C38 fixes email case, mailto and domain typos", () => {
    expect(find(crm, "email", "BRUNO.LIMA@EXAMPLE.COM")).toMatchObject({ newValue: "BRUNO.LIMA@example.com" });
    expect(find(crm, "email", "mailto:elisa.prado@example.com")).toMatchObject({ newValue: "elisa.prado@example.com" });
    expect(find(crm, "email", "carla.mendes@gmial.com")).toMatchObject({
      newValue: "carla.mendes@gmail.com",
      confidence: expect.toSatisfy((c: number) => c < 0.8),
    });
  });

  it("C40 maps booleans to the column's style", () => {
    expect(find(crm, "vip", "Y")).toMatchObject({ newValue: "sim", issue: "inconsistent" });
  });

  it("C27 restores leading zeros in IDs", () => {
    expect(find(crm, "customer_id", "43")).toMatchObject({ newValue: "00043" });
  });

  it("C16 cleans smart quotes in the catalog", () => {
    expect(find(catalog, "description", "“Warm” LED")).toMatchObject({ newValue: '"Warm" LED' });
  });

  it("suggests nothing for values that are already clean", () => {
    // 1. A correct ISO date and a correct email produce no noise.
    expect(find(crm, "signup_date", "2025-03-04")).toBeUndefined();
    expect(find(crm, "email", "ana.souza@example.com")).toBeUndefined();
  });

  it("gives every suggestion a reason and a confidence between 0 and 1", () => {
    for (const s of sanitizeValues(crm.table, crm.columns)) {
      expect(s.reason.length).toBeGreaterThan(5);
      expect(s.confidence).toBeGreaterThan(0);
      expect(s.confidence).toBeLessThanOrEqual(1);
    }
  });
});
