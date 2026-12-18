/**
 * @file Errors of the Quasar SDK: the error a failed request throws, and how an `ofetch` error becomes one.
 */

import type { FetchError } from 'ofetch';

/** A field of a request the API refused, and why: `path` names it with dots (`buyer.country`). */
export interface QuasarRequestIssue {
  /** The field, for example `buyer.country`. */
  path: string;
  /** Why it was refused. */
  message: string;
}

/**
 * Error thrown by the methods of the {@link Quasar} client when a request fails: an HTTP error status, a timeout or a
 * network error. The Payments API also names the refusal with a stable `code` and, for an invalid request, the fields
 * at fault (`issues`).
 *
 * @example
 * ```typescript
 * try {
 *   await quasar.pulsar.getHistory();
 * } catch (err) {
 *   if (err instanceof QuasarSDKError) {
 *     console.error(err.status);        // e.g. 401
 *     console.error(err.message);       // "[Quasar SDK] Request Failed (401): <error of the API>"
 *     console.error(err.originalError); // FetchError from ofetch
 *   }
 * }
 * ```
 */
export class QuasarSDKError extends Error {
  /** HTTP status code of the response, or `undefined` when no response was received. */
  public readonly status: number | undefined;

  /** The error thrown by `ofetch`. */
  public readonly originalError: Error;

  /** Stable code of the refusal, for example `invoice_not_found`; `undefined` when the API gave none. */
  public readonly code: string | undefined;

  /** The fields of an invalid request and why each was refused (code `invalid_request`). */
  public readonly issues: QuasarRequestIssue[] | undefined;

  /** Further fields of the refusal (for example `reason` of `payer_proof_invalid`). */
  public readonly details: Record<string, unknown> | undefined;

  /**
   * Creates the error.
   *
   * @param message - Message: `[Quasar SDK] Request Failed (<status>): <error>`, where `<error>` is the `error` field of
   *   the response body or the message of the fetch error.
   * @param status - HTTP status code, or `undefined` when no response was received.
   * @param originalError - The error thrown by `ofetch`.
   * @param refusal - The code, issues and further fields of the refusal, when the API named them.
   */
  constructor(
    message: string,
    status: number | undefined,
    originalError: Error,
    refusal: { code?: string; issues?: QuasarRequestIssue[]; details?: Record<string, unknown> } = {},
  ) {
    super(message);
    this.name = 'QuasarSDKError';
    this.status = status;
    // Strip authentication headers from retained fetch errors so serializers and error trackers cannot leak secrets
    this.originalError = scrubOriginalError(originalError);
    this.code = refusal.code;
    this.issues = refusal.issues;
    this.details = refusal.details;
  }
}

/**
 * Wraps an `ofetch` error in a {@link QuasarSDKError}. Reads the error bodies of the API: `{ error: '…' }`, the
 * Payments API's `{ error: { code, message, issues?, … } }` (also from a download, whose body arrives as bytes), the
 * engine's refusals of a key or an app `{ statusCode, error, message }` (by their `message`: `error` is only the
 * status text) and a refusal with a `code` of its own, such as `data_processing_required`.
 * Side effect: logs a `console.error` on a 401 or 403 status without a `code` (the key was refused).
 *
 * @param error - The error thrown by `ofetch`.
 * @returns The wrapped error.
 * @internal
 */
export function toQuasarSDKError(error: unknown): QuasarSDKError {
  const fetchError = error as FetchError;

  const status = fetchError.statusCode ?? fetchError.response?.status;
  const data = bodyOf(fetchError.data ?? fetchError.response?._data);
  const refusal = data?.error;
  let message = fetchError.message ?? 'Unknown Error';
  let details: { code?: string; issues?: QuasarRequestIssue[]; details?: Record<string, unknown> } = {};
  if (typeof refusal === 'string') {
    // A NestJS refusal `{ statusCode, error: 'Forbidden', message }` says why in its message
    message = typeof data?.statusCode === 'number' && typeof data.message === 'string' ? data.message : refusal;
    details = flatDetailsOf(data);
  } else if (typeof refusal === 'object' && refusal !== null) {
    const { code, message: text, issues, ...rest } = refusal as Record<string, unknown>;
    if (typeof text === 'string') message = text;
    details = {
      code: typeof code === 'string' ? code : undefined,
      issues: Array.isArray(issues) ? (issues as QuasarRequestIssue[]) : undefined,
      details: Object.keys(rest).length > 0 ? rest : undefined,
    };
  } else if (typeof data?.message === 'string') {
    // The engine's own refusals (rate limit, daily node budget, authentication): `{ statusCode?, code?, message, ... }`
    message = data.message;
    details = flatDetailsOf(data);
  }

  // A Payments refusal names itself (`payer_blocked`, `origin_not_allowed`…); only the key check has no code
  if ((status === 401 || status === 403) && !details.code) {
    console.error('🚨 [Quasar SDK] Auth Error. Check your Secret Key and scopes.');
  }

  return new QuasarSDKError(`[Quasar SDK] Request Failed (${status}): ${message}`, status, fetchError, details);
}

const FLAT_ENVELOPE_KEYS = new Set(['statusCode', 'error', 'message', 'code', 'issues']);

/** Lowercase header names carrying credentials that must never remain on a retained `originalError`. */
const SENSITIVE_HEADERS: ReadonlySet<string> = new Set([
  'x-tuwa-secret-key',
  'x-internal-secret',
  'authorization',
  'x-webhook-secret',
  'cookie',
]);

/** Keys on an `Error` that may hold request headers or nested errors containing them. */
const HEADER_BEARING_KEYS: ReadonlySet<PropertyKey> = new Set(['options', 'request', 'headers', 'cause']);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function scrubHeaders(headers: unknown): unknown {
  if (typeof Headers !== 'undefined' && headers instanceof Headers) {
    const clean = new Headers();
    headers.forEach((value, key) => {
      if (!SENSITIVE_HEADERS.has(key.toLowerCase())) clean.append(key, value);
    });
    return clean;
  }
  if (Array.isArray(headers)) {
    return headers.filter(
      (entry) =>
        !(Array.isArray(entry) && typeof entry[0] === 'string' && SENSITIVE_HEADERS.has(entry[0].toLowerCase())),
    );
  }
  if (isRecord(headers)) {
    const clean: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(headers)) {
      if (!SENSITIVE_HEADERS.has(key.toLowerCase())) clean[key] = value;
    }
    return clean;
  }
  return headers;
}

function scrubRequest(request: unknown): unknown {
  if (typeof Request !== 'undefined' && request instanceof Request) {
    return new Request(request.url, {
      method: request.method,
      headers: scrubHeaders(request.headers) as Headers,
    });
  }
  if (isRecord(request) && 'headers' in request) {
    return { ...request, headers: scrubHeaders(request.headers) };
  }
  return request;
}

function scrubOptions(options: unknown): unknown {
  if (isRecord(options) && 'headers' in options) {
    return { ...options, headers: scrubHeaders(options.headers) };
  }
  return options;
}

/**
 * Returns a copy of `error` with sensitive request headers stripped from `options`, `request`, `headers`, and nested
 * `cause` values. Cloning preserves `Error` / `FetchError` prototype, status metadata, and enumerability even when
 * `ofetch` defines `options` and `request` as non-configurable getters or when callers pass frozen objects.
 */
function scrubOriginalError<T>(error: T, seen = new WeakMap<object, unknown>()): T {
  if (!(error instanceof Error)) return error;
  const cached = seen.get(error);
  if (cached !== undefined) return cached as T;
  const keys = Reflect.ownKeys(error);
  if (!keys.some((key) => HEADER_BEARING_KEYS.has(key))) return error;

  const clone = new Error(error.message);
  const proto = Object.getPrototypeOf(error) as object | null;
  if (proto && proto !== Error.prototype) Object.setPrototypeOf(clone, proto);
  if (error.stack !== undefined) clone.stack = error.stack;
  seen.set(error, clone);

  for (const key of keys) {
    if (key === 'message' || key === 'stack') continue;
    const descriptor = Object.getOwnPropertyDescriptor(error, key);
    if (!descriptor) continue;
    const raw = (error as unknown as Record<PropertyKey, unknown>)[key];
    let value: unknown = raw;
    if (key === 'options') value = scrubOptions(raw);
    else if (key === 'request') value = scrubRequest(raw);
    else if (key === 'headers') value = scrubHeaders(raw);
    else if (key === 'cause') value = scrubOriginalError(raw, seen);
    Object.defineProperty(clone, key, {
      value,
      enumerable: descriptor.enumerable ?? false,
      writable: true,
      configurable: true,
    });
  }
  return clone as unknown as T;
}

/** Extracts `code`, `issues`, and any remaining refusal fields from a flat JSON error body. */
function flatDetailsOf(data: Record<string, unknown> | undefined): {
  code?: string;
  issues?: QuasarRequestIssue[];
  details?: Record<string, unknown>;
} {
  if (!data) return {};
  const rest: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data)) {
    if (!FLAT_ENVELOPE_KEYS.has(key)) rest[key] = value;
  }
  return {
    code: typeof data.code === 'string' ? data.code : undefined,
    issues: Array.isArray(data.issues) ? (data.issues as QuasarRequestIssue[]) : undefined,
    details: Object.keys(rest).length > 0 ? rest : undefined,
  };
}

/** An error body as an object: parsed JSON, or the bytes of a download decoded and parsed; `undefined` otherwise. */
function bodyOf(data: unknown): Record<string, unknown> | undefined {
  let value = data;
  if (value instanceof ArrayBuffer || value instanceof Uint8Array) {
    try {
      value = JSON.parse(new TextDecoder().decode(value));
    } catch {
      return undefined;
    }
  }
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : undefined;
}
