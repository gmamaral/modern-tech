import { z } from "zod";
import { LIMITS } from "../limits";

const COLUMN_TYPES = ["email", "phone", "date", "number", "boolean", "id", "category", "text"] as const;

/** What the browser sends to /api/suggest: one batch of rows, capped (T05, T10). */
export const BatchSchema = z
  .object({
    columns: z
      .array(z.object({ name: z.string().min(1).max(200), type: z.enum(COLUMN_TYPES) }).strict())
      .min(1)
      .max(LIMITS.maxColumns),
    rows: z
      .array(
        z.object({
          row: z.number().int().min(0).max(LIMITS.maxRows),
          values: z.array(z.string().max(LIMITS.maxCellChars)).max(LIMITS.maxColumns),
        }).strict(),
      )
      .min(1)
      .max(LIMITS.batchRows),
  })
  .strict()
  .refine((b) => b.rows.every((r) => r.values.length === b.columns.length), "row width must match columns");

export type Batch = z.infer<typeof BatchSchema>;

export const AI_ISSUES = ["near_duplicate", "inconsistent", "suspicious"] as const;
export const MAX_REASON = 280;
export const MAX_FINDINGS = 100;

/** What we accept back from the model. Strict: anything else is dropped (T03, T18). */
export const AiOutputSchema = z
  .object({
    suggestions: z
      .array(
        z.object({
          row: z.number().int(),
          column: z.string().max(200),
          issue: z.enum(AI_ISSUES),
          new_value: z.string().max(LIMITS.maxCellChars).nullable(),
          duplicate_of_row: z.number().int().nullable(),
          reason: z.string().min(1).max(MAX_REASON),
          confidence: z.number().min(0).max(1),
        }).strict(),
      )
      .max(MAX_FINDINGS),
  })
  .strict();

/** The same shape as plain JSON Schema for the providers' structured-output modes. */
export const WIRE_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["suggestions"],
  properties: {
    suggestions: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["row", "column", "issue", "new_value", "duplicate_of_row", "reason", "confidence"],
        properties: {
          row: { type: "integer" },
          column: { type: "string" },
          issue: { type: "string", enum: [...AI_ISSUES] },
          new_value: { type: ["string", "null"] },
          duplicate_of_row: { type: ["integer", "null"] },
          reason: { type: "string" },
          confidence: { type: "number" },
        },
      },
    },
  },
} as const;
