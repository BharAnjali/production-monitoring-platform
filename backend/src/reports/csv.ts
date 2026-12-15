export type CsvColumn<T> = { header: string; value: (row: T) => unknown };

/**
 * RFC 4180 CSV with two safety measures:
 * - fields with commas, quotes or line breaks are quoted, quotes doubled;
 * - CSV/formula injection: a cell starting with = + - @ (or tab/CR) is
 *   prefixed with an apostrophe, so Excel/Sheets show it as text instead of
 *   running it (service names and notes are user-provided).
 * Numbers are written as-is (negative numbers are safe).
 * A UTF-8 BOM makes Excel read non-ASCII names correctly.
 */
export function toCsv<T>(rows: T[], columns: CsvColumn<T>[]): string {
  const lines = [columns.map((c) => cell(c.header)).join(',')];
  for (const row of rows)
    lines.push(columns.map((c) => cell(c.value(row))).join(','));
  return '﻿' + lines.join('\r\n') + '\r\n';
}

function cell(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number')
    return Number.isFinite(value) ? String(value) : '';
  let s =
    value instanceof Date
      ? value.toISOString()
      : typeof value === 'object'
        ? JSON.stringify(value)
        : String(value as string | boolean | bigint);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
