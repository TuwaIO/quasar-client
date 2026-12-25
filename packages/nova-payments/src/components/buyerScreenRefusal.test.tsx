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
const { CheckBox } = await import('./ScreenParts');
const { defaultLabels } = await import('../i18n/en');

afterEach(() => unmount());

/** The text of the buyer details step after Quasar refused them with `code`. */
function refusedWith(code: string, status: number): string {
  const checkout = {
    ...fixture.checkout,
    buyer: { collect: 'full', buyer: null },
  } as unknown as typeof fixture.checkout;
  ctx = fixture.checkoutContextValue(
    {},
    { checkout, state: { phase: 'buyer', checkout, error: { code, message: 'raw', status } } as never },
  );
  return fixture.text(render(BuyerScreen as never, {} as never));
}

describe('company details the buyer took back', () => {
  // They went to Quasar with the box unticked, were printed on the invoice, and could not be changed afterwards
  it('are not sent once the company box is unticked', async () => {
    const setBuyer = vi.fn(async () => true);
    const checkout = {
      ...fixture.checkout,
      buyer: { collect: 'email', buyer: null, companyInvoice: true, required: true },
    } as unknown as typeof fixture.checkout;
    ctx = fixture.checkoutContextValue(
      {},
      {
        checkout,
        store: { getState: () => ({ setBuyer }) } as never,
        state: { phase: 'buyer', checkout, error: null } as never,
      },
    );
    type Handlers = { onChange: (event: unknown) => void; onSubmit: (event: unknown) => Promise<void> };
    const screen = () => render(BuyerScreen as never, {} as never);
    const inputs = () => fixture.elements(screen()).filter((element) => element.type === 'input');
    const type = (autoComplete: string, value: string, at = 0) => {
      const named = inputs().filter(
        (element) => (element.props as { autoComplete?: string }).autoComplete === autoComplete,
      );
      (named[at].props as Handlers).onChange({ target: { value } });
    };
    const tick = (checked: boolean) =>
      (fixture.ofType(screen(), CheckBox)[0].props as Handlers).onChange({ target: { checked } });

    type('email', 'buyer@example.com');
    tick(true);
    type('off', 'B12345678');
    type('organization', 'Acme SL');
    tick(false);
    const form = fixture.elements(screen()).find((element) => element.type === 'form')!;
    (form.props as Handlers).onSubmit({ preventDefault: () => undefined });
    await vi.waitFor(() => expect(setBuyer).toHaveBeenCalledWith({ email: 'buyer@example.com' }, { company: false }));
  });
});

describe('a refusal of the buyer details', () => {
  // The node paused new payments: the details are fine, and only the seller can say more
  it('says the page cannot start a new payment while the node paused them, and whom to ask', () => {
    const text = refusedWith('checkout_paused', 503);
    expect(text).toContain('This page cannot start a new payment right now. Try again later, or contact Cosmos.');
    expect(text).not.toContain(defaultLabels.buyer.refused);
  });

  it('keeps its own words for any other refusal', () => {
    expect(refusedWith('invalid_request', 400)).toContain(defaultLabels.buyer.refused);
  });
});
