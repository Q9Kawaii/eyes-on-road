import { describe, expect, it } from 'vitest';
import { escapeCell, toCsv } from './csv';

describe('escapeCell', () => {
  it('quotes commas, quotes and line breaks', () => {
    expect(escapeCell('a,b')).toBe('"a,b"');
    expect(escapeCell('say "hi"')).toBe('"say ""hi"""');
    expect(escapeCell('two\nlines')).toBe('"two\nlines"');
  });

  it('neutralises formulas in text but keeps negative numbers', () => {
    expect(escapeCell('=SUM(A1)')).toBe("'=SUM(A1)");
    expect(escapeCell('@cmd')).toBe("'@cmd");
    expect(escapeCell(-3)).toBe('-3');
    expect(escapeCell(null)).toBe('');
  });
});

describe('toCsv', () => {
  it('joins rows with CRLF', () => {
    expect(toCsv([['name', 'trips'], ['Asha', 3]])).toBe('name,trips\r\nAsha,3\r\n');
  });
});
