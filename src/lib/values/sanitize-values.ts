import type { ColumnInfo } from "../csv/infer";
import type { Table } from "../csv/sanitize-structural";
import type { Draft } from "../suggestions/types";
import { inferDecimal, parseNumber } from "./number";
import { inferDateOrder, parseDate } from "./date";
import { inferCountry, parsePhone } from "./phone";
import { parseEmail } from "./email";
import { inferBooleanStyle, parseBoolean } from "./boolean";
import { normalizeText, padIdWidth, parseId } from "./text";

type Emit = (row: number, partial: Omit<Draft, "row" | "column" | "oldValue" | "source">) => void;

/** Fifth stage: parse each value by its column type. Every change is a suggestion with source "sanitize". */
export function sanitizeValues(table: Table, columns: ColumnInfo[]): Draft[] {
  const out: Draft[] = [];

  for (const col of columns) {
    const values = table.rows.map((r) => r[col.index]);
    const filled = values.filter((v) => v !== "");
    const emit: Emit = (row, partial) =>
      out.push({ row, column: col.index, oldValue: values[row], source: "sanitize", ...partial });
    const set = (row: number, newValue: string, issue: Draft["issue"], reason: string, confidence: number) => {
      if (newValue !== values[row]) emit(row, { newValue, action: "set", issue, reason, confidence });
    };

    switch (col.type) {
      case "number": {
        const decimal = inferDecimal(filled);
        values.forEach((v, row) => {
          if (!v) return;
          const r = parseNumber(v, decimal);
          if (r.kind === "ok") {
            const unit = [r.currency && `currency ${r.currency} removed`, r.percent && "unit is percent"].filter(Boolean);
            set(row, r.value, "format", ["Number in plain form", ...unit].join("; ") + ".", decimal ? 0.95 : 0.85);
          } else if (r.kind === "ambiguous") {
            emit(row, {
              newValue: null, alternatives: r.readings, action: "flag", issue: "ambiguous", confidence: 0.5,
              reason: `"${v}" could be ${r.readings[0]} (thousands separator) or ${r.readings[1]} (decimal mark), and the column doesn't say which.`,
            });
          }
        });
        break;
      }
      case "date": {
        const order = inferDateOrder(filled);
        values.forEach((v, row) => {
          if (!v) return;
          const r = parseDate(v, order, { serial: true });
          if (r.kind === "ok") set(row, r.value, "format", `Date in ISO 8601${r.note ? ` (${r.note})` : ""}.`, r.note ? 0.8 : 0.95);
          else if (r.kind === "ambiguous")
            emit(row, {
              newValue: null, alternatives: r.readings, action: "flag", issue: "ambiguous", confidence: 0.5,
              reason: `"${v}" is ${r.readings[0]} if day-first or ${r.readings[1]} if month-first; no value in this column settles it.`,
            });
        });
        break;
      }
      case "phone": {
        const country = inferCountry(filled);
        values.forEach((v, row) => {
          if (!v) return;
          const r = parsePhone(v, country);
          if (r.kind === "ok") set(row, r.value, "format", `Phone in E.164${country && !v.startsWith("+") ? `, country ${country} from the rest of the column` : ""}.`, 0.9);
          else if (r.kind === "no_country")
            emit(row, { newValue: null, action: "flag", issue: "ambiguous", confidence: 0.5, reason: "No country code, and no other number in the column has one to go by." });
        });
        break;
      }
      case "email":
        values.forEach((v, row) => {
          if (!v) return;
          const r = parseEmail(v);
          if (r.kind === "ok") set(row, r.value, "format", "Email cleaned (mailto: removed, domain in lower case).", 0.95);
          if (r.kind === "typo") set(row, r.value, "format", `Domain looks like a typo of ${r.value.split("@")[1]}.`, 0.7);
        });
        break;
      case "boolean": {
        const style = inferBooleanStyle(filled);
        values.forEach((v, row) => {
          if (!v) return;
          const r = parseBoolean(v, style);
          if (r.kind === "ok") set(row, r.value, "inconsistent", `Most of this column uses ${style.join("/")}.`, 0.9);
        });
        break;
      }
      case "id": {
        const width = padIdWidth(filled);
        values.forEach((v, row) => {
          if (!v) return;
          const r = parseId(v, width);
          if (r.kind === "ok" && r.value !== v)
            set(row, r.value, "format", r.value.length > v.length ? `Leading zeros lost: most IDs here are ${width} digits.` : "Excel text marker removed.", 0.75);
        });
        break;
      }
      case "text":
      case "category":
        values.forEach((v, row) => {
          const fixed = v && normalizeText(v);
          if (fixed) set(row, fixed, "format", "Curly quotes, long dashes or double spaces made plain.", 0.95);
        });
        break;
    }
  }
  return out;
}
