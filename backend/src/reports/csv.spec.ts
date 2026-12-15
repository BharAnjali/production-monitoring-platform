import { toCsv } from './csv.js';

const cols = [{ header: 'name', value: (r: { name: unknown }) => r.name }];
const body = (rows: Array<{ name: unknown }>) =>
  toCsv(rows, cols).replace(/^﻿/, '').split('\r\n').slice(1, -1);

describe('toCsv', () => {
  it('writes a BOM, a header and CRLF line endings', () => {
    expect(toCsv([{ name: 'a' }], cols)).toBe('﻿name\r\na\r\n');
  });

  it.each([
    ['plain', 'plain'],
    ['a,b', '"a,b"'],
    ['say "hi"', '"say ""hi"""'],
    ['line1\nline2', '"line1\nline2"'],
  ])('quotes when needed: %j', (input, out) => {
    expect(body([{ name: input }])).toEqual([out]);
  });

  it.each([
    ['=HYPERLINK("http://evil","x")', `"'=HYPERLINK(""http://evil"",""x"")"`],
    ['+cmd', "'+cmd"],
    ['-2+3', "'-2+3"],
    ['@SUM(A1)', "'@SUM(A1)"],
  ])('neutralises formula injection: %j', (input, out) => {
    expect(body([{ name: input }])).toEqual([out]);
  });

  it('keeps numbers (even negative) and renders null/undefined/Infinity empty', () => {
    expect(
      body([
        { name: -5 },
        { name: 12.5 },
        { name: null },
        { name: undefined },
        { name: Infinity },
      ]),
    ).toEqual(['-5', '12.5', '', '', '']);
  });

  it('writes dates as ISO-8601 UTC', () => {
    expect(body([{ name: new Date('2026-12-15T10:00:00Z') }])).toEqual([
      '2026-12-15T10:00:00.000Z',
    ]);
  });
});
