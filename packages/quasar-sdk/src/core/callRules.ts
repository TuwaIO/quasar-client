/**
 * @file The time of a call to Quasar and what is asked for again, the same from a server with its key and from the page
 * of a buyer.
 */

import type { FetchContext, FetchOptions } from 'ofetch';

import { isOfProxy } from './errors';

/**
 * How long a read waits before it is asked for again. A proxy that wakes answers 404 or 502 for a part of a second, and a
 * repeat sent at once met the same answer a millisecond later.
 */
const REPEAT_AFTER_MS = 500;

/**
 * Has `ofetch` repeat a 404 of a proxy before Quasar ({@link isOfProxy}) by the rules it has for a 502: once, and only a
 * read. A call that writes goes out once, or a repeat would issue a second invoice. A 404 of Quasar is its answer.
 */
const repeatedAsBadGateway = ({ response, options }: Pick<FetchContext, 'response' | 'options'>): void => {
  options.retryStatusCodes = response && isOfProxy(response.status, response._data) ? [response.status] : undefined;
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
    onResponseError: repeatedAsBadGateway,
  };
}
