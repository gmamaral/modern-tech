import { describe, expect, it } from "vitest";
import { ingest } from "./ingest";
import { messyCrmCsv } from "@/samples/messy-crm";
import { productCatalogBytes } from "@/samples/product-catalog";
import { files } from "@/test/fixtures";

const crm = () => ingest(new TextEncoder().encode(messyCrmCsv));
const catalog = () => ingest(productCatalogBytes());
const types = (r: ReturnType<typeof ingest>) =>
  r.ok ? Object.fromEntries(r.columns.map((c) => [c.name, c.type])) : r.code;

describe("ingest pipeline", () => {
  it("stops at the guard for a binary file", () => {
    // 1. A zip renamed .csv never reaches the reader.
    expect(ingest(files.T06_zip)).toMatchObject({ ok: false, code: "compressed" });
  });

  it("reads the Messy CRM sample: BOM, semicolons, CRLF, mojibake", () => {
    // 1. The CRM sample is a pt-BR export: UTF-8 with BOM, ";" delimiter and Windows line endings.
    const r = crm();
    if (!r.ok) throw new Error(r.code);
    // 2. The ingestion report names each of those, plus the cleaning it did.
    const codes = r.report.map((e) => e.code);
    expect(codes).toEqual(
      expect.arrayContaining(["bom_removed", "delimiter", "mojibake_repaired", "invisible_removed", "trimmed", "null_tokens", "blank_rows_dropped"]),
    );
    expect(r.read.delimiter).toBe(";");
    expect(r.read.lineEnding).toBe("CRLF");
  });

  it("infers the CRM column types", () => {
    // 1. Each column gets the type a person would give it.
    expect(types(crm())).toEqual({
      customer_id: "id", full_name: "text", company: "text", email: "email", phone: "phone", city: "category",
      signup_date: "date", last_order_value: "number", status: "category", vip: "boolean", notes: "text",
    });
  });

  it("reads the Product catalog sample as Windows-1252", () => {
    // 1. The catalog was saved by an old spreadsheet in Windows-1252; the accents still come out right.
    const r = catalog();
    if (!r.ok) throw new Error(r.code);
    expect(r.read.encoding).toBe("windows-1252");
    expect(r.table.rows.some((row) => row.includes("Café Mug 350ml"))).toBe(true);
  });

  it("infers the catalog column types", () => {
    // 1. Numeric-looking SKUs and barcodes are IDs, not numbers; 1/0-style flags are booleans.
    expect(types(catalog())).toEqual({
      sku: "id", product_name: "text", category: "category", brand: "category", price: "number", discount: "number",
      stock: "number", weight_kg: "number", launch_date: "date", active: "boolean", supplier_email: "email",
      supplier_phone: "phone", barcode: "id", description: "text",
    });
  });
});
