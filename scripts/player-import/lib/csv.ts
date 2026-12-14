/**
 * A small CSV reader for the club's player list (RAPP-1068). Excel in Spain and
 * Catalonia saves CSV with `;` between columns, other tools with `,` or a tab,
 * so the separator is the one the header line uses most. Quoted cells may hold
 * the separator, line breaks and doubled quotes (RFC 4180).
 */

const SEPARATORS = [';', ',', '\t'] as const;
export type CsvSeparator = (typeof SEPARATORS)[number];

/** The separator the header line uses most, counted outside quotes; `,` when none. */
export function detectSeparator(text: string): CsvSeparator {
  const counts = new Map<CsvSeparator, number>(SEPARATORS.map((separator) => [separator, 0]));
  let insideQuotes = false;
  for (const character of text) {
    if (character === '"') insideQuotes = !insideQuotes;
    else if (!insideQuotes && (character === '\n' || character === '\r')) break;
    else if (!insideQuotes && counts.has(character as CsvSeparator)) {
      counts.set(character as CsvSeparator, (counts.get(character as CsvSeparator) ?? 0) + 1);
    }
  }
  let best: CsvSeparator = ',';
  let bestCount = 0;
  for (const [separator, count] of counts) {
    if (count > bestCount) {
      best = separator;
      bestCount = count;
    }
  }
  return best;
}

/** Every record of the text as a list of cells; a byte order mark at the start is dropped. */
export function parseCsv(rawText: string, separator: CsvSeparator = detectSeparator(rawText)) {
  const text = rawText.startsWith('﻿') ? rawText.slice(1) : rawText;
  const records: string[][] = [];
  let record: string[] = [];
  let cell = '';
  let insideQuotes = false;
  let index = 0;

  const endCell = () => {
    record.push(cell);
    cell = '';
  };
  const endRecord = () => {
    endCell();
    records.push(record);
    record = [];
  };

  while (index < text.length) {
    const character = text[index] as string;
    if (insideQuotes) {
      if (character === '"' && text[index + 1] === '"') {
        cell += '"';
        index += 2;
        continue;
      }
      if (character === '"') insideQuotes = false;
      else cell += character;
      index += 1;
      continue;
    }
    if (character === '"' && cell === '') insideQuotes = true;
    else if (character === separator) endCell();
    else if (character === '\r' && text[index + 1] === '\n') {
      endRecord();
      index += 1;
    } else if (character === '\n' || character === '\r') endRecord();
    else cell += character;
    index += 1;
  }
  if (insideQuotes) throw new Error('The CSV file ends inside a quoted cell');
  // A last line without a line break still counts; an empty last line does not.
  if (cell !== '' || record.length > 0) endRecord();
  return records;
}
