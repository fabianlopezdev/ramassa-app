import { describe, expect, mock, test } from 'bun:test';

// Captures what the app hands to `Sentry.init`, so the test proves the hook is
// wired in the real module and is not only a property of the shared helper.
let capturedInitOptions: Record<string, unknown> | undefined;

void mock.module('@sentry/react-native', () => ({
  init: (options: Record<string, unknown>) => {
    capturedInitOptions = options;
  },
  captureException: () => undefined,
  wrap: (component: unknown) => component,
}));

(globalThis as { __DEV__?: boolean }).__DEV__ = false;

describe('mobile observability', () => {
  test('Sentry.init receives a beforeBreadcrumb that strips query strings and IDs', async () => {
    await import('./observability');
    const beforeBreadcrumb = capturedInitOptions?.beforeBreadcrumb as (breadcrumb: {
      message?: string;
      data?: Record<string, unknown>;
    }) => { message?: string; data?: Record<string, unknown> };

    expect(typeof beforeBreadcrumb).toBe('function');

    const redacted = beforeBreadcrumb({
      data: {
        url: 'https://project.supabase.co/rest/v1/profiles/f47ac10b-58cc-4372-a567-0e02b2c3d479?select=*',
      },
    });

    expect(redacted.data?.url).toBe('https://project.supabase.co/rest/v1/profiles/[ID]');
  });
});
