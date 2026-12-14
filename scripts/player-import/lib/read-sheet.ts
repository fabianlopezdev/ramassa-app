/**
 * Reads the club's player list (RAPP-1068): an Excel workbook (.xlsx) or a CSV
 * file. The first row holds the column names; every later row is one player.
 * Row numbers are the spreadsheet's own (the first player is row 2), so a
 * refused row can be found in the file the club sent.
 *
 * Docs: https://github.com/exceljs/exceljs#reading-xlsx (cell value types).
 */

import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import ExcelJS from 'exceljs';
import { parseCsv } from './csv';

/** One cell as the loader reads it: Excel keeps numbers, dates and true/false apart from text. */
export type Cell = string | number | boolean | Date | null;

export interface SheetRow {
  /** Its row number in the spreadsheet: the header is row 1. */
  readonly rowNumber: number;
  /** Its cells by column name. */
  readonly cells: ReadonlyMap<string, Cell>;
  /**
   * A cell is filled past the last named column: usually a separator inside an
   * unquoted CSV cell, which shifts every cell after it. The row is refused.
   */
  readonly hasCellsPastLastColumn: boolean;
}

export interface Sheet {
  /** The column names, trimmed, in file order. */
  readonly headers: readonly string[];
  /** Every row with at least one cell filled. */
  readonly rows: readonly SheetRow[];
}

function isEmptyCell(cell: Cell): boolean {
  return cell === null || (typeof cell === 'string' && cell.trim() === '');
}

function sheetFrom(headerCells: readonly Cell[], bodyRows: readonly (readonly Cell[])[]) {
  const headers = headerCells.map((cell) => (cell === null ? '' : String(cell).trim()));
  // Trailing empty header cells are Excel's formatting: they name no column.
  while (headers.length > 0 && headers[headers.length - 1] === '') headers.pop();
  const rows: SheetRow[] = [];
  bodyRows.forEach((cells, index) => {
    if (cells.every(isEmptyCell)) return;
    rows.push({
      rowNumber: index + 2,
      cells: new Map(headers.map((header, column) => [header, cells[column] ?? null] as const)),
      hasCellsPastLastColumn: cells.slice(headers.length).some((cell) => !isEmptyCell(cell)),
    });
  });
  return { headers, rows };
}

/** A cell of ExcelJS as plain data: rich text and links as their text, a formula as its result. */
export function plainCellValue(value: ExcelJS.CellValue): Cell {
  if (value === null || value === undefined) return null;
  if (
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean' ||
    value instanceof Date
  ) {
    return value;
  }
  if ('richText' in value) return value.richText.map((run) => run.text).join('');
  if ('hyperlink' in value) return plainCellValue(value.text as ExcelJS.CellValue);
  if ('formula' in value || 'sharedFormula' in value) {
    return plainCellValue((value as { result?: ExcelJS.CellValue }).result ?? null);
  }
  if ('error' in value) return String(value.error);
  return null;
}

async function readWorkbook(path: string, sheetName: string | undefined): Promise<Sheet> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(path);
  const worksheet =
    sheetName === undefined ? workbook.worksheets[0] : workbook.getWorksheet(sheetName);
  if (worksheet === undefined) {
    throw new Error(
      sheetName === undefined
        ? 'The workbook has no sheet'
        : `The workbook has no sheet named "${sheetName}"`,
    );
  }
  const width = worksheet.columnCount;
  const rowCells = (rowNumber: number): Cell[] =>
    Array.from({ length: width }, (_unused, column) =>
      plainCellValue(worksheet.getRow(rowNumber).getCell(column + 1).value),
    );
  const body: Cell[][] = [];
  for (let rowNumber = 2; rowNumber <= worksheet.rowCount; rowNumber += 1) {
    body.push(rowCells(rowNumber));
  }
  return sheetFrom(rowCells(1), body);
}

/** The file as a sheet, by its extension: `.xlsx` or `.csv`. */
export async function readSheet(path: string, sheetName?: string): Promise<Sheet> {
  const extension = extname(path).toLowerCase();
  if (extension === '.xlsx') return readWorkbook(path, sheetName);
  if (extension === '.csv') {
    const [header = [], ...body] = parseCsv(await readFile(path, 'utf8'));
    return sheetFrom(header, body);
  }
  throw new Error('The player list must be an .xlsx or a .csv file');
}
