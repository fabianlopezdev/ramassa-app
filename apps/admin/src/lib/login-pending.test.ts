/**
 * The root address `/` sends everyone to the sign-in page. A signed-in member
 * sees the loading state there until her landing page takes over; the sign-in
 * form shows only once it is known that she is signed out (RAPP-1013).
 */
import { expect, test } from 'bun:test';
import { isSignInPending } from './login-pending';

const resolved = { isLoading: false, hasSession: false, hasRole: false, isResolvingProfile: false };

test('waits while the stored session is still being read', () => {
  expect(isSignInPending({ ...resolved, isLoading: true })).toBe(true);
});

test('waits while a stored session reads its profile', () => {
  expect(isSignInPending({ ...resolved, hasSession: true, isResolvingProfile: true })).toBe(true);
});

test('shows the form once she is known to be signed out', () => {
  expect(isSignInPending(resolved)).toBe(false);
});

test('shows the form when the profile was read without a role', () => {
  expect(isSignInPending({ ...resolved, hasSession: true })).toBe(false);
});

test('a resolved member goes on to her landing page', () => {
  expect(isSignInPending({ ...resolved, hasSession: true, hasRole: true })).toBe(false);
});
