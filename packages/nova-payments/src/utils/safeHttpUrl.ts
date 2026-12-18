/**
 * @file Client-side validation for external `http:` / `https:` URLs returned by the checkout API.
 */

const HTTP_SCHEME = /^https?:\/\//i;

const hasControlChar = (value: string): boolean => {
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
};

/**
 * Returns `url` trimmed when it is an absolute `http:` or `https:` URL free of ASCII control characters, or `null`
 * otherwise. Rejects `javascript:`, `data:`, `vbscript:`, protocol-relative (`//`), relative paths, and malformed URLs
 * so untrusted server fields cannot execute scripts or navigate to disallowed schemes.
 *
 * @param url - Candidate URL from a checkout response.
 * @returns The trimmed URL string, or `null` when absent or disallowed.
 * @internal
 */
export function safeHttpUrl(url: string | null | undefined): string | null {
  if (typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!trimmed || !HTTP_SCHEME.test(trimmed) || hasControlChar(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? trimmed : null;
  } catch {
    return null;
  }
}
