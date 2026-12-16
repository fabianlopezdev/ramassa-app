import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'bun:test';
import ExcelJS from 'exceljs';
import { plainCellValue, readSheet } from './read-sheet';

const folder = mkdtempSync(join(tmpdir(), 'player-import-'));
afterAll(() => rmSync(folder, { recursive: true, force: true }));

describe('readSheet', () => {
  it('reads a CSV with spreadsheet row numbers and skips empty rows', async () => {
    const path = join(folder, 'players.csv');
    writeFileSync(path, 'Nom;Correu\nAina;aina@example.test\n;\nBerta;berta@example.test;extra\n');
    const sheet = await readSheet(path);
    expect(sheet.headers).toEqual(['Nom', 'Correu']);
    expect(sheet.rows.map((row) => row.rowNumber)).toEqual([2, 4]);
    expect(sheet.rows[0]?.cells.get('Correu')).toBe('aina@example.test');
    expect(sheet.rows[0]?.hasCellsPastLastColumn).toBe(false);
    expect(sheet.rows[1]?.hasCellsPastLastColumn).toBe(true);
  });

  it('names a column without a heading by its position when it holds data, and drops it when empty', async () => {
    // The club's export: a trailing separator in the header line, and data in that tenth column.
    const path = join(folder, 'headerless.csv');
    writeFileSync(path, 'Nom,,Correu,,\nAina,x,aina@example.test,,\nBerta,,berta@example.test,,\n');
    const sheet = await readSheet(path);
    expect(sheet.headers).toEqual(['Nom', '(column 2)', 'Correu']);
    expect(sheet.rows.map((row) => row.hasCellsPastLastColumn)).toEqual([false, false]);
    expect(sheet.rows[0]?.cells.get('(column 2)')).toBe('x');
    expect(sheet.rows[1]?.cells.get('Correu')).toBe('berta@example.test');
  });

  it('reads an xlsx workbook, keeping dates and numbers', async () => {
    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet('Jugadores');
    worksheet.addRow(['Nom', 'Naixement', 'Peu', 'Correu']);
    worksheet.addRow([
      'Aina',
      new Date(Date.UTC(1995, 2, 14)),
      38,
      { text: 'aina@example.test', hyperlink: 'mailto:aina@example.test' },
    ]);
    const path = join(folder, 'players.xlsx');
    await workbook.xlsx.writeFile(path);

    const sheet = await readSheet(path);
    expect(sheet.headers).toEqual(['Nom', 'Naixement', 'Peu', 'Correu']);
    const row = sheet.rows[0];
    expect(row?.rowNumber).toBe(2);
    expect(row?.cells.get('Naixement')).toBeInstanceOf(Date);
    expect(row?.cells.get('Peu')).toBe(38);
    expect(row?.cells.get('Correu')).toBe('aina@example.test');
  });

  it('refuses other file types', async () => {
    await expect(readSheet(join(folder, 'players.ods'))).rejects.toThrow('.xlsx or a .csv');
  });
});

describe('plainCellValue', () => {
  it('reads rich text, formulas and errors as plain values', () => {
    expect(plainCellValue({ richText: [{ text: 'Ai' }, { text: 'na' }] })).toBe('Aina');
    expect(plainCellValue({ formula: 'A1', result: 7 } as ExcelJS.CellValue)).toBe(7);
    expect(plainCellValue({ error: '#N/A' } as ExcelJS.CellValue)).toBe('#N/A');
    expect(plainCellValue(null)).toBeNull();
  });
});
