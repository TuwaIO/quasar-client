import { describe, expect, it } from 'vitest';

import { safeHttpUrl } from './safeHttpUrl';

describe('safeHttpUrl', () => {
  it.each([
    ['https://acme.example', 'https://acme.example'],
    ['http://localhost:3000/pay?a=1#b', 'http://localhost:3000/pay?a=1#b'],
    ['  https://acme.example/path  ', 'https://acme.example/path'],
    ['HTTPS://ACME.EXAMPLE', 'HTTPS://ACME.EXAMPLE'],
  ])('accepts valid http(s) URL %j', (input, expected) => {
    expect(safeHttpUrl(input)).toBe(expected);
  });

  it.each([
    null,
    undefined,
    '',
    '   ',
    'javascript:alert(1)',
    'JAVASCRIPT:alert(1)',
    'java\tscript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'vbscript:msgbox(1)',
    'file:///etc/passwd',
    'blob:https://acme.example/1',
    'mailto:a@b.com',
    '//evil.com',
    '///evil.com',
    '/relative/path',
    'https:evil.com',
    'https:\\\\evil.com',
    'https://acme.example/a\nb',
    'https://acme.example/a\x00b',
    'not a url',
  ])('rejects disallowed URL %j', (input) => {
    expect(safeHttpUrl(input)).toBeNull();
  });
});
