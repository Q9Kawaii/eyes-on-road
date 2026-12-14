import { describe, expect, it, vi } from 'vitest';
import { fetchPages } from './paging';

function source(total: number) {
  return vi.fn(async (from: number, to: number) => {
    const out: number[] = [];
    for (let i = from; i <= Math.min(to, total - 1); i += 1) out.push(i);
    return out;
  });
}

describe('fetchPages', () => {
  it('reads every page when the data fits under the cap', async () => {
    const fetchPage = source(25);
    const result = await fetchPages(fetchPage, 10, 100);
    expect(result.rows).toHaveLength(25);
    expect(result.truncated).toBe(false);
    expect(fetchPage).toHaveBeenCalledTimes(3);
  });

  it('stops at the cap and reports truncation', async () => {
    const result = await fetchPages(source(500), 100, 250);
    expect(result.rows).toHaveLength(250);
    expect(result.truncated).toBe(true);
  });

  it('does not report truncation when the data ends exactly at the cap', async () => {
    const result = await fetchPages(source(200), 100, 200);
    expect(result.rows).toHaveLength(200);
    expect(result.truncated).toBe(false);
  });

  it('returns nothing for an empty source', async () => {
    expect(await fetchPages(source(0), 10, 10)).toEqual({ rows: [], truncated: false });
  });
});
