/**
 * @file The time of a call to Quasar and what is asked for again, the same from a server with its key and from the page
 * of a buyer.
 */

import type { FetchContext, FetchOptions } from 'ofetch';

import { isNotReady } from './errors';

/**
 * How long a read waits before it is asked for again. A proxy that wakes answers 404 or 502 for a part of a second, and a
 * repeat sent at once met the same answer a millisecond later.
 */
const REPEAT_AFTER_MS = 500;

/**
 * Has `ofetch` repeat an answer that says only that the server is not ready ({@link isNotReady}), in place of its own list
 * of statuses: once, and only a read, as it repeats a call that got no answer. A call that writes goes out once, or a
 * repeat would issue a second invoice.
 */
const repeatedUntilReady = ({ response, options }: Pick<FetchContext, 'response' | 'options'>): void => {
  options.retryStatusCodes = response && isNotReady(response.status, response._data) ? [response.status] : [];
};

/**
 * The options of `ofetch` for one call: its time, the repeat and the pause before it included, and what is repeated.
 *
 * @param timeout - How long the call may take, in milliseconds.
 * @returns The options, for this call alone: its time runs from now.
 * @internal
 */
export function callRules(timeout: number): Pick<FetchOptions, 'signal' | 'retryDelay' | 'onResponseError'> {
  const endsAt = Date.now() + timeout;
  return {
    // Not `timeout` of `ofetch`: it ends with the headers of the first answer, and the request it repeats has no limit
    signal: AbortSignal.timeout(timeout),
    retryDelay: () => Math.min(REPEAT_AFTER_MS, Math.max(0, endsAt - Date.now())),
    onResponseError: repeatedUntilReady,
  };
}
