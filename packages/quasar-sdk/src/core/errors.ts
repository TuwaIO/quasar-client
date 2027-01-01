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

  /**
   * Stable code of the refusal, for example `invoice_not_found`; `undefined` when the API gave none. A 404 without one
   * does not say that there is no such invoice: a proxy in front of Quasar answers so while it restarts, and an older
   * Quasar to a route it does not have.
   */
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

/** The address of the API answered with a redirect. @internal */
export class RedirectError extends Error {
  constructor(readonly statusCode: number | undefined) {
    super(
      'The address answered with a redirect, and a call goes to no other. Set `baseUrl` to the address of the API itself.',
    );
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
  const { message = fetchError.message ?? 'Unknown Error', ...details } = refusalOf(
    fetchError.data ?? fetchError.response?._data,
  );

  // A Payments refusal names itself (`payer_blocked`, `origin_not_allowed`…); only the key check has no code
  if ((status === 401 || status === 403) && !details.code) {
    console.error('🚨 [Quasar SDK] Auth Error. Check your Secret Key and scopes.');
  }

  return new QuasarSDKError(`[Quasar SDK] Request Failed (${status}): ${message}`, status, fetchError, details);
}

/** Below 500, what says no more than that where it names no code. A 404 is of a proxy, or of an engine, without the route. */
const NOT_READY_WITHOUT_CODE: ReadonlySet<number> = new Set([404, 408, 425]);

/**
 * Whether an answer says only that the server is not ready, so that a read of it may be asked for again: a failure (5xx),
 * and a 404, 408 or 425 that names no code. A proxy that wakes has no routes yet and answers 404 to every address, which
 * says nothing of what was asked for. A refusal of Quasar names its code (`invoice_not_found`), and stands half a second
 * later too. So do a 409 and a 429, whoever gives them: one more call past the limit of a minute only counts against it.
 *
 * @param status - The status of the answer.
 * @param body - Its body as `ofetch` parsed it: an object, a text, or the bytes of a download.
 * @returns Whether to ask again.
 * @internal
 */
export const isNotReady = (status: number, body: unknown): boolean =>
  status >= 500 || (NOT_READY_WITHOUT_CODE.has(status) && refusalOf(body).code === undefined);

/** What a refusal says of itself in its body: nothing, where the body is not of the API. */
function refusalOf(body: unknown): {
  message?: string;
  code?: string;
  issues?: QuasarRequestIssue[];
  details?: Record<string, unknown>;
} {
  const data = bodyOf(body);
  const refusal = data?.error;
  if (typeof refusal === 'string') {
    // A NestJS refusal `{ statusCode, error: 'Forbidden', message }` says why in its message
    const isNest = typeof data?.statusCode === 'number' && typeof data.message === 'string';
    return { ...flatDetailsOf(data), message: isNest ? (data.message as string) : refusal };
  }
  if (typeof refusal === 'object' && refusal !== null) {
    const { code, message, issues, ...rest } = refusal as Record<string, unknown>;
    return {
      message: typeof message === 'string' ? message : undefined,
      code: typeof code === 'string' ? code : undefined,
      issues: Array.isArray(issues) ? (issues as QuasarRequestIssue[]) : undefined,
      details: Object.keys(rest).length > 0 ? rest : undefined,
    };
  }
  // The engine's own refusals (rate limit, daily node budget, authentication): `{ statusCode?, code?, message, ... }`
  return typeof data?.message === 'string' ? { ...flatDetailsOf(data), message: data.message } : {};
}

const FLAT_ENVELOPE_KEYS = new Set(['statusCode', 'error', 'message', 'code', 'issues']);

/** Lowercase header names carrying credentials that must never remain on a retained `originalError`. */
const SENSITIVE_HEADERS: ReadonlySet<string> = new Set([
  'x-tuwa-secret-key',
  'x-internal-secret',
  'x-api-key',
  'authorization',
  'proxy-authorization',
  'x-webhook-secret',
  'cookie',
]);

/** Keys on an error or plain record that may hold request headers or nested errors containing them. */
const HEADER_BEARING_KEYS: ReadonlySet<PropertyKey> = new Set(['options', 'request', 'headers', 'cause', 'errors']);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isErrorLike = (value: unknown): value is Error =>
  value instanceof Error ||
  (typeof value === 'object' && value !== null && Object.prototype.toString.call(value) === '[object Error]');

const isHeadersLike = (value: unknown): value is Headers =>
  (typeof Headers !== 'undefined' && value instanceof Headers) ||
  (typeof value === 'object' &&
    value !== null &&
    Object.prototype.toString.call(value) === '[object Headers]' &&
    typeof (value as Headers).forEach === 'function');

const isRequestLike = (value: unknown): value is Request =>
  (typeof Request !== 'undefined' && value instanceof Request) ||
  (typeof value === 'object' && value !== null && Object.prototype.toString.call(value) === '[object Request]');

function stripUrlCredentials(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.username || parsed.password) {
      parsed.username = '';
      parsed.password = '';
      return parsed.toString();
    }
  } catch {
    // Keep unparseable URL strings as-is; Request reconstruction fallback handles them without throwing
  }
  return url;
}

function scrubHeaders(headers: unknown): unknown {
  if (isHeadersLike(headers)) {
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
  if (isRequestLike(request)) {
    const headers = scrubHeaders(request.headers) as Headers;
    // Strip userinfo credentials and guard Request construction so URLs with credentials never throw TypeError
    const url = typeof request.url === 'string' ? stripUrlCredentials(request.url) : '';
    try {
      return new Request(url, {
        method: request.method,
        headers,
      });
    } catch {
      return { url, method: request.method, headers };
    }
  }
  if (isRecord(request) && ('headers' in request || 'url' in request)) {
    return {
      ...request,
      ...('url' in request && typeof request.url === 'string' ? { url: stripUrlCredentials(request.url) } : {}),
      ...('headers' in request ? { headers: scrubHeaders(request.headers) } : {}),
    };
  }
  return request;
}

function scrubOptions(options: unknown): unknown {
  if (isRecord(options) && 'headers' in options) {
    return { ...options, headers: scrubHeaders(options.headers) };
  }
  return options;
}

function scrubErrorArray(items: unknown[], seen: WeakMap<object, unknown>): unknown[] {
  const cached = seen.get(items);
  if (cached !== undefined) return cached as unknown[];
  const clean: unknown[] = [];
  seen.set(items, clean);
  for (const item of items) clean.push(scrubOriginalError(item, seen));
  return clean;
}

function scrubProperty(key: PropertyKey, raw: unknown, seen: WeakMap<object, unknown>): unknown {
  if (key === 'options') return scrubOptions(raw);
  if (key === 'request') return scrubRequest(raw);
  if (key === 'headers') return scrubHeaders(raw);
  if (key === 'cause') return scrubOriginalError(raw, seen);
  if (key === 'errors') return Array.isArray(raw) ? scrubErrorArray(raw, seen) : scrubOriginalError(raw, seen);
  return raw;
}

/**
 * Returns a copy of `error` with sensitive request headers stripped from `options`, `request`, `headers`, nested
 * `cause`, and `AggregateError.errors` values. Handles same-realm and cross-realm `Error` instances as well as plain
 * records, tracking cycles in `seen`. Cloning preserves `Error` / `FetchError` prototype, status metadata, and
 * enumerability even when `ofetch` defines `options` and `request` as non-configurable getters or callers freeze them.
 */
function scrubOriginalError<T>(error: T, seen = new WeakMap<object, unknown>()): T {
  if (typeof error !== 'object' || error === null) return error;
  const cached = seen.get(error);
  if (cached !== undefined) return cached as T;

  if (isHeadersLike(error)) return scrubHeaders(error) as T;
  if (isRequestLike(error)) return scrubRequest(error) as T;
  if (Array.isArray(error)) return scrubErrorArray(error, seen) as unknown as T;

  const keys = Reflect.ownKeys(error);
  if (!keys.some((key) => HEADER_BEARING_KEYS.has(key))) return error;

  const errorLike = isErrorLike(error);
  const proto = Object.getPrototypeOf(error) as object | null;
  let clone: object;
  if (errorLike) {
    const message = typeof error.message === 'string' ? error.message : String(error.message ?? '');
    const clonedError = new Error(message);
    if (proto && proto !== Error.prototype) Object.setPrototypeOf(clonedError, proto);
    if (typeof error.stack === 'string') clonedError.stack = error.stack;
    clone = clonedError;
  } else {
    clone = Object.create(proto) as object;
  }
  seen.set(error, clone);

  for (const key of keys) {
    if (errorLike && (key === 'message' || key === 'stack')) continue;
    const descriptor = Object.getOwnPropertyDescriptor(error, key);
    if (!descriptor) continue;
    const raw = (error as unknown as Record<PropertyKey, unknown>)[key];
    Object.defineProperty(clone, key, {
      value: scrubProperty(key, raw, seen),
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
