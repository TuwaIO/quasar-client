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
vi.mock('../hooks/useSolanaClusterSync', () => ({ useSolanaClusterSync: () => undefined }));
vi.mock('../hooks/useAsyncValue', () => ({ useAsyncValue: () => null, useRereadValue: () => null }));
vi.mock('../hooks/usePayment', () => ({ usePayment: () => ({ status: 'idle', problem: null }) }));

const { render, unmount } = await import('../testing/hookHarness');
const fixture = await import('../testing/checkoutFixture');
const { PrimaryButton, ScreenContent, ScreenError, SecondaryButton } = await import('./ScreenParts');
const { RadioCards } = await import('./RadioCards');
const { MethodScreen } = await import('./MethodScreen');
const { PayScreen } = await import('./PayScreen');

type Props = Record<string, unknown>;

const refused = { code: 'price_no_rpc', message: 'raw', status: 409 };
const CHOOSE_ANOTHER = 'This page cannot take this method. Choose another one.';

/** The checkout after a price in USDC on Base was refused and the methods were read again: those of `ids` are left. */
function afterRefusal(ids: string[], state: Props = {}, extra: Partial<CheckoutContextValue> = {}) {
  const methods = fixture.methods.filter(({ id }) => ids.includes(id));
  const checkout = { ...fixture.checkout, methods } as typeof fixture.checkout;
  const { actions, store } = fixture.fakeStore();
  const base = fixture.checkoutContextValue({}).state;
  ctx = fixture.checkoutContextValue(
    {},
    { checkout, store, ...extra, state: { ...base, checkout, error: refused, ...state } as never },
  );
  return actions;
}

const one = (tree: unknown, type: unknown) => fixture.ofType(tree, type)[0] as ReactElement<Props> | undefined;
const errors = (tree: unknown) => fixture.ofType(tree, ScreenError).map((element) => fixture.text(element));

afterEach(() => unmount());

// Quasar refused the method the buyer chose, and the checkout no longer lists it
describe('the page once the chosen method left the list', () => {
  it('sends the buyer to the methods that are left, none of them chosen for them', () => {
    const actions = afterRefusal(['usdc-eth', 'sol']);
    const tree = render(MethodScreen, {});
    expect(errors(tree)).toEqual([CHOOSE_ANOTHER]);
    const tokens = one(tree, RadioCards)?.props;
    expect((tokens?.items as { symbol: string }[]).map(({ symbol }) => symbol)).toEqual(['USDC', 'SOL']);
    expect(tokens?.value).toBeNull();
    expect(actions.selectMethod).not.toHaveBeenCalled();
    expect(one(tree, PrimaryButton)?.props.disabled).toBe(true);
  });

  it('says that no method is left and whom to ask, instead of sending the buyer to another one', () => {
    afterRefusal([]);
    const tree = render(MethodScreen, {});
    expect(errors(tree)).toEqual(['This invoice cannot be paid with any method right now. Contact the seller.']);
    expect(one(tree, PrimaryButton)).toBeUndefined();
  });

  it('leads back to the methods from a price that ended there', () => {
    const quote = { methodId: 'usdc-base', instructions: { family: 'eip155', chainId: 8453 }, expiresAt: null };
    afterRefusal(['sol'], { phase: 'awaitingPayment', quote }, { screen: 'pay' });
    const tree = render(PayScreen, {});
    expect(one(tree, ScreenContent)?.props.title).toBe(CHOOSE_ANOTHER);
    expect(one(tree, PrimaryButton)).toBeUndefined();
    (one(tree, SecondaryButton)?.props.onClick as () => void)();
    expect(ctx.backToMethods).toHaveBeenCalledOnce();
  });
});
