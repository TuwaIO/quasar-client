import { afterEach, describe, expect, it, vi } from 'vitest';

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
const { defaultLabels } = await import('../i18n/en');

afterEach(() => unmount());

/** The text of the buyer details step after Quasar refused them with `code`. */
function refusedWith(code: string): string {
  const checkout = {
    ...fixture.checkout,
    buyer: { collect: 'full', buyer: null },
  } as unknown as typeof fixture.checkout;
  ctx = fixture.checkoutContextValue(
    {},
    { checkout, state: { phase: 'buyer', checkout, error: { code, message: 'raw', status: 503 } } as never },
  );
  return fixture.text(render(BuyerScreen as never, {} as never));
}

describe('a refusal of the buyer details', () => {
  // The node paused new payments: the details are fine, and only the seller can say more
  it('says the page cannot start a new payment while the node paused them, and whom to ask', () => {
    const text = refusedWith('checkout_paused');
    expect(text).toContain('This page cannot start a new payment right now. Try again later, or contact Cosmos.');
    expect(text).not.toContain(defaultLabels.buyer.refused);
  });

  it('keeps its own words for any other refusal', () => {
    expect(refusedWith('invalid_request')).toContain(defaultLabels.buyer.refused);
  });
});
