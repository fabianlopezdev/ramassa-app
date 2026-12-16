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
   * A cell is filled past the last column of the header line: usually a
   * separator inside an unquoted CSV cell, which shifts every cell after it.
   * The row is refused.
   */
  readonly hasCellsPastLastColumn: boolean;
}

export interface Sheet {
  /**
   * The column names, trimmed, in file order. A column without a heading that
   * holds data is named by its position, "(column 10)".
   */
  readonly headers: readonly string[];
  /** Every row with at least one cell filled. */
  readonly rows: readonly SheetRow[];
}

function isEmptyCell(cell: Cell): boolean {
  return cell === null || (typeof cell === 'string' && cell.trim() === '');
}

/** The name a column without a heading gets: its position, counted from 1 ("(column 10)"). */
export function headerlessColumnName(position: number): string {
  return `(column ${position})`;
}

function sheetFrom(headerCells: readonly Cell[], bodyRows: readonly (readonly Cell[])[]) {
  const headings = headerCells.map((cell) => (cell === null ? '' : String(cell).trim()));
  const hasData = (column: number) => bodyRows.some((cells) => !isEmptyCell(cells[column] ?? null));
  // A column the header line holds but leaves without a heading: dropped when
  // every cell below is empty too (Excel's formatting, or a trailing separator),
  // and named by its position when it holds data, so the mapping can name it
  // ("ignore" it) and the load never guesses what it means.
  const columns = headings.flatMap((heading, index) => {
    if (heading !== '') return [{ header: heading, index }];
    return hasData(index) ? [{ header: headerlessColumnName(index + 1), index }] : [];
  });
  const headers = columns.map((column) => column.header);
  const rows: SheetRow[] = [];
  bodyRows.forEach((cells, index) => {
    if (cells.every(isEmptyCell)) return;
    rows.push({
      rowNumber: index + 2,
      cells: new Map(columns.map(({ header, index: at }) => [header, cells[at] ?? null] as const)),
      // Cells past the header line's own width: usually a separator inside an unquoted cell.
      hasCellsPastLastColumn: cells.slice(headings.length).some((cell) => !isEmptyCell(cell)),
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
