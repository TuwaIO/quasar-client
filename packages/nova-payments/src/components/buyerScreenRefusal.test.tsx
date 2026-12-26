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

describe('the tax ID of a company', () => {
  it('may stay empty in the United States, and the form says which number not to enter', () => {
    const checkout = {
      ...fixture.checkout,
      buyer: { collect: 'full', buyer: null, companyInvoice: true, required: true },
    } as unknown as typeof fixture.checkout;
    ctx = fixture.checkoutContextValue({}, { checkout, state: { phase: 'buyer', checkout, error: null } as never });
    type Props = { id?: string; autoComplete?: string; required?: boolean; 'aria-describedby'?: string };
    type Handlers = { onChange: (event: unknown) => void };
    const screen = () => render(BuyerScreen as never, {} as never);
    const byType = (type: string) => fixture.elements(screen()).filter((element) => element.type === type);
    const taxId = () =>
      byType('input').find((element) => (element.props as Props).id?.endsWith('-taxId'))!.props as Props;
    const choose = (country: string) =>
      (byType('select')[0].props as Handlers).onChange({ target: { value: country } });
    /** The cell of the form that holds the field: its label, the field and what stands under it. */
    const cell = () =>
      byType('div')
        .filter((element) => fixture.elements(element).some((part) => (part.props as Props).id === taxId().id))
        .at(-1)!.props as { className: string };

    (fixture.ofType(screen(), CheckBox)[0].props as Handlers).onChange({ target: { checked: true } });
    choose('CA');
    expect(taxId()).toMatchObject({ required: true });
    expect(taxId()['aria-describedby']).toBeUndefined();
    expect(fixture.text(screen())).not.toContain('Social Security');
    expect(cell().className).not.toContain('col-span-2');

    choose('US');
    expect(taxId()).toMatchObject({ required: false });
    const hint = byType('span').find((element) => (element.props as Props).id === taxId()['aria-describedby'])!;
    expect(fixture.text(hint)).toBe(defaultLabels.buyer.taxIdHintUs);
    // Half of a row would make three lines of the hint
    expect(cell().className).toContain('col-span-2');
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
