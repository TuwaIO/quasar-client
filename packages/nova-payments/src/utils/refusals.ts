import type { CheckoutError } from '@tuwaio/quasar-sdk/checkout';

import { formatLabel, type NovaPaymentsLabels } from '../i18n';

/**
 * Refusals of a shop that starts no new payment now, on whichever step the buyer is: the node has paused new payments
 * (`checkout_paused`) or has no Payments (`payments_disabled`), the shop is turned off (`app_disabled`), or its
 * organization may take none, for want of its data processing or as its country is closed to it.
 */
const STARTS_NO_PAYMENT: ReadonlySet<string> = new Set([
  'checkout_paused',
  'payments_disabled',
  'app_disabled',
  'data_processing_required',
  'payments_country_required',
  'payments_review_required',
  'payments_request_required',
  'payments_country_not_supported',
]);

/**
 * Whether a refusal says that the shop starts no new payment now. Nothing the buyer does on the page changes that: only
 * the seller can say more.
 *
 * @param error - The store's error, if any.
 * @returns `true` for such a refusal.
 * @internal
 */
export const startsNoPayment = (error: Pick<CheckoutError, 'code'> | null | undefined): boolean =>
  Boolean(error && STARTS_NO_PAYMENT.has(error.code));

/**
 * The words for a refusal that is about no step and may come on any: the shop starts no new payment now
 * ({@link startsNoPayment}), or there were too many calls in a minute. One place, or a step without one of the codes asks
 * the buyer to try again what cannot help.
 *
 * @param error - The store's error, if any.
 * @param labels - The labels of the checkout language.
 * @param merchant - The seller's name; empty where the checkout did not open and the page knows none.
 * @returns The text, or `null` where the refusal is about the step.
 * @internal
 */
export function refusalOfAnyStepText(
  error: Pick<CheckoutError, 'code'> | null | undefined,
  labels: NovaPaymentsLabels,
  merchant: string,
): string | null {
  if (startsNoPayment(error)) {
    return merchant ? formatLabel(labels.error.checkoutPaused, { merchant }) : labels.method.noMethods;
  }
  return error?.code === 'rate_limited' ? labels.method.rateLimited : null;
}
