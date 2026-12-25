import type { CheckoutError } from '@tuwaio/quasar-sdk/checkout';
import type { ReactElement } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import type { CheckoutContextValue } from './checkoutContext';

vi.mock('react', async () => ({
  ...(await vi.importActual<object>('react')),
  ...(await import('../testing/hookHarness')).hooks,
}));

let ctx: CheckoutContextValue;
vi.mock('../hooks/useCheckoutContext', () => ({
  useCheckoutContext: () => ctx,
  useOptionalCheckoutContext: () => ctx,
}));

const { render, unmount } = await import('../testing/hookHarness');
const fixture = await import('../testing/checkoutFixture');
const { BuyerScreen } = await import('./BuyerScreen');
const { ScreenBody } = await import('./PaymentCheckout');
const { formatLabel, loadLabels } = await import('../i18n');
const { methodErrorText } = await import('../utils/outcome');
const { isConfirmationError, payerProofErrorText } = await import('../utils/payerProof');
const { problemText } = await import('../utils/problemText');

type Labels = Awaited<ReturnType<typeof loadLabels>>;
const LANGUAGES = ['en', 'uk', 'zh-CN', 'es', 'de', 'it'];
const labelsOf = new Map<string, Labels>();
beforeAll(async () => {
  for (const locale of LANGUAGES) labelsOf.set(locale, await loadLabels(locale));
});
afterEach(() => unmount());

const { name: merchant } = fixture.checkout.merchant;
const values = { wallet: 'MetaMask', network: 'Base', merchant };

/** What each step says of an error, by the step. */
const STEPS: Record<string, (error: CheckoutError, locale: string) => string | null> = {
  'the details': (error, locale) => {
    const checkout = {
      ...fixture.checkout,
      buyer: { collect: 'full', buyer: null },
    } as unknown as typeof fixture.checkout;
    const state = { phase: 'buyer', checkout, error } as never;
    ctx = fixture.checkoutContextValue({}, { locale, labels: labelsOf.get(locale)!, checkout, state });
    return fixture.text(render(BuyerScreen as never, {} as never));
  },
  'the method': (error, locale) => methodErrorText(error, labelsOf.get(locale)!, merchant),
  'the confirmation of the wallet': (error, locale) =>
    isConfirmationError(error) ? payerProofErrorText(error, null, labelsOf.get(locale)!, values) : null,
  'the payment': (error, locale) => problemText(labelsOf.get(locale)!, values, null, error),
};
/** The page whose checkout did not open: it knows no seller yet. */
function notOpened(error: CheckoutError, locale: string) {
  const labels = labelsOf.get(locale)!;
  const state = { phase: 'error', checkout: null, error } as never;
  ctx = fixture.checkoutContextValue({}, { screen: 'error', locale, labels, checkout: null, state });
  const screen = render(ScreenBody, {}) as ReactElement<object>;
  return fixture.text(render(screen.type as (props: object) => unknown, screen.props));
}

// The buyer was told to try again, however often, while only the seller could change anything: the shop is turned off, the
// node has no Payments or has paused them, or the organization of the shop may take no payments now
describe('a shop that starts no new payment', () => {
  const CLOSED: [code: string, status: number][] = [
    ['checkout_paused', 503],
    ['app_disabled', 403],
    ['payments_disabled', 403],
    ['data_processing_required', 403],
    ['payments_country_required', 403],
    ['payments_review_required', 403],
    ['payments_request_required', 403],
    ['payments_country_not_supported', 403],
  ];

  describe.each(CLOSED)('%s', (code, status) => {
    const error: CheckoutError = { code, message: 'In English', status };

    it.each(Object.keys(STEPS))('sends the buyer to the seller at %s, in each language', (step) => {
      for (const locale of LANGUAGES) {
        const words = formatLabel(labelsOf.get(locale)!.error.checkoutPaused, { merchant });
        expect(words).toContain(merchant);
        expect(STEPS[step](error, locale)).toContain(words);
      }
    });

    it('sends the buyer to a seller it cannot name where the checkout did not open, and offers no other try', () => {
      for (const locale of LANGUAGES) {
        const labels = labelsOf.get(locale)!;
        const said = notOpened(error, locale);
        expect(said).toContain(labels.method.noMethods);
        expect(said).not.toContain(labels.common.retry);
        expect(said).not.toContain('{merchant}');
      }
    });
  });

  it('is not one whose page stands on a site it did not allow, or whose request was refused otherwise', () => {
    for (const [code, status] of [
      ['origin_not_allowed', 403],
      ['forbidden', 403],
      ['internal_error', 500],
    ] as const) {
      const error: CheckoutError = { code, message: 'In English', status };
      for (const say of Object.values(STEPS)) {
        expect(say(error, 'en') ?? '').not.toContain('cannot start a new payment');
      }
      expect(notOpened(error, 'en')).toContain(labelsOf.get('en')!.error.generic);
      expect(notOpened(error, 'en')).toContain(labelsOf.get('en')!.common.retry);
    }
  });
});
