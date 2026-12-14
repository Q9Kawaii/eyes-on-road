import { describe, expect, it } from 'vitest';
import { compareValues, sortRows } from './sort';

describe('sortRows', () => {
  const rows = [
    { n: 'b', v: 2 },
    { n: 'a', v: null },
    { n: 'c', v: 10 },
    { n: 'd', v: 2 },
  ];

  it('sorts numbers numerically and keeps ties in input order', () => {
    expect(sortRows(rows, (r) => r.v, 'ascending').map((r) => r.n)).toEqual(['b', 'd', 'c', 'a']);
  });

  it('keeps missing values last in both directions', () => {
    expect(sortRows(rows, (r) => r.v, 'descending').map((r) => r.n)).toEqual(['c', 'b', 'd', 'a']);
  });

  it('sorts text without regard to case', () => {
    expect(compareValues('apple', 'Banana', 'ascending')).toBeLessThan(0);
  });
});
