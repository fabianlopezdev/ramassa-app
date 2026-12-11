import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'bun:test';
import {
  buildContentSecurityPolicy,
  SECURITY_HEADERS,
  withSecurityHeaders,
} from './security-headers';

const policy = buildContentSecurityPolicy({
  supabaseUrl: 'https://project.supabase.co',
  mediaWorkerUrl: 'https://media.example.workers.dev/',
  translationWorkerUrl: 'https://translation.example.workers.dev',
  sentryDsn: 'https://publickey@o1.ingest.de.sentry.io/2',
});

function directive(name: string): string | undefined {
  return policy.split('; ').find((entry) => entry.startsWith(`${name} `));
}

describe('dashboard security headers (RAPP-1054)', () => {
  test('a Worker response carries the full set plus a report-only policy', () => {
    const response = withSecurityHeaders(new Response('<html></html>'), policy);

    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
    expect(response.headers.get('x-frame-options')).toBe('DENY');
    expect(response.headers.get('strict-transport-security')).toBe(
      'max-age=31536000; includeSubDomains',
    );
    expect(response.headers.get('permissions-policy')).toContain('camera=()');
    expect(response.headers.get('content-security-policy-report-only')).toBe(policy);
    expect(response.headers.get('content-security-policy')).toBeNull();
  });

  test('a response with immutable headers is copied with its status, body and own headers', async () => {
    const redirect = Response.redirect('https://admin.example/login', 302);

    const response = withSecurityHeaders(redirect, policy);

    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toBe('https://admin.example/login');
    expect(response.headers.get('x-frame-options')).toBe('DENY');
  });

  test('the policy forbids embedding and allows only the configured origins', () => {
    expect(directive('frame-ancestors')).toBe("frame-ancestors 'none'");
    expect(directive('object-src')).toBe("object-src 'none'");
    expect(directive('connect-src')).toBe(
      "connect-src 'self' https://project.supabase.co wss://project.supabase.co https://media.example.workers.dev https://translation.example.workers.dev https://o1.ingest.de.sentry.io",
    );
    expect(directive('img-src')).toBe(
      "img-src 'self' data: blob: https://media.example.workers.dev https://project.supabase.co",
    );
  });

  test('the Sentry key in the DSN never reaches the policy', () => {
    expect(policy).not.toContain('publickey');
  });

  test('missing or malformed addresses are left out of the policy', () => {
    const minimal = buildContentSecurityPolicy({
      supabaseUrl: 'not an address',
      mediaWorkerUrl: '',
    });

    expect(minimal).toContain("connect-src 'self';");
    expect(minimal).toContain("img-src 'self' data: blob:;");
  });

  test('public/_headers gives static assets exactly the same set', () => {
    const headersFile = readFileSync(join(import.meta.dir, '../../public/_headers'), 'utf8');
    const staticAssetHeaders = Object.fromEntries(
      headersFile
        .split('\n')
        .filter((line) => line.startsWith('  ') && line.includes(': '))
        .map((line) => {
          const separator = line.indexOf(': ');
          return [line.slice(0, separator).trim(), line.slice(separator + 2).trim()];
        }),
    );

    expect(headersFile).toContain('\n/*\n');
    expect(staticAssetHeaders).toEqual({ ...SECURITY_HEADERS });
  });
});
