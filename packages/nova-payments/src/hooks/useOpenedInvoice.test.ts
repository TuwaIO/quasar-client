import type { CheckoutError, CheckoutQuote, CheckoutState, CheckoutStore } from '@tuwaio/quasar-sdk/checkout';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createStore } from 'zustand/vanilla';

import type { PaymentsAdapter } from '../adapters/types';
import type { CheckoutWallet } from '../utils/methods';

vi.mock('react', async () => ({
  ...(await vi.importActual<object>('react')),
  ...(await import('../testing/hookHarness')).hooks,
}));

const { render, timesStateSet, unmount } = await import('../testing/hookHarness');
const { useOpenedInvoice } = await import('./useOpenedInvoice');
const { OPEN_REQUEST_MS, usePayment } = await import('./usePayment');
const { PaymentWalletError } = await import('../utils/walletErrors');

const wallet = {
  address: '0xAbCdEf1111111111111111111111111111111111',
  chainId: 'eip155:8453',
  family: 'eip155',
  connectorType: 'evm:metamask',
} as CheckoutWallet;
const quote = {
  instructions: { family: 'eip155', chainId: 8453, to: '0x2', token: '0x3', amount: '1', decimals: 6, symbol: 'USDC' },
  gasless: null,
} as unknown as CheckoutQuote;

/** The store of an invoice the seller corrected: cancelled, with a price the wallet was asked to pay before. */
const corrected = () =>
  createStore(() => ({
    invoiceStatus: 'cancelled',
    error: null,
    submit: async () => true,
    relay: async () => true,
    payeeCheck: { quote, status: 'verified', signed: true },
  })) as unknown as CheckoutStore;

let asked = 0;
/** Presses Pay on the invoice of the store: the wallet shows its request, which the test answers. */
const askWallet = (store: CheckoutStore, onSent?: () => void) => {
  let confirm!: (hash: string) => void;
  let decline!: () => void;
  const answer = new Promise<string>((resolve, reject) => {
    confirm = resolve;
    decline = () => reject(new PaymentWalletError('declined', 'The buyer declined'));
  });
  const adapter = {
    family: 'eip155',
    getBalance: async () => 0n,
    sendTransfer: () => answer,
  } as unknown as PaymentsAdapter;
  const step = { adapter, store, quote, wallet, path: 'transfer' as const, paymasterUrl: null, onSent };
  const paying = (render(usePayment, step, `pay ${(asked += 1)}`) as ReturnType<typeof usePayment>).pay();
  return { confirm, decline, paying };
};

const page = (token = 'tok_1') => render(useOpenedInvoice, token) as ReturnType<typeof useOpenedInvoice>;
/** What the page knew of the first invoice as the buyer opened the next one. */
const leaving = (store: CheckoutStore, known: object = {}) => ({
  store,
  number: 'INV-1',
  sent: false,
  qrShown: false,
  error: null,
  ...known,
});
const setState = (store: CheckoutStore, state: object) => store.setState(state as Partial<CheckoutState>);

afterEach(() => {
  unmount();
  vi.useRealTimers();
});

describe('the invoice a page shows', () => {
  it('is that of its token, then the one opened in its place', () => {
    expect(page().token).toBe('tok_1');
    page().open('tok_2', leaving(corrected()));
    expect(page().token).toBe('tok_2');
  });

  it('is that of another token the page gives, with nothing of the ones before', () => {
    const store = corrected();
    void askWallet(store);
    page().open('tok_2', leaving(store));
    expect(page().earlierInvoices).toHaveLength(1);
    const other = page('tok_other');
    expect(other.token).toBe('tok_other');
    expect(other.earlierInvoices).toEqual([]);
    expect(other.isWalletAsked(wallet)).toBe(false);
  });

  it('is the one opened in its place, with what is open, also once the page gives its token itself', () => {
    const store = corrected();
    void askWallet(store);
    page().open('tok_2', leaving(store));
    expect(page('tok_2').token).toBe('tok_2');
    expect(page('tok_2').earlierInvoices).toEqual([{ number: 'INV-1', asked: true, paid: null }]);
  });
});

// The wallet shows the request of the old invoice before that of the new one: the same amount, to the same seller. The page of
// the new one said nothing of it, and a buyer who confirmed both paid twice
describe('what is open of the invoice a corrected one replaced', () => {
  it('is nothing when its payment was never asked for', () => {
    const store = corrected();
    page().open('tok_2', leaving(store));
    expect(page().earlierInvoices).toEqual([]);
    expect(page().keeps(store)).toBe(false);
  });

  it('is the request the wallet shows, until the buyer declines it there', async () => {
    const store = corrected();
    const request = askWallet(store);
    page().open('tok_2', leaving(store));
    expect(page().earlierInvoices).toEqual([{ number: 'INV-1', asked: true, paid: null }]);
    request.decline();
    await request.paying;
    expect(page().earlierInvoices).toEqual([]);
  });

  it('is no request a wallet lost: nobody answered it in ten minutes', () => {
    vi.useFakeTimers();
    const store = corrected();
    void askWallet(store);
    page().open('tok_2', leaving(store));
    vi.setSystemTime(Date.now() + OPEN_REQUEST_MS);
    expect(page().earlierInvoices).toEqual([]);
    expect(page().isWalletAsked(wallet)).toBe(false);
  });

  it('is its payment once the wallet sent it, also after Quasar has it', async () => {
    const store = corrected();
    const request = askWallet(store, () => page().noteSent(store));
    page().open('tok_2', leaving(store));
    request.confirm('0xhash');
    await request.paying;
    expect(page().earlierInvoices).toEqual([{ number: 'INV-1', asked: false, paid: 'sent' }]);
  });

  it('is a payment the wallet took and Quasar does not have yet', async () => {
    const store = corrected();
    let recorded!: (value: boolean) => void;
    setState(store, { submit: () => new Promise<boolean>((resolve) => (recorded = resolve)) });
    const request = askWallet(store);
    page().open('tok_2', leaving(store));
    request.confirm('0xhash');
    await vi.waitFor(() => expect(page().earlierInvoices).toEqual([{ number: 'INV-1', asked: false, paid: 'sent' }]));
    // Nothing waits in the wallet once it answered
    expect(page().isWalletAsked(wallet)).toBe(false);
    recorded(true);
    await request.paying;
  });

  it('is a payment sent before the buyer opened the new one', () => {
    page().open('tok_2', leaving(corrected(), { sent: true }));
    expect(page().earlierInvoices).toEqual([{ number: 'INV-1', asked: false, paid: 'sent' }]);
  });

  it('is a payment there may have been when only a QR code of it showed', () => {
    page().open('tok_2', leaving(corrected(), { qrShown: true }));
    expect(page().earlierInvoices).toEqual([{ number: 'INV-1', asked: false, paid: 'perhaps' }]);
  });

  it('goes along when the new invoice is corrected as well', () => {
    const first = corrected();
    const second = corrected();
    void askWallet(first);
    page().open('tok_2', leaving(first));
    page().open('tok_3', leaving(second, { number: 'INV-2', sent: true }));
    expect(page().token).toBe('tok_3');
    expect(page().earlierInvoices).toEqual([
      { number: 'INV-1', asked: true, paid: null },
      { number: 'INV-2', asked: false, paid: 'sent' },
    ]);
    expect([first, second].map(page().keeps)).toEqual([true, true]);
  });

  it('keeps what is known of each invoice apart', () => {
    const [first, second] = [corrected(), corrected()];
    page().open('tok_2', leaving(first, { qrShown: true }));
    page().open('tok_3', leaving(second, { number: 'INV-2', qrShown: true }));
    page().noteSent(second);
    expect(page().earlierInvoices.map(({ paid }) => paid)).toEqual(['perhaps', 'sent']);
  });
});

describe('a payment of the invoice a corrected one replaced', () => {
  const failure = (code: string, reason: string) => ({ code, reason, message: '' }) as unknown as CheckoutError;
  /** The page after the buyer opened the new invoice, with a payment of the first one on its way. */
  const sent = (known: object = {}) => {
    const store = corrected();
    page().open('tok_2', leaving(store, { sent: true, ...known }));
    page();
    return store;
  };

  it('is over once the seller returned it', () => {
    const store = sent();
    setState(store, { invoiceStatus: 'needs_review' });
    expect(page().earlierInvoices).toHaveLength(1);
    setState(store, { invoiceStatus: 'refunded' });
    expect(page().earlierInvoices).toEqual([]);
  });

  it('is over once the seller returned it, also one a phone may have made', () => {
    const store = sent({ sent: false, qrShown: true });
    expect(page().earlierInvoices).toEqual([{ number: 'INV-1', asked: false, paid: 'perhaps' }]);
    setState(store, { invoiceStatus: 'refunded' });
    expect(page().earlierInvoices).toEqual([]);
  });

  it('is over once it failed for good, and no money left', () => {
    const store = sent();
    setState(store, { error: failure('payment_failed', 'reverted') });
    expect(page().earlierInvoices).toEqual([]);
  });

  it('still counts when it moved money without paying the invoice', () => {
    const store = sent();
    setState(store, { error: failure('payment_mismatch', 'no_matching_transfer') });
    expect(page().earlierInvoices).toHaveLength(1);
  });

  it('still counts next to a payment that had failed before it', () => {
    const before = failure('payment_failed', 'reverted');
    const store = sent({ error: before });
    setState(store, { error: before });
    expect(page().earlierInvoices).toHaveLength(1);
  });

  it('is read again with every word on it, and no more once the page is gone', () => {
    const store = corrected();
    const left = vi.fn();
    const subscribe = vi.spyOn(store, 'subscribe').mockReturnValue(left);
    page().open('tok_2', leaving(store, { sent: true }));
    page();
    expect(subscribe).toHaveBeenCalledOnce();
    const before = timesStateSet();
    subscribe.mock.calls[0][0](store.getState(), store.getState());
    expect(timesStateSet()).toBe(before + 1);
    unmount();
    expect(left).toHaveBeenCalledOnce();
  });
});

describe('the wallet that still asks for the payment of the invoice before', () => {
  it('is the one that was asked, whatever the letters of its address', () => {
    const store = corrected();
    void askWallet(store);
    page().open('tok_2', leaving(store));
    expect(page().isWalletAsked(wallet)).toBe(true);
    expect(page().isWalletAsked({ ...wallet, address: wallet.address.toLowerCase() })).toBe(true);
    expect(page().isWalletAsked({ ...wallet, address: '0x9999999999999999999999999999999999999999' })).toBe(false);
    expect(page().isWalletAsked(null)).toBe(false);
  });

  it('is asked no more once it answered, whatever the answer', async () => {
    const store = corrected();
    const request = askWallet(store, () => page().noteSent(store));
    page().open('tok_2', leaving(store));
    request.confirm('0xhash');
    await request.paying;
    expect(page().isWalletAsked(wallet)).toBe(false);
  });
});
