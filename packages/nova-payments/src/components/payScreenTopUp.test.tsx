import { afterEach, expect, it, vi } from 'vitest';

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
// The wallet holds less than the price
vi.mock('../hooks/useAsyncValue', () => ({ useAsyncValue: () => null, useRereadValue: () => 1n }));
vi.mock('../hooks/usePayment', () => ({
  usePayment: () => ({ status: 'idle', problem: null, pay: vi.fn(), switchNetwork: vi.fn(), dismiss: vi.fn() }),
}));
vi.mock('../hooks/useSolanaClusterSync', () => ({ useSolanaClusterSync: () => undefined }));
vi.mock('../hooks/usePayerProof', () => ({
  usePayerProof: () => ({ step: 'idle', problem: null, request: null, confirm: vi.fn(), dismiss: vi.fn() }),
}));

const { render, unmount } = await import('../testing/hookHarness');
const fixture = await import('../testing/checkoutFixture');
const { defaultLabels } = await import('../i18n');
const { PayScreen } = await import('./PayScreen');

const PAYER = '0x1111111111111111111111111111111111111111';

/** The words and the links of the pay step of a wallet that holds too little, for a merchant's top-up link. */
function payWithTooLittle(fundingUrl: string) {
  const method = fixture.method('usdc', 'USDC', 'eip155:8453');
  const checkout = {
    ...fixture.checkout,
    methods: [method],
    merchant: { ...fixture.checkout.merchant, fundingUrl },
  } as typeof fixture.checkout;
  const quote = {
    methodId: 'usdc',
    payer: `eip155:8453:${PAYER}`,
    instructions: {
      family: 'eip155',
      chainId: 8453,
      to: '0x2222222222222222222222222222222222222222',
      token: '0x3333333333333333333333333333333333333333',
      amount: '1000000',
      decimals: 6,
      symbol: 'USDC',
    },
    amountToSend: '1000000',
    cryptoAmountExpected: '1000000',
    amountDue: '1000000',
    decimals: 6,
    markupBps: 0,
    discountBps: 0,
    gasless: null,
    transferFee: null,
    expiresAt: new Date(Date.now() + 600_000).toISOString(),
  };
  ctx = fixture.checkoutContextValue(
    {},
    {
      checkout,
      screen: 'pay',
      now: Date.now(),
      state: { phase: 'awaitingPayment', checkout, methodId: 'usdc', quote, error: null, paymasterUrl: null } as never,
      wallet: {
        family: 'eip155',
        address: PAYER,
        chainId: 'eip155:8453',
        name: 'MetaMask',
        walletId: 'metamask',
        connectorType: 'evm:metamask',
      } as never,
      adapterFor: () => ({ family: 'eip155' }) as never,
    },
  );
  const tree = render(PayScreen, {});
  return {
    text: fixture.text(tree),
    links: fixture.elements(tree).flatMap(({ type, props }) => (type === 'a' ? [props.href] : [])),
  };
}

afterEach(() => unmount());

// The merchant sets the link where to buy the token, and the buyer's browser opens it
it('leads a wallet that holds too little to the top-up link of the merchant, over http(s) only', () => {
  const shown = payWithTooLittle('https://ramp.example/buy');
  expect(shown.text).toContain(defaultLabels.pay.notEnough);
  expect(shown.links).toContain('https://ramp.example/buy');
  for (const unsafe of ['javascript:alert(1)', 'data:text/html,<script>', '//evil.example/buy']) {
    unmount();
    const { text, links } = payWithTooLittle(unsafe);
    expect(text).toContain(defaultLabels.pay.notEnough);
    expect(links).toEqual([]);
  }
});
