import { expect, test } from 'bun:test';
import { formatFileSize } from './file-size';

test('a small file shows its size in KB, a large one in MB', () => {
  const format = new Intl.NumberFormat('en', { maximumFractionDigits: 1 });
  expect(formatFileSize(120, format)).toBe('1 KB');
  expect(formatFileSize(250_000, format)).toBe('244 KB');
  expect(formatFileSize(3_500_000, format)).toBe('3.3 MB');
});
