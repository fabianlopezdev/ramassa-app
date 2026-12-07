import { join } from 'node:path';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { Select, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { render } from '@testing-library/react';
import { Glob } from 'bun';
import { describe, expect, test } from 'bun:test';
import { createRef } from 'react';

/**
 * Every field on the dashboard is a shared primitive (RAPP-988): Input,
 * Textarea, NativeSelect or the shadcn Select. The owner found fields on the
 * exports page with no white background and a select spilling over the gap,
 * because 54 selects and a dozen inputs drew their own frame. This guard
 * keeps a bare `<select>`, `<textarea>` or text `<input>` out of the screens.
 *
 * Checkboxes, radios, file pickers and hidden inputs are not text fields and
 * are not checked here.
 */

const SOURCE_ROOT = join(import.meta.dir, '..', '..');

const NOT_A_TEXT_FIELD = new Set(['checkbox', 'radio', 'file', 'hidden', 'range', 'color']);

/** The JSX opening tags of one element name, braces and quotes respected. */
function openingTags(source: string, name: string): string[] {
  const found: string[] = [];
  for (const match of source.matchAll(new RegExp(`<${name}\\b`, 'g'))) {
    let index = match.index + match[0].length;
    let depth = 0;
    let quote: string | null = null;
    while (index < source.length) {
      const char = source[index];
      if (quote !== null) {
        if (char === quote) quote = null;
      } else if (depth === 0 && (char === '"' || char === "'")) quote = char;
      else if (char === '{') depth += 1;
      else if (char === '}') depth -= 1;
      else if (char === '>' && depth === 0) break;
      index += 1;
    }
    found.push(source.slice(match.index, index + 1));
  }
  return found;
}

/** Bare fields in one file, each as `element type`. */
function bareFields(source: string): string[] {
  const found: string[] = [];
  for (const name of ['select', 'textarea']) {
    for (const _ of openingTags(source, name)) found.push(name);
  }
  for (const tag of openingTags(source, 'input')) {
    const type = /type="(\w+)"/.exec(tag)?.[1];
    // A computed type ({...}) is left alone: only a literal says it is not text.
    if (type === undefined && /\btype=\{/.test(tag)) continue;
    if (type !== undefined && NOT_A_TEXT_FIELD.has(type)) continue;
    found.push(`input ${type ?? 'text'}`);
  }
  return found;
}

async function scan(): Promise<string[]> {
  const hits: string[] = [];
  for await (const file of new Glob('**/*.tsx').scan(SOURCE_ROOT)) {
    if (file.startsWith('components/ui/') || file.includes('.test.')) continue;
    const source = await Bun.file(join(SOURCE_ROOT, file)).text();
    for (const field of bareFields(source)) hits.push(`${file}: ${field}`);
  }
  return hits;
}

describe('the shared fields', () => {
  test('no screen draws a field by hand', async () => {
    expect(await scan()).toEqual([]);
  });

  test('the guard spots bare fields and leaves checkboxes alone', () => {
    expect(bareFields('<select className="h-9" onChange={(e) => go(e)}>')).toEqual(['select']);
    expect(bareFields('<textarea rows={3} />')).toEqual(['textarea']);
    expect(bareFields('<input name="a" />')).toEqual(['input text']);
    expect(bareFields('<input type="date" />')).toEqual(['input date']);
    expect(bareFields('<input type="checkbox" />')).toEqual([]);
    expect(bareFields('<input type="hidden" name="a" />')).toEqual([]);
    expect(bareFields('<NativeSelect /><Input /><Textarea />')).toEqual([]);
  });

  test('every field draws the same white frame', () => {
    const { getByTestId } = render(
      <>
        <Input data-testid="input" />
        <Textarea data-testid="textarea" />
        <NativeSelect data-testid="native-select" />
        <Select>
          <SelectTrigger data-testid="select-trigger">
            <SelectValue />
          </SelectTrigger>
        </Select>
      </>,
    );
    for (const id of ['input', 'textarea', 'native-select', 'select-trigger']) {
      const classes = getByTestId(id).className.split(/\s+/);
      expect(classes).toContain('bg-card');
      expect(classes).toContain('rounded-md');
      expect(classes).toContain('border-input');
      expect(classes).not.toContain('bg-transparent');
    }
  });

  test('a NativeSelect gives its ref and props to the select, its className to the wrapper', () => {
    const ref = createRef<HTMLSelectElement>();
    const { getByTestId } = render(
      <NativeSelect ref={ref} data-testid="native-select" name="season" className="w-28">
        <option value="a">A</option>
      </NativeSelect>,
    );
    const select = getByTestId('native-select');
    expect(ref.current).toBe(select as HTMLSelectElement);
    expect(select.getAttribute('name')).toBe('season');
    expect(select.parentElement?.className).toContain('w-28');
    expect(select.parentElement?.className).toContain('min-w-0');
  });
});
