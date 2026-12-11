/** Hard limits, in one place so the UI, the guard and SECURITY.md quote the same numbers. */
export const LIMITS = {
  maxBytes: 2 * 1024 * 1024,
  maxRows: 5_000,
  maxColumns: 50,
  maxCellChars: 2_000,
  parseTimeMs: 2_000,
  batchRows: 25,
  maxBatchesPerFile: 20,
} as const;

export const formatBytes = (n: number) => `${Math.round(n / 1024 / 1024)} MB`;
