import { MenuCountBadge } from '@/components/nav/menu-count-badge';
import { render } from '@testing-library/react';
import { describe, expect, test } from 'bun:test';

describe('MenuCountBadge', () => {
  test('a count of 0 draws nothing', () => {
    const { container } = render(<MenuCountBadge count={0} placement="row" />);
    expect(container.innerHTML).toBe('');
  });

  test('a count draws the number for sight only, and a dot for the icon rail', () => {
    const { getByTestId } = render(<MenuCountBadge count={3} placement="row" />);
    const badge = getByTestId('staff-nav-count');
    expect(badge.textContent).toBe('3');
    expect(badge.getAttribute('aria-hidden')).toBe('true');
    expect(badge.getAttribute('data-sidebar')).toBe('menu-badge');
    expect(getByTestId('staff-nav-count-dot').getAttribute('aria-hidden')).toBe('true');
  });

  test('above 99 reads 99+', () => {
    const { getByTestId } = render(<MenuCountBadge count={120} placement="row" />);
    expect(getByTestId('staff-nav-count').textContent).toBe('99+');
  });

  test('a fold draws its sum before the chevron and no dot', () => {
    const { getByTestId, queryByTestId } = render(<MenuCountBadge count={4} placement="fold" />);
    expect(getByTestId('staff-nav-count').className).toContain('end-8');
    expect(queryByTestId('staff-nav-count-dot')).toBeNull();
  });
});
