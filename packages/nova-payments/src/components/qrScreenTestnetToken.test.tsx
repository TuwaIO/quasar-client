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
vi.mock('../hooks/useOutOfGas', () => ({ useOutOfGas: () => null }));

const { render, unmount } = await import('../testing/hookHarness');
const fixture = await import('../testing/checkoutFixture');
const { CopyButton } = await import('./ScreenParts');
const { QrScreen } = await import('./QrScreen');

const MAINNET = 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp';
const DEVNET = 'solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1';
const USDC = '4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU';
const PAY_URL = 'https://pay.example.com/pay/t';
const NOW = Date.parse('2026-11-25T07:53:10Z');

/** The Solana Pay code of a method, its price locked. */
function qr(chainId: string, symbol: string, over: { payUrl?: string; expired?: true } = {}) {
  const method = fixture.method('by-code', symbol, chainId);
  const checkout = { ...fixture.checkout, methods: [method] } as typeof fixture.checkout;
  const decimals = symbol === 'SOL' ? 9 : 6;
  const quote = {
    methodId: method.id,
    payer: null,
    instructions: {
      family: 'solana',
      chainId,
      to: 'AobnbeZ6',
      token: symbol === 'SOL' ? 'native' : USDC,
      amount: '1000000',
      decimals,
      symbol,
      reference: 'r',
      solanaPayUrl: 'solana:AobnbeZ6?amount=1',
    },
    amountToSend: '1000000',
    cryptoAmountExpected: '1000000',
    amountDue: '1000000',
    decimals,
    expiresAt: new Date(NOW + (over.expired ? -1_000 : 600_000)).toISOString(),
  };
  const state = { ...fixture.checkoutContextValue({}).state, phase: 'awaitingPayment', checkout, quote, error: null };
  ctx = fixture.checkoutContextValue(
    {},
    { checkout, now: NOW, payWith: 'qr', payUrl: over.payUrl ?? PAY_URL, state: state as never },
  );
  return render(QrScreen, {});
}
const links = (tree: unknown) =>
  fixture.ofType(tree, CopyButton).filter(({ props }) => String(props.text).startsWith('http'));

afterEach(() => unmount());

// In its Testnet Mode the scanner of Phantom took a code for USDC on Devnet for one of SOL, with no word of the token: a
// merchant who tried the checkout saw "not enough SOL" with the USDC in the same wallet
describe('the Solana Pay code of a token on a test network', () => {
  const NOTE =
    "Phantom's scanner may not recognize USDC on Solana Devnet. To pay with Phantom, open the payment link in the browser inside its app.";

  it('says how to pay with Phantom, and gives the link to open there', () => {
    const tree = qr(DEVNET, 'USDC');
    expect(fixture.text(tree)).toContain(NOTE);
    expect(links(tree).map(({ props }) => [props.text, props.label])).toEqual([[PAY_URL, 'Copy payment link']]);
  });

  it('says it without a link where the page has none to give', () => {
    const tree = qr(DEVNET, 'USDC', { payUrl: 'javascript:alert(1)' });
    expect(fixture.text(tree)).toContain(NOTE);
    expect(links(tree)).toEqual([]);
  });

  it.each([
    ['of SOL, which the scanner reads', DEVNET, 'SOL', {}],
    ['on the main network', MAINNET, 'USDC', {}],
    ['once its price has expired', DEVNET, 'USDC', { expired: true }],
  ] as const)('is not said of a code %s', (_when, chainId, symbol, over) => {
    const tree = qr(chainId, symbol, over);
    expect(fixture.text(tree)).not.toContain('scanner');
    expect(links(tree)).toEqual([]);
  });
});
