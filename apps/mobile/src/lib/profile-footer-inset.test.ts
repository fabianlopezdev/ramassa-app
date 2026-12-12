import { expect, test } from 'bun:test';
import { tokens } from '@ramassa/shared/tokens';
import { profileFooterInset } from './profile-footer-inset';

// Bottom insets as Android reports them with the app drawn edge to edge.
const THREE_BUTTON_BAR = 48;
const GESTURE_HANDLE = 24;

// Where the footer's last line ends, measured up from the bottom of the screen.
function footerBottomAboveScreenEdge(inset: { paddingBottom?: number; footerTuck: number }) {
  return (inset.paddingBottom ?? 0) - inset.footerTuck;
}

test('on Android the profile credits stay above the three-button bar (RAPP-1026)', () => {
  const inset = profileFooterInset({
    os: 'android',
    bottomInset: THREE_BUTTON_BAR,
    hasFooter: true,
  });
  expect(inset.footerTuck).toBe(0);
  expect(footerBottomAboveScreenEdge(inset)).toBe(THREE_BUTTON_BAR + tokens.spacing.sm);
});

test('on Android the profile credits stay above the gesture handle', () => {
  const inset = profileFooterInset({ os: 'android', bottomInset: GESTURE_HANDLE, hasFooter: true });
  expect(footerBottomAboveScreenEdge(inset)).toBeGreaterThan(GESTURE_HANDLE);
});

test('on Android a screen with no footer ends its column on the bar', () => {
  expect(
    profileFooterInset({ os: 'android', bottomInset: THREE_BUTTON_BAR, hasFooter: false }),
  ).toEqual({ paddingBottom: THREE_BUTTON_BAR, footerTuck: 0 });
});

test('on iOS the footer still reaches into the home indicator space (RAPP-877)', () => {
  expect(profileFooterInset({ os: 'ios', bottomInset: 34, hasFooter: true })).toEqual({
    paddingBottom: undefined,
    footerTuck: 34 - tokens.spacing.md,
  });
  expect(profileFooterInset({ os: 'ios', bottomInset: 0, hasFooter: true }).footerTuck).toBe(0);
  expect(profileFooterInset({ os: 'ios', bottomInset: 34, hasFooter: false }).footerTuck).toBe(0);
});
