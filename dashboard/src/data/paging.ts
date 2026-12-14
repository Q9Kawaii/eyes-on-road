export interface Paged<T> {
  rows: T[];
  /** True when more rows exist than the cap allowed. */
  truncated: boolean;
}

/**
 * Reads consecutive pages until one is short or `maxRows` is reached.
 * `fetchPage` receives an inclusive zero based row range.
 */
export async function fetchPages<T>(
  fetchPage: (from: number, to: number) => Promise<T[]>,
  pageSize: number,
  maxRows: number,
): Promise<Paged<T>> {
  const rows: T[] = [];
  while (rows.length < maxRows) {
    const size = Math.min(pageSize, maxRows - rows.length);
    const page = await fetchPage(rows.length, rows.length + size - 1);
    rows.push(...page);
    if (page.length < size) return { rows, truncated: false };
  }
  // The cap was reached exactly; probe for one more row to know whether data was cut off.
  const extra = await fetchPage(rows.length, rows.length);
  return { rows, truncated: extra.length > 0 };
}
