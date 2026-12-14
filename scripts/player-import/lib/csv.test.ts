import { describe, expect, it } from 'bun:test';
import { detectSeparator, parseCsv } from './csv';

describe('parseCsv', () => {
  it('reads the separator the header uses most', () => {
    expect(detectSeparator('Nom;Cognoms;Correu\nA;B;C')).toBe(';');
    expect(detectSeparator('Nom,Cognoms\nA,B')).toBe(',');
    expect(detectSeparator('Nom\tCognoms')).toBe('\t');
    expect(detectSeparator('"a;b",c\n')).toBe(',');
  });

  it('keeps separators, line breaks and doubled quotes inside quoted cells', () => {
    expect(parseCsv('a;b\n"x; y";"line\nbreak ""quoted"""\n')).toEqual([
      ['a', 'b'],
      ['x; y', 'line\nbreak "quoted"'],
    ]);
  });

  it('drops a byte order mark and reads CRLF and a last line without a break', () => {
    expect(parseCsv('﻿a,b\r\n1,2')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });

  it('refuses a file that ends inside a quoted cell', () => {
    expect(() => parseCsv('a,b\n"open,2')).toThrow();
  });
});
