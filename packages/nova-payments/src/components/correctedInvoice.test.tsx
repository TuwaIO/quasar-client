/**
 * @file The whole checkout with stores of its own over a small Quasar on a local port: the seller corrects the invoice while the
 * wallet still shows its payment, and the buyer opens the new one from it.
 */
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import type { CheckoutQuote, CheckoutState } from '@tuwaio/quasar-sdk/checkout';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { PaymentsAdapter } from '../adapters/types';
import type { CheckoutWallet } from '../utils/methods';
import type { CheckoutContextValue } from './checkoutContext';

vi.mock('react', async () => ({
  ...(await vi.importActual<object>('react')),
  ...(await import('../testing/hookHarness')).hooks,
}));

const wallet: CheckoutWallet = {
  address: '0x1111111111111111111111111111111111111111',
  chainId: 'eip155:8453',
  family: 'eip155',
  connectorType: 'evm:metamask',
  walletId: 'metamask',
  name: 'MetaMask',
  connection: null,
};
let baseUrl = '';
vi.mock('../hooks/useNovaPayments', () => ({ useNovaPayments: () => ({ baseUrl, adapters: [] }) }));
vi.mock('../hooks/useConnectedWallet', () => ({
  useConnectedWallet: () => wallet,
  useSatelliteConnectors: () => ({}),
}));
vi.mock('../hooks/useConnectionLocale', () => ({ useConnectionLocale: vi.fn() }));
vi.mock('../hooks/useWalletConnection', () => ({
  useWalletConnection: () => ({ connect: vi.fn(() => true), connecting: false }),
}));
vi.mock('../hooks/useCheckoutStore', async (original) => ({
  ...(await original<object>()),
  useCheckoutState: (store: { getState: () => unknown }, select: (state: unknown) => unknown) =>
    select(store.getState()),
}));

const { render, unmount } = await import('../testing/hookHarness');
const fixture = await import('../testing/checkoutFixture');
const { usePayment } = await import('../hooks/usePayment');
const { PaymentWalletError } = await import('../utils/walletErrors');
const { CheckoutContextProvider } = await import('./checkoutContext');
const { PaymentCheckout } = await import('./PaymentCheckout');

/** What Quasar answers of an invoice, by its checkout token. */
let views: Record<string, ReturnType<typeof viewOf>>;
/** The transactions the page handed over: of which token, and what it was told. */
let submits: { token: string; txKey: string; answer: number }[];
/** The answers to the next hand-overs; 202 once there are no more. */
let answers: number[];
let reads: string[];

const invoiceOf = (id: string, over: object = {}) => ({
  ...fixture.checkout.invoice,
  id,
  number: id.toUpperCase(),
  locale: 'en',
  pendingPayments: 0,
  unresolvedPayments: 0,
  rejectedPayments: [],
  ...over,
});
const viewOf = (id: string, over: object = {}) => ({
  ...fixture.checkout,
  buyer: { collect: 'off', required: false, companyInvoice: false },
  consent: null,
  quote: null,
  invoice: invoiceOf(id, over),
});

const quasar = createServer((request, response) => {
  const [, token, route] = /\/checkout\/([^/]+)\/?(.*)$/.exec(request.url ?? '') ?? [];
  let body = '';
  request.on('data', (part) => (body += part));
  request.on('end', () => {
    let status = 200;
    let answer: object = views[token];
    if (route === 'submit') {
      status = answers.shift() ?? 202;
      const { txKey } = JSON.parse(body) as { txKey: string };
      submits.push({ token, txKey, answer: status });
      // Recorded, it is on its way until Quasar says what became of it
      if (status === 202) views[token].invoice = { ...views[token].invoice, pendingPayments: 1, unresolvedPayments: 1 };
      answer = status === 202 ? { txKey, status: 'submitted' } : { error: { code: 'unavailable', message: '' } };
    } else {
      reads.push(token);
    }
    response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(answer));
  });
});
beforeAll(async () => {
  await new Promise<void>((resolve) => quasar.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${(quasar.address() as AddressInfo).port}`;
});
afterAll(() => {
  quasar.closeAllConnections();
  quasar.close();
});
beforeEach(() => {
  views = { tok_1: viewOf('inv-1'), tok_2: viewOf('inv-2'), tok_3: viewOf('inv-3') };
  submits = [];
  answers = [];
  reads = [];
});
afterEach(() => {
  unmount();
  vi.useRealTimers();
});

const quote = {
  methodId: 'usdc-base',
  payer: `eip155:8453:${wallet.address}`,
  instructions: { family: 'eip155', chainId: 8453, to: '0x2', token: '0x3', amount: '1', decimals: 6, symbol: 'USDC' },
  decimals: 6,
  symbol: 'USDC',
  expiresAt: null,
  gasless: null,
} as unknown as CheckoutQuote;

const onClose = vi.fn();
const PAGE = {
  token: 'tok_1',
  display: 'inline',
  payUrl: 'https://pay.example/pay/tok_1',
  payoutAddresses: ['0x52908400098527886E0F7030069857D2E4169EE7'],
} as const;
/** The checkout as it is now: what its parts share. */
const checkout = () =>
  fixture.ofType(
    render(PaymentCheckout, { ...PAGE, EventSource: null, pollMs: 20, onClose }, 'checkout'),
    CheckoutContextProvider,
  )[0].props.value as CheckoutContextValue;
const shows = (screen: string, number: string) =>
  vi.waitFor(() => {
    const { screen: now, checkout: view } = checkout();
    expect([now, view?.invoice.number]).toEqual([screen, number]);
  });

/** Presses Pay on the invoice shown: the wallet shows its request, which the test answers. */
const askWallet = async () => {
  let confirm!: (hash: string) => void;
  let decline!: () => void;
  const answer = new Promise<string>((resolve, reject) => {
    confirm = resolve;
    decline = () => reject(new PaymentWalletError('declined', 'The buyer declined'));
  });
  const { store, onPaymentSent } = checkout();
  // The store checks whom the price pays, and this one names nobody: the page has verified it all the same, as on the pay step
  store.setState({ quote, phase: 'awaitingPayment' } as Partial<CheckoutState>);
  await vi.waitFor(() => expect(['checking', undefined]).not.toContain(store.getState().payeeCheck?.status));
  store.setState({ payeeCheck: { quote, status: 'verified', signed: true } } as Partial<CheckoutState>);
  const adapter = {
    family: 'eip155',
    getBalance: async () => 0n,
    sendTransfer: () => answer,
  } as unknown as PaymentsAdapter;
  const step = { adapter, store, quote, wallet, path: 'transfer' as const, paymasterUrl: null, onSent: onPaymentSent };
  const paying = (
    render(usePayment, step, `pay ${store.getState().checkout?.invoice.id}`) as ReturnType<typeof usePayment>
  ).pay();
  expect(checkout().walletRequest).toBe('waiting');
  return { confirm, decline, paying };
};

/** The seller corrects an invoice, of which Quasar knows more as it may, and the buyer opens the new one from it. */
const correct = async (from: number, known: object = {}) => {
  const replacedBy = { number: `INV-${from + 1}`, status: 'open', checkoutToken: `tok_${from + 1}` };
  views[`tok_${from}`] = viewOf(`inv-${from}`, { ...known, status: 'cancelled', replacedBy });
  await shows('replaced', `INV-${from}`);
  checkout().openInvoice(`tok_${from + 1}`);
  await shows('method', `INV-${from + 1}`);
};

describe('an invoice opened in place of a corrected one', () => {
  // The way out of a buyer whose wallet gives no answer
  it('has a link of its own for a phone, with the addresses the merchant pinned', async () => {
    await shows('method', 'INV-1');
    const pins = `#payout=${PAGE.payoutAddresses[0]}`;
    expect(checkout().payUrl).toBe(`https://pay.example/pay/tok_1${pins}`);
    await correct(1);
    expect(checkout().payUrl).toBe(`https://pay.example/pay/tok_2${pins}`);
  });

  it('knows that the wallet still asks for the payment of that one, until the buyer declines it', async () => {
    await shows('method', 'INV-1');
    const request = await askWallet();
    await correct(1);
    expect(checkout()).toMatchObject({
      earlierInvoices: [{ number: 'INV-1', asked: true, paid: null }],
      walletBusy: true,
    });
    request.decline();
    await request.paying;
    expect(checkout()).toMatchObject({ earlierInvoices: [], walletBusy: false });
    expect(submits).toEqual([]);
  });

  /** The buyer confirms the payment of the first invoice on the page of the second. Without an event stream the first is read calmly. */
  const paidLate = async () => {
    await shows('method', 'INV-1');
    const request = await askWallet();
    await correct(1);
    vi.useFakeTimers({ toFake: ['setInterval'] });
    request.confirm('0xhash');
    await request.paying;
    expect(submits).toEqual([{ token: 'tok_1', txKey: '0xhash', answer: 202 }]);
    expect(checkout()).toMatchObject({ screen: 'method', ...PAID });
  };
  const PAID = { earlierInvoices: [{ number: 'INV-1', asked: false, paid: 'sent' }], walletBusy: false };
  /** Quasar says something new of the first invoice, and the page has read it. */
  const told = async (over: object) => {
    views.tok_1 = viewOf('inv-1', over);
    reads = [];
    await vi.advanceTimersByTimeAsync(20_000);
    await vi.waitFor(() => expect(reads).toContain('tok_1'));
    await new Promise((resolve) => setTimeout(resolve, 20));
  };

  it('knows of its payment until the seller returns it, and closes without "Nothing is sent yet"', async () => {
    onClose.mockClear();
    await paidLate();
    // It arrived after the correction: the seller decides what happens to it
    await told({ status: 'needs_review' });
    expect(checkout()).toMatchObject(PAID);
    checkout().close?.();
    expect(onClose).toHaveBeenCalledOnce();
    await told({ status: 'refunded' });
    expect(checkout()).toMatchObject({ screen: 'method', earlierInvoices: [] });
    expect(checkout().checkout?.invoice.number).toBe('INV-2');
  });

  it.each(['reverted', 'cancelled'])('forgets its payment when it ended on the network as %s', async (reason) => {
    await paidLate();
    const rejected = { txKey: '0xhash', reason, final: true };
    await told({ status: 'cancelled', rejectedPayments: [rejected], rejectedTxKeys: ['0xhash'] });
    expect(checkout()).toMatchObject({ screen: 'method', earlierInvoices: [], walletBusy: false });
  });

  describe('that the buyer had tried to pay before', () => {
    const paid = async () => {
      const request = await askWallet();
      request.confirm('0xhash');
      await request.paying;
    };
    /** Quasar refused that payment, for good. */
    const refused = async (rejection: object) => {
      const rejectedPayments = [{ txKey: '0xhash', final: true, ...rejection }];
      const known = { rejectedPayments, rejectedTxKeys: ['0xhash'] };
      views.tok_1 = viewOf('inv-1', known);
      await vi.waitFor(() => expect(checkout().state.error).not.toBeNull());
      return known;
    };
    beforeEach(() => shows('method', 'INV-1'));

    it('knows of the payment on its way', async () => {
      await paid();
      await correct(1, { pendingPayments: 1, unresolvedPayments: 1 });
      expect(checkout()).toMatchObject(PAID);
    });

    it('knows of a transaction that moved money and did not pay it', async () => {
      await paid();
      await correct(1, await refused({ reason: 'no_matching_transfer', movedMoney: true }));
      expect(checkout()).toMatchObject(PAID);
    });

    it('knows nothing of one that failed with the money still in the wallet', async () => {
      await paid();
      await correct(1, await refused({ reason: 'reverted' }));
      expect(checkout().earlierInvoices).toEqual([]);
    });

    it('knows that a phone may have paid it by its QR code, also after a payment that failed', async () => {
      checkout().setPayWith('qr');
      checkout().setHandoff(true);
      expect(checkout().screen).toBe('qr');
      checkout().setPayWith('wallet');
      checkout().setHandoff(false);
      await paid();
      await correct(1, await refused({ reason: 'reverted' }));
      expect(checkout().earlierInvoices).toEqual([{ number: 'INV-1', asked: false, paid: 'perhaps' }]);
      // Nobody knows that it did, so the page asks before it closes, as with nothing sent
      onClose.mockClear();
      checkout().close?.();
      expect(onClose).not.toHaveBeenCalled();
    });
  });

  // The store of the invoice the buyer left was gone by then: one hand-over that failed was the last
  it('hands its payment over again when Quasar did not answer', async () => {
    await shows('method', 'INV-1');
    const request = await askWallet();
    await correct(1);
    answers = [503];
    request.confirm('0xhash');
    await request.paying;
    expect(submits.map(({ answer }) => answer)).toEqual([503]);
    await vi.waitFor(() => expect(submits.map(({ answer }) => answer)).toEqual([503, 202]), { timeout: 4000 });
    expect(checkout().earlierInvoices).toEqual([{ number: 'INV-1', asked: false, paid: 'sent' }]);
  });

  it('knows of the first of them after a second correction', async () => {
    await shows('method', 'INV-1');
    const request = await askWallet();
    await correct(1);
    await correct(2);
    expect(checkout()).toMatchObject({
      earlierInvoices: [{ number: 'INV-1', asked: true, paid: null }],
      walletBusy: true,
    });
    request.decline();
    await request.paying;
    expect(checkout().earlierInvoices).toEqual([]);
  });

  it('asks before it closes while nothing was sent, and reads nothing once the page is gone', async () => {
    onClose.mockClear();
    await shows('method', 'INV-1');
    const request = await askWallet();
    await correct(1);
    checkout().close?.();
    expect(onClose).not.toHaveBeenCalled();
    request.confirm('0xhash');
    await request.paying;
    await vi.waitFor(() => {
      checkout();
      expect(reads.slice(-6)).toEqual(expect.arrayContaining(['tok_1', 'tok_2']));
    });
    unmount();
    await new Promise((resolve) => setTimeout(resolve, 60));
    reads = [];
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(reads).toEqual([]);
  });
});
