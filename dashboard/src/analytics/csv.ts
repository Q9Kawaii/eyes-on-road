/** Characters that make spreadsheet programs treat a cell as a formula. */
const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function escapeCell(value: string | number | null): string {
  if (value === null) return '';
  let text = String(value);
  // Prevent formula injection from names typed by users.
  if (typeof value === 'string' && FORMULA_PREFIX.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Serialises rows as RFC 4180 CSV with CRLF line endings. */
export function toCsv(rows: readonly (readonly (string | number | null)[])[]): string {
  return rows.map((row) => row.map(escapeCell).join(',')).join('\r\n') + '\r\n';
}
