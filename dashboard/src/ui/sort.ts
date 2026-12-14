export type SortValue = string | number | null;
export type SortDirection = 'ascending' | 'descending';

/** Orders values of one column. Missing values always sort last, whatever the direction. */
export function compareValues(a: SortValue, b: SortValue, direction: SortDirection): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  const order = typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b), undefined, { sensitivity: 'base' });
  return direction === 'ascending' ? order : -order;
}

export function sortRows<T>(rows: readonly T[], value: (row: T) => SortValue, direction: SortDirection): T[] {
  return rows
    .map((row, index) => ({ row, index }))
    .sort((a, b) => compareValues(value(a.row), value(b.row), direction) || a.index - b.index)
    .map((entry) => entry.row);
}
