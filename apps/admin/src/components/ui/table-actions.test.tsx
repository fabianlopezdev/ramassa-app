import { join } from 'node:path';
import { actionsColumn } from '@/components/data-table/data-table';
import { Button, StableLabel } from '@/components/ui/button';
import { TableActions } from '@/components/ui/table';
import { render } from '@testing-library/react';
import { Glob } from 'bun';
import { describe, expect, test } from 'bun:test';

/**
 * Row actions line up in every table (RAPP-989). The owner found "Elimina" at
 * a different place on each Avisos row, because each table drew its own
 * wrapping, start-aligned actions cell and "Fixa" / "Desfixa" differ in width.
 */

const SOURCE_ROOT = join(import.meta.dir, '..', '..');

/**
 * Raw tables with no row actions: two reports drawn for print, and the chart's
 * data table that only screen readers read.
 */
const RAW_TABLES_ALLOWED = new Set([
  'components/attendance/attendance-report.tsx',
  'components/analytics/impact-report.tsx',
  'components/analytics/impact-trend-chart.tsx',
]);

async function sources(): Promise<{ file: string; source: string }[]> {
  const found: { file: string; source: string }[] = [];
  for await (const file of new Glob('**/*.tsx').scan(SOURCE_ROOT)) {
    if (file.startsWith('components/ui/') || file.includes('.test.')) continue;
    found.push({ file, source: await Bun.file(join(SOURCE_ROOT, file)).text() });
  }
  return found;
}

describe('row actions', () => {
  test('every DataTable actions column comes from actionsColumn()', async () => {
    const handMade = (await sources())
      .filter(
        ({ file, source }) =>
          file !== 'components/data-table/data-table.tsx' && /id: 'actions'/.test(source),
      )
      .map(({ file }) => file);
    expect(handMade).toEqual([]);
  });

  test('no screen draws a raw table beyond the allowed ones', async () => {
    const raw = (await sources())
      .filter(({ file, source }) => /<table\b/.test(source) && !RAW_TABLES_ALLOWED.has(file))
      .map(({ file }) => file);
    expect(raw).toEqual([]);
  });

  test('every allowed raw table still exists', async () => {
    const files = new Set(
      (await sources()).filter(({ source }) => /<table\b/.test(source)).map(({ file }) => file),
    );
    expect([...RAW_TABLES_ALLOWED].filter((file) => !files.has(file))).toEqual([]);
  });

  test('TableActions ends the row on one line', () => {
    const { getByTestId } = render(<TableActions data-testid="actions" />);
    const classes = getByTestId('actions').className.split(/\s+/);
    expect(classes).toEqual(expect.arrayContaining(['flex', 'justify-end', 'whitespace-nowrap']));
    expect(classes).not.toContain('flex-wrap');
  });

  test('actionsColumn is end-aligned, unsortable and wraps its buttons in TableActions', () => {
    const column = actionsColumn<{ id: string }>('Accions', () => <Button>Elimina</Button>);
    expect(column.id).toBe('actions');
    expect(column.enableSorting).toBe(false);
    expect(column.meta?.align).toBe('end');
  });

  test('a StableLabel shows one wording and reserves the others, unread', () => {
    const { getByRole, container } = render(
      <Button>
        <StableLabel label="Fixa" labels={['Fixa', 'Desfixa']} />
      </Button>,
    );
    const wordings = [...container.querySelectorAll('[data-slot="stable-label"] > span')];
    expect(wordings.map((span) => span.textContent)).toEqual(['Fixa', 'Desfixa']);
    expect(wordings[0]?.getAttribute('aria-hidden')).toBeNull();
    expect(wordings[1]?.getAttribute('aria-hidden')).toBe('true');
    expect(wordings[1]?.className).toContain('invisible');
    expect(getByRole('button', { name: 'Fixa' })).toBeDefined();
  });
});
