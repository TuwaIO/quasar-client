import type { ReactElement } from 'react';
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
const { formatLabel } = await import('../i18n');
const { PaidScreen, PaidExtraTransfer } = await import('./PaidScreen');
const { FooterAction, ScreenError, SecondaryButton } = await import('./ScreenParts');
const { StatusHead } = await import('./StatusHead');

type Props = Record<string, unknown>;
const EXTRA_HASH = `0x${'f'.repeat(64)}`;

function setupPaid(submitResult = true) {
  const { store, actions } = fixture.fakeStore();
  actions.submit.mockResolvedValue(submitResult);
  const checkout = {
    ...fixture.checkout,
    invoice: {
      ...fixture.checkout.invoice,
      status: 'paid',
      payments: [
        {
          txKey: `0x${'a'.repeat(64)}`,
          chainId: 'eip155:8453',
          amount: '89540000',
          symbol: 'USDC',
          decimals: 6,
          from: '0x1111111111111111111111111111111111111111',
          at: '2026-10-08T12:01:00.000Z',
        },
      ],
    },
  } as typeof fixture.checkout;
  ctx = fixture.checkoutContextValue(
    {},
    {
      checkout,
      store,
      wallet: {
        address: '0x1111111111111111111111111111111111111111',
        chainId: 'eip155:8453',
        family: 'eip155',
        connectorType: 'evm:rabby',
        walletId: 'rabby',
        name: 'Rabby',
        connection: null,
      },
      state: { ...fixture.checkoutContextValue({}).state, checkout, phase: 'paid' } as never,
    },
  );
  return { actions };
}

afterEach(() => unmount());

describe('extra transfer submission on PaidScreen', () => {
  it('mounts the collapsible extra-transfer control while keeping the paid outcome immutable', () => {
    setupPaid();
    const tree = render(PaidScreen, {});
    expect(fixture.ofType(tree, StatusHead)[0].props).toMatchObject({ mark: 'paid', chip: 'Paid' });
    expect(fixture.ofType(tree, PaidExtraTransfer)).toHaveLength(1);
  });

  it('validates the hash, submits through the checkout store, and displays non-promissory recorded confirmation', async () => {
    const { actions } = setupPaid(true);
    let tree = render(PaidExtraTransfer, {});
    const toggle = fixture.ofType(tree, FooterAction)[0] as ReactElement<Props>;
    expect(toggle.props.children).toBe(ctx.labels.paid.extraTransferToggle);
    (toggle.props.onClick as () => void)();

    tree = render(PaidExtraTransfer, {});
    expect(fixture.text(tree)).toContain(formatLabel(ctx.labels.paid.extraTransferHint, { merchant: 'Cosmos' }));
    const input = () => fixture.elements(tree).find((el) => el.type === 'input')!;
    const form = () => fixture.elements(tree).find((el) => el.type === 'form')!;

    // Invalid hash rejected locally without calling submit
    (input().props.onChange as (event: unknown) => void)({ target: { value: 'not-a-hash' } });
    tree = render(PaidExtraTransfer, {});
    await (form().props.onSubmit as (event: { preventDefault: () => void }) => Promise<void>)({
      preventDefault: () => undefined,
    });
    tree = render(PaidExtraTransfer, {});
    expect(actions.submit).not.toHaveBeenCalled();
    expect(fixture.text(fixture.ofType(tree, ScreenError)[0])).toBe(ctx.labels.outcome.nameHashInvalid);

    // Valid hash submitted through store.submit and shows exact non-promissory confirmation
    (input().props.onChange as (event: unknown) => void)({ target: { value: EXTRA_HASH } });
    tree = render(PaidExtraTransfer, {});
    await (form().props.onSubmit as (event: { preventDefault: () => void }) => Promise<void>)({
      preventDefault: () => undefined,
    });
    tree = render(PaidExtraTransfer, {});
    expect(actions.submit).toHaveBeenCalledWith({
      txKey: EXTRA_HASH,
      from: '0x1111111111111111111111111111111111111111',
    });
    expect(fixture.text(tree)).toContain(formatLabel(ctx.labels.paid.extraTransferRecorded, { merchant: 'Cosmos' }));
  });

  // Paid from a phone by a QR code, and once more by mistake: this form is the only way Quasar hears of the second transfer
  it('names the wallet that paid the invoice while no wallet is connected', async () => {
    const { actions } = setupPaid(true);
    ctx = { ...ctx, wallet: null };
    let tree = render(PaidExtraTransfer, {});
    ((fixture.ofType(tree, FooterAction)[0] as ReactElement<Props>).props.onClick as () => void)();
    tree = render(PaidExtraTransfer, {});
    const input = fixture.elements(tree).find((el) => el.type === 'input')!;
    (input.props.onChange as (event: unknown) => void)({ target: { value: EXTRA_HASH } });
    tree = render(PaidExtraTransfer, {});
    const form = fixture.elements(tree).find((el) => el.type === 'form')!;
    await (form.props.onSubmit as (event: { preventDefault: () => void }) => Promise<void>)({
      preventDefault: () => undefined,
    });
    expect(actions.submit).toHaveBeenCalledWith({
      txKey: EXTRA_HASH,
      from: '0x1111111111111111111111111111111111111111',
    });
  });

  it('shows the refusal error when Quasar refuses the extra transaction', async () => {
    setupPaid(false);
    let tree = render(PaidExtraTransfer, {});
    ((fixture.ofType(tree, FooterAction)[0] as ReactElement<Props>).props.onClick as () => void)();
    tree = render(PaidExtraTransfer, {});
    const input = fixture.elements(tree).find((el) => el.type === 'input')!;
    (input.props.onChange as (event: unknown) => void)({ target: { value: EXTRA_HASH } });
    tree = render(PaidExtraTransfer, {});
    const form = fixture.elements(tree).find((el) => el.type === 'form')!;
    await (form.props.onSubmit as (event: { preventDefault: () => void }) => Promise<void>)({
      preventDefault: () => undefined,
    });
    tree = render(PaidExtraTransfer, {});
    expect(fixture.ofType(tree, SecondaryButton)).toHaveLength(1);
    expect(fixture.text(fixture.ofType(tree, ScreenError)[0])).toBe(ctx.labels.outcome.nameHashRefused);
  });
});
