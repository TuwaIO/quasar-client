import type { CheckoutMethod, CheckoutQuote, CheckoutView } from '@tuwaio/quasar-sdk/checkout';
import { describe, expect, it, vi } from 'vitest';

import {
  checkoutScreen,
  checkoutSteps,
  deadlineAnnouncement,
  deadlineState,
  groupMethodsByToken,
  isFinalPaymentFailure,
  isInvoicePaymentOnTheWay,
  isInvoicePaymentUnresolved,
  isMovedMoneyFailure,
  isPaymentOnTheWay,
  isQuoteEnding,
  lockedPriceOnWallet,
  priceEndsWithInvoice,
  priceLockMinutes,
  screensPayingWallets,
  sentBeforeDeadline,
  shownLocale,
  unconfirmedFollowUp,
  unconfirmedTxKey,
  walletOnConfirmStep,
} from './checkout';
import { lockPrice } from './payerProof';

const method = (id: string, symbol: string, chainId: string, featured = false): CheckoutMethod => ({
  id,
  name: `${symbol} on ${chainId}`,
  symbol,
  chainId,
  assetId: null,
  decimals: 6,
  gasless: 'off',
  featured,
  markupBps: 0,
  discountBps: 0,
});

const BASE = 'eip155:8453';
const ETH = 'eip155:1';
const SOLANA = 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp';

const QUOTE = { object: 'checkout_quote', payer: 'eip155:8453:0x1' } as CheckoutQuote;

const view = (invoice: Partial<CheckoutView['invoice']> = {}, extra: Partial<CheckoutView> = {}) =>
  ({ invoice: { replacedBy: null, ...invoice }, ...extra }) as CheckoutView;

describe('checkoutScreen', () => {
  it('shows the step the payment is at', () => {
    expect(checkoutScreen({ phase: 'loading', checkout: null })).toBe('loading');
    expect(checkoutScreen({ phase: 'buyer', checkout: view() })).toBe('buyer');
    expect(checkoutScreen({ phase: 'selectMethod', checkout: view() })).toBe('method');
    for (const phase of ['awaitingPayment', 'submitting'] as const) {
      const quote = { payer: 'eip155:1:0x1' } as never;
      expect(checkoutScreen({ phase, checkout: view(), quote })).toBe('pay');
      expect(checkoutScreen({ phase, checkout: view(), quote }, { payWith: 'qr' })).toBe('qr');
    }
    expect(checkoutScreen({ phase: 'confirming', checkout: view() })).toBe('confirm');
  });

  // The buyer cancelled, went back to the methods and then confirmed in the wallet: the pay step has nothing to render
  it('shows that Quasar records the payment when the buyer has gone back from the price', () => {
    expect(checkoutScreen({ phase: 'submitting', checkout: view(), quote: null })).toBe('confirm');
  });

  it('stays on loading until the labels of the language are loaded, but shows an error at once', () => {
    expect(checkoutScreen({ phase: 'selectMethod', checkout: view() }, { labelsReady: false })).toBe('loading');
    expect(checkoutScreen({ phase: 'paid', checkout: view() }, { labelsReady: false })).toBe('loading');
    expect(checkoutScreen({ phase: 'error', checkout: null }, { labelsReady: false })).toBe('error');
    expect(checkoutScreen({ phase: 'selectMethod', checkout: view() }, { labelsReady: true })).toBe('method');
  });

  it('shows the QR code of the payment page before any price when the buyer continues on a phone', () => {
    expect(checkoutScreen({ phase: 'selectMethod', checkout: view() }, { payWith: 'qr', handoff: true })).toBe('qr');
    expect(checkoutScreen({ phase: 'selectMethod', checkout: view() }, { payWith: 'wallet', handoff: true })).toBe(
      'method',
    );
    expect(checkoutScreen({ phase: 'selectMethod', checkout: view() }, { payWith: 'qr' })).toBe('method');
  });

  it('shows the Solana Pay QR code for a price locked without a payer, also after the page reloads', () => {
    const qr = { ...QUOTE, payer: null } as CheckoutQuote;
    expect(checkoutScreen({ phase: 'awaitingPayment', checkout: view(), quote: qr })).toBe('qr');
    expect(checkoutScreen({ phase: 'awaitingPayment', checkout: view(), quote: QUOTE })).toBe('pay');
  });

  it('stays on the method while the first price is locked, and on the payment while a price is renewed', () => {
    expect(checkoutScreen({ phase: 'quoting', checkout: view(), quote: null })).toBe('method');
    expect(checkoutScreen({ phase: 'quoting', checkout: view(), quote: null }, { payWith: 'qr' })).toBe('method');
    expect(checkoutScreen({ phase: 'quoting', checkout: view(), quote: QUOTE })).toBe('pay');
    expect(checkoutScreen({ phase: 'quoting', checkout: view(), quote: QUOTE }, { payWith: 'qr' })).toBe('qr');
  });

  it('ends on the outcome, a replaced invoice included, and offers automatic charges after a paid one', () => {
    for (const phase of [
      'paid',
      'underpaid',
      'needs_review',
      'refunded',
      'expired',
      'cancelled',
      'blocked',
      'error',
    ] as const) {
      expect(checkoutScreen({ phase, checkout: view() })).toBe(phase);
    }
    expect(
      checkoutScreen({ phase: 'cancelled', checkout: view({ replacedBy: { number: 'INV-2', checkoutToken: 't' } }) }),
    ).toBe('replaced');
  });
});

describe('unconfirmedFollowUp of an invoice that takes no more payments', () => {
  it('names it for what it is', () => {
    expect(unconfirmedFollowUp({ code: 'payment_unconfirmed', message: 'm', reason: 'too_many_payments' })).toBe(
      'invoiceFull',
    );
  });
});

// The buyer paid an invoice past its deadline and read "This invoice has expired" until Quasar had checked the payment
describe('checkoutScreen of an expired invoice with a payment on its way', () => {
  it('shows the payment being confirmed: one this page handed over, or one Quasar reports', () => {
    expect(checkoutScreen({ phase: 'expired', checkout: view(), paymentOnTheWay: true })).toBe('confirm');
    expect(
      checkoutScreen({
        phase: 'expired',
        checkout: view(),
        paymentOnTheWay: false,
        invoicePaymentOnTheWay: true,
      }),
    ).toBe('confirm');
    // An older store: the pending payments of the checkout it read
    expect(checkoutScreen({ phase: 'expired', checkout: view({ pendingPayments: 1 } as never) })).toBe('confirm');
  });

  it('is the outcome once nothing is on its way, and for a payment with an error of its own', () => {
    const idle = { phase: 'expired' as const, checkout: view(), paymentOnTheWay: false, invoicePaymentOnTheWay: false };
    expect(checkoutScreen(idle)).toBe('expired');
    const unconfirmed = { code: 'payment_unconfirmed', message: 'm', reason: 'tx_already_used' } as never;
    expect(checkoutScreen({ ...idle, paymentOnTheWay: true, error: unconfirmed })).toBe('expired');
  });

  it('stays the outcome of a cancelled invoice: the seller gave it up', () => {
    expect(checkoutScreen({ phase: 'cancelled', checkout: view(), paymentOnTheWay: true })).toBe('cancelled');
  });
});

// The buyer is never invited to pay twice. A store of a current `@tuwaio/quasar-sdk` has the phase
// `unconfirmed` when Quasar could not confirm the payment (not found, no receipt in time…) but it may still arrive
describe('checkoutScreen of a payment that may still arrive', () => {
  it('shows the unconfirmed screen, not the payment', () => {
    expect(checkoutScreen({ phase: 'unconfirmed' as never, checkout: view(), quote: QUOTE })).toBe('unconfirmed');
    expect(checkoutScreen({ phase: 'unconfirmed' as never, checkout: view() }, { payWith: 'qr' })).toBe('unconfirmed');
  });
});

// A payment on its way that failed for good sent the page straight back to the pay step: the status the buyer was
// watching was gone, with a line of red text where it had been
describe('checkoutScreen after a payment the page followed failed', () => {
  const failed = { code: 'payment_failed', reason: 'reverted', message: 'failed' } as never;
  const after = { afterFailure: true };

  it('shows the failed step while the invoice still takes a payment, whatever step comes next', () => {
    expect(checkoutScreen({ phase: 'awaitingPayment', checkout: view(), quote: QUOTE, error: failed }, after)).toBe(
      'failed',
    );
    expect(checkoutScreen({ phase: 'selectMethod', checkout: view(), error: failed }, after)).toBe('failed');
    expect(checkoutScreen({ phase: 'underpaid', checkout: view(), error: failed }, after)).toBe('failed');
  });

  it('gives way to the step the store is at once the buyer goes on to pay again', () => {
    expect(checkoutScreen({ phase: 'awaitingPayment', checkout: view(), quote: QUOTE, error: failed })).toBe('pay');
    expect(checkoutScreen({ phase: 'selectMethod', checkout: view(), error: failed })).toBe('method');
  });

  it('is only for a payment that failed: one that may have moved money keeps its own words', () => {
    const mismatch = { code: 'payment_mismatch', message: 'moved' } as never;
    expect(checkoutScreen({ phase: 'awaitingPayment', checkout: view(), quote: QUOTE, error: mismatch }, after)).toBe(
      'pay',
    );
    expect(checkoutScreen({ phase: 'awaitingPayment', checkout: view(), quote: QUOTE }, after)).toBe('pay');
    expect(checkoutScreen({ phase: 'unconfirmed' as never, checkout: view(), error: failed }, after)).toBe(
      'unconfirmed',
    );
  });

  it('never covers the outcome of an invoice that takes no payment any more', () => {
    expect(checkoutScreen({ phase: 'expired', checkout: view(), error: failed }, after)).toBe('expired');
    expect(checkoutScreen({ phase: 'paid', checkout: view(), error: failed }, after)).toBe('paid');
  });

  it('keeps the steps of the header and the countdown: the buyer can still pay', () => {
    expect(checkoutSteps('failed')?.at(-1)).toEqual({ key: 'confirm', state: 'current' });
    expect(deadlineState('open', 'failed')).toBe('paying');
  });
});

describe('checkoutSteps', () => {
  it('marks the steps before the current one done, and adds the details and automatic payments when they apply', () => {
    expect(checkoutSteps('method')).toEqual([
      { key: 'method', state: 'current' },
      { key: 'pay', state: 'upcoming' },
      { key: 'confirm', state: 'upcoming' },
    ]);
    expect(checkoutSteps('qr')?.map((step) => step.state)).toEqual(['done', 'current', 'upcoming']);
    expect(checkoutSteps('underpaid')?.map((step) => step.state)).toEqual(['done', 'current', 'upcoming']);
    expect(checkoutSteps('method', { withDetails: true })?.map((step) => `${step.key}:${step.state}`)).toEqual([
      'details:done',
      'method:current',
      'pay:upcoming',
      'confirm:upcoming',
    ]);
  });

  // A payment Quasar could not confirm stands at the confirm step, not at an outcome
  it('keeps the confirm step current while the payment could not be confirmed', () => {
    expect(checkoutSteps('unconfirmed')?.map((step) => `${step.key}:${step.state}`)).toEqual([
      'method:done',
      'pay:done',
      'confirm:current',
    ]);
  });

  it('has no steps on an outcome: the header names it instead', () => {
    for (const screen of ['loading', 'paid', 'needs_review', 'expired', 'replaced', 'error'] as const) {
      expect(checkoutSteps(screen)).toBeNull();
    }
  });
});

describe('groupMethodsByToken', () => {
  it('groups the methods by token, keeping the merchant order', () => {
    const groups = groupMethodsByToken([
      method('a', 'USDC', ETH),
      method('b', 'SOL', SOLANA),
      method('c', 'USDC', SOLANA),
    ]);
    expect(groups.map((group) => [group.symbol, group.methods.map((m) => m.id)])).toEqual([
      ['USDC', ['a', 'c']],
      ['SOL', ['b']],
    ]);
  });

  it("puts the connected wallet's network first, then what the merchant marks Popular", () => {
    const groups = groupMethodsByToken(
      [
        method('a', 'USDC', ETH),
        method('b', 'USDT', BASE, true),
        method('c', 'SOL', SOLANA),
        method('d', 'USDC', BASE),
      ],
      SOLANA,
    );
    expect(groups.map((group) => group.symbol)).toEqual(['SOL', 'USDT', 'USDC']);
    expect(groups[0]).toMatchObject({ inWallet: true, featured: false });
    expect(groups[1]).toMatchObject({ inWallet: false, featured: true });

    const usdc = groupMethodsByToken(
      [method('a', 'USDC', ETH), method('d', 'USDC', BASE, true), method('e', 'USDC', SOLANA)],
      SOLANA,
    )[0];
    expect(usdc.methods.map((m) => m.id)).toEqual(['e', 'd', 'a']);
  });
});

describe('timers', () => {
  it('announces the deadline at the minutes the app sets', () => {
    expect(deadlineAnnouncement(16 * 60_000, 15 * 60_000, [15, 2])).toBe(15);
    expect(deadlineAnnouncement(11 * 60_000, 10 * 60_000, [15, 2])).toBeNull();
  });

  it('announces the invoice deadline once at 10, 5 and 1 minutes', () => {
    expect(deadlineAnnouncement(null, 3_600_000)).toBeNull();
    expect(deadlineAnnouncement(601_000, 599_000)).toBe(10);
    expect(deadlineAnnouncement(599_000, 598_000)).toBeNull();
    expect(deadlineAnnouncement(301_000, 300_000)).toBe(5);
    expect(deadlineAnnouncement(61_000, 59_000)).toBe(1);
    // A tab that slept past two thresholds announces the nearest one
    expect(deadlineAnnouncement(700_000, 50_000)).toBe(1);
    expect(deadlineAnnouncement(10_000, -1_000)).toBeNull();
  });

  it('warns that the price ends in its last minute', () => {
    expect(isQuoteEnding(61_000)).toBe(false);
    expect(isQuoteEnding(60_000)).toBe(true);
    expect(isQuoteEnding(1)).toBe(true);
    expect(isQuoteEnding(0)).toBe(false);
  });
});

describe('deadlineState', () => {
  it('counts while the buyer can pay, and while the payment confirms, until it succeeded', () => {
    for (const screen of ['loading', 'error', 'buyer', 'method', 'pay', 'qr', 'blocked'] as const) {
      expect(deadlineState('open', screen), screen).toBe('paying');
    }
    expect(deadlineState('underpaid', 'underpaid')).toBe('paying');
    // The rest cannot be paid: the time still runs, and no minutes left to pay are announced
    expect(deadlineState('underpaid', 'underpaid', false)).toBe('closed');
    expect(deadlineState('underpaid', 'pay', true)).toBe('paying');
    expect(deadlineState('open', 'confirm')).toBe('confirming');
    expect(deadlineState('processing', 'confirm')).toBe('confirming');
  });

  it('keeps counting, without the minutes left to pay, while a payment could not be confirmed', () => {
    expect(deadlineState('open', 'unconfirmed')).toBe('confirming');
    expect(deadlineState('underpaid', 'unconfirmed')).toBe('confirming');
    expect(deadlineState('expired', 'unconfirmed')).toBeNull();
  });

  it('is over once paid, and on an outcome in which a deadline means nothing', () => {
    for (const screen of ['paid', 'needs_review', 'refunded', 'expired', 'cancelled', 'replaced'] as const) {
      expect(deadlineState('open', screen), screen).toBeNull();
    }
    for (const status of ['paid', 'needs_review', 'expired', 'cancelled', 'refunded', 'partially_refunded']) {
      expect(deadlineState(status, 'method'), status).toBeNull();
    }
  });
});

describe('screensPayingWallets', () => {
  it("follows the merchant's AML screening, and counts a checkout without the field as screening", () => {
    expect(screensPayingWallets({ ...view(), amlScreening: true } as CheckoutView)).toBe(true);
    expect(screensPayingWallets({ ...view(), amlScreening: false } as CheckoutView)).toBe(false);
    // A Quasar version before the field always said that it screens
    expect(screensPayingWallets(view())).toBe(true);
  });
});

// The notes about the deadline follow the payment's real state. The store of a current
// `@tuwaio/quasar-sdk` says whether a payment of this page is on its way (also a relay answered `sending`, which has no
// transaction key, and no longer once it failed or settled); an older store only has the transaction it was given
describe('isPaymentOnTheWay', () => {
  it("follows the store's paymentOnTheWay when it has one", () => {
    expect(isPaymentOnTheWay({ paymentOnTheWay: true, txKey: null, txHash: null })).toBe(true);
    // Failed or settled: the transaction key stays, the payment is no longer on its way
    expect(isPaymentOnTheWay({ paymentOnTheWay: false, txKey: '0xabc', txHash: '0xabc' })).toBe(false);
  });

  it('falls back to the transaction this page handed over with a store without the field', () => {
    expect(isPaymentOnTheWay({ txKey: '0xabc', txHash: null })).toBe(true);
    expect(isPaymentOnTheWay({ txKey: null, txHash: '0xdef' })).toBe(true);
    expect(isPaymentOnTheWay({ txKey: null, txHash: null })).toBe(false);
  });
});

// A reopened page with a payment on its way shows it, never the payment screen or "nothing was
// charged". A current store says so (`invoicePaymentOnTheWay`); an older one only has the checkout it read
describe('isInvoicePaymentOnTheWay', () => {
  it("follows the store's invoicePaymentOnTheWay when it has one", () => {
    expect(isInvoicePaymentOnTheWay({ invoicePaymentOnTheWay: true }, view())).toBe(true);
    expect(isInvoicePaymentOnTheWay({ invoicePaymentOnTheWay: false }, view({ pendingPayments: 1 } as never))).toBe(
      false,
    );
  });

  it('falls back to the pending payments of the checkout with a store without the field', () => {
    expect(isInvoicePaymentOnTheWay({}, view({ pendingPayments: 2 } as never))).toBe(true);
    expect(isInvoicePaymentOnTheWay({}, view({ pendingPayments: 0 } as never))).toBe(false);
    expect(isInvoicePaymentOnTheWay({}, view())).toBe(false);
    expect(isInvoicePaymentOnTheWay({}, null)).toBe(false);
  });
});

// "sent before the deadline" comes from Quasar (`paymentCountsUntil`: it learned of a payment before `dueAt` and
// waits for it), not from the page's clock; a Quasar without the field keeps the clock rule
describe('sentBeforeDeadline', () => {
  const DUE = Date.parse('2026-10-29T08:28:00Z');
  const BEFORE = Date.parse('2026-10-29T08:25:00Z');
  const AFTER = Date.parse('2026-10-29T08:30:00Z');
  const UNTIL = '2026-10-29T08:58:00Z';
  /** A checkout whose Quasar reports `paymentCountsUntil` (`undefined`: an older Quasar). */
  const reporting = (paymentCountsUntil?: string | null) =>
    view(paymentCountsUntil === undefined ? {} : ({ paymentCountsUntil } as never));

  it("takes Quasar's word, also for a payment whose hand-over this page does not know (a reload)", () => {
    expect(sentBeforeDeadline({ state: {}, checkout: reporting(UNTIL), handedOverAt: null, dueAt: DUE })).toBe(true);
    expect(
      sentBeforeDeadline({
        state: { paymentCountsUntil: UNTIL },
        checkout: reporting(null),
        handedOverAt: null,
        dueAt: DUE,
      }),
    ).toBe(true);
  });

  it('says no when Quasar waits for no payment, whatever the clock of the page says', () => {
    expect(
      sentBeforeDeadline({
        state: { paymentCountsUntil: null },
        checkout: reporting(UNTIL),
        handedOverAt: BEFORE,
        dueAt: DUE,
      }),
    ).toBe(false);
    expect(sentBeforeDeadline({ state: {}, checkout: reporting(null), handedOverAt: BEFORE, dueAt: DUE })).toBe(false);
  });

  // Quasar may wait for another payment learned of in time while this page's own payment, handed over after the
  // deadline, will need review
  it('says no for a payment this page handed over at or after the deadline', () => {
    expect(
      sentBeforeDeadline({
        state: { paymentCountsUntil: UNTIL },
        checkout: reporting(UNTIL),
        handedOverAt: AFTER,
        dueAt: DUE,
      }),
    ).toBe(false);
  });

  it('keeps the clock rule with a Quasar that does not report it', () => {
    expect(
      sentBeforeDeadline({
        state: { paymentCountsUntil: null },
        checkout: reporting(),
        handedOverAt: BEFORE,
        dueAt: DUE,
      }),
    ).toBe(true);
    expect(sentBeforeDeadline({ state: {}, checkout: reporting(), handedOverAt: AFTER, dueAt: DUE })).toBe(false);
    expect(sentBeforeDeadline({ state: {}, checkout: reporting(), handedOverAt: null, dueAt: DUE })).toBe(false);
  });

  // F7: Quasar says per payment whether it counts as sent in time (`onTimeTxKeys`, matched by the store as
  // `paymentSentInTime`); its word on this page's payment decides over the clock of the page
  it("takes Quasar's word on this page's payment over the clock of the page", () => {
    const own = (paymentSentInTime: boolean | null) => ({
      paymentOnTheWay: true,
      paymentSentInTime,
      paymentCountsUntil: UNTIL,
    });
    expect(sentBeforeDeadline({ state: own(true), checkout: reporting(UNTIL), handedOverAt: AFTER, dueAt: DUE })).toBe(
      true,
    );
    expect(
      sentBeforeDeadline({ state: own(false), checkout: reporting(UNTIL), handedOverAt: BEFORE, dueAt: DUE }),
    ).toBe(false);
    // Not reported yet: the rules above
    expect(sentBeforeDeadline({ state: own(null), checkout: reporting(UNTIL), handedOverAt: AFTER, dueAt: DUE })).toBe(
      false,
    );
    expect(sentBeforeDeadline({ state: own(null), checkout: reporting(UNTIL), handedOverAt: BEFORE, dueAt: DUE })).toBe(
      true,
    );
  });

  it('reads the flag only while a payment of this page is on its way, not for one the store found', () => {
    expect(
      sentBeforeDeadline({
        state: { paymentOnTheWay: false, paymentSentInTime: true, paymentCountsUntil: null },
        checkout: reporting(null),
        handedOverAt: null,
        dueAt: DUE,
      }),
    ).toBe(false);
  });
});

// Only a rejection Quasar calls final (it carries its reason) means that the payment can never arrive
describe('isFinalPaymentFailure', () => {
  it('is true for a failed payment with the reason Quasar gave', () => {
    expect(isFinalPaymentFailure({ code: 'payment_failed', message: '', reason: 'reverted' } as never)).toBe(true);
  });

  it('is false when Quasar did not say why (an older Quasar or store), and for any other error', () => {
    expect(isFinalPaymentFailure({ code: 'payment_failed', message: '' })).toBe(false);
    expect(isFinalPaymentFailure({ code: 'payment_unconfirmed', message: '', reason: 'not_found' } as never)).toBe(
      false,
    );
    expect(isFinalPaymentFailure(null)).toBe(false);
  });

  // Quasar settles a confirmed payment again daily; an older store calls it a mismatch
  it('is false for a confirmed payment Quasar has not recorded yet', () => {
    expect(isFinalPaymentFailure({ code: 'payment_mismatch', message: '', reason: 'settlement_failed' } as never)).toBe(
      false,
    );
  });

  // F9: a transaction that does not pay the invoice can never pay it either
  it('is true for a transaction that does not pay the invoice', () => {
    expect(
      isFinalPaymentFailure({ code: 'payment_mismatch', message: '', reason: 'no_matching_transfer' } as never),
    ).toBe(true);
  });
});

// F9: a transaction that succeeded on chain without paying the invoice may have moved money
describe('isMovedMoneyFailure', () => {
  it('is true for payment_mismatch, and for a moved-money reason an older store reports as payment_failed', () => {
    expect(isMovedMoneyFailure({ code: 'payment_mismatch', message: '' } as never)).toBe(true);
    for (const reason of [
      'no_matching_transfer',
      'reference_missing',
      'too_early',
      'tx_already_used',
      'payer_mismatch',
      'native_from_contract_unverifiable',
      'invoice_not_payable',
    ]) {
      expect(isMovedMoneyFailure({ code: 'payment_failed', message: '', reason } as never)).toBe(true);
    }
  });

  // A confirmed payment Quasar has not recorded yet pays the invoice once it is recorded
  it('is false for a confirmed payment Quasar has not recorded yet, whatever the store calls it', () => {
    for (const code of ['payment_mismatch', 'payment_failed', 'payment_unconfirmed']) {
      expect(isMovedMoneyFailure({ code, message: '', reason: 'settlement_failed' } as never)).toBe(false);
    }
  });

  it('is false for a transaction that did not go through, and for any other error', () => {
    expect(isMovedMoneyFailure({ code: 'payment_failed', message: '', reason: 'reverted' } as never)).toBe(false);
    expect(isMovedMoneyFailure({ code: 'payment_failed', message: '' })).toBe(false);
    expect(isMovedMoneyFailure({ code: 'payment_unconfirmed', message: '', reason: 'timeout' } as never)).toBe(false);
    expect(isMovedMoneyFailure(null)).toBe(false);
  });
});

// F3: Quasar reports payments that may still arrive with no time limit (`unresolvedPayments`)
describe('isInvoicePaymentUnresolved', () => {
  it("takes the store's field, else the checkout's unresolvedPayments", () => {
    expect(isInvoicePaymentUnresolved({ invoicePaymentUnresolved: true }, view())).toBe(true);
    expect(
      isInvoicePaymentUnresolved({ invoicePaymentUnresolved: false }, view({ unresolvedPayments: 1 } as never)),
    ).toBe(false);
    expect(isInvoicePaymentUnresolved({}, view({ unresolvedPayments: 2 } as never))).toBe(true);
    expect(isInvoicePaymentUnresolved({}, view({ unresolvedPayments: 0 } as never))).toBe(false);
    expect(isInvoicePaymentUnresolved({}, view())).toBe(false);
    expect(isInvoicePaymentUnresolved({}, null)).toBe(false);
  });
});

// The page promises the 24-hour re-check only when Quasar still reads the payment again;
// otherwise the buyer contacts the merchant with the transaction hash
describe('unconfirmedFollowUp', () => {
  const unconfirmed = (extra: Record<string, unknown>) =>
    ({ code: 'payment_unconfirmed', message: '', ...extra }) as never;

  it('promises the re-check only for a payment Quasar reads again', () => {
    expect(unconfirmedFollowUp(unconfirmed({ reason: 'timeout', rechecked: true }))).toBe('rechecked');
    // No rejection, and Quasar reports a payment that may still arrive
    expect(unconfirmedFollowUp(unconfirmed({ rechecked: true }))).toBe('rechecked');
  });

  it('sends the buyer to the merchant for a reason Quasar never reads again', () => {
    for (const reason of ['user_operation_lost', 'pimlico_key_required', 'transaction_failed', 'not_found']) {
      expect(unconfirmedFollowUp(unconfirmed({ reason }))).toBe('contact');
    }
    // A store or a Quasar that does not say
    expect(unconfirmedFollowUp(unconfirmed({}))).toBe('contact');
  });

  it('keeps the page open while the store hands the payment over, and names a hand-over that gave up', () => {
    expect(unconfirmedFollowUp(unconfirmed({ reason: 'submit_retrying' }))).toBe('retrying');
    // The payment goes on, and only Quasar is out of reach: no warning with "The payment did not leave my wallet" under it
    expect(
      checkoutScreen({
        phase: 'unconfirmed' as never,
        checkout: null,
        error: unconfirmed({ reason: 'submit_retrying' }) as never,
      }),
    ).toBe('confirm');
    expect(
      checkoutScreen({
        phase: 'unconfirmed' as never,
        checkout: null,
        error: unconfirmed({ reason: 'submit_failed' }) as never,
      }),
    ).toBe('unconfirmed');
    expect(unconfirmedFollowUp(unconfirmed({ reason: 'submit_failed' }))).toBe('notReceived');
  });

  // A payment with no result on chain within 24 hours is closed for good, but may have left the wallet
  it('sends the buyer to the merchant for a payment Quasar closed after 24 hours without a result', () => {
    expect(unconfirmedFollowUp({ code: 'payment_failed', message: '', reason: 'unresolved_after_24h' } as never)).toBe(
      'closed',
    );
  });

  // Another invoice's page handed the transaction over first; Quasar decides whose it is
  it('says that another invoice took the transaction while Quasar decides', () => {
    expect(unconfirmedFollowUp(unconfirmed({ reason: 'tx_already_used', status: 409 }))).toBe('takenElsewhere');
  });

  // Confirmed on chain, Quasar has not recorded it yet and settles it again daily
  it('says that a confirmed payment is not recorded yet, also when an older store calls it a mismatch', () => {
    expect(unconfirmedFollowUp(unconfirmed({ reason: 'settlement_failed' }))).toBe('settlementFailed');
    expect(unconfirmedFollowUp({ code: 'payment_mismatch', message: '', reason: 'settlement_failed' } as never)).toBe(
      'settlementFailed',
    );
  });

  // Coin reached the invoice's own address inside a contract's call, which Quasar cannot confirm: the money arrived, the
  // seller checks it, and the buyer must not pay again
  it('says the money arrived and the seller checks it, for coin that reached the invoice address unverified', () => {
    expect(unconfirmedFollowUp(unconfirmed({ reason: 'payment_unverified' }))).toBe('arrivedUnverified');
  });

  it('has nothing to say for other errors', () => {
    expect(unconfirmedFollowUp({ code: 'payment_failed', message: '', reason: 'reverted' } as never)).toBeNull();
    expect(
      unconfirmedFollowUp({ code: 'payment_mismatch', message: '', reason: 'payer_mismatch' } as never),
    ).toBeNull();
    expect(unconfirmedFollowUp(null)).toBeNull();
  });
});

describe('unconfirmedTxKey', () => {
  it("is the page's transaction, else the newest one Quasar rejected (a reopened page)", () => {
    expect(unconfirmedTxKey({ txKey: '0xown', txHash: null }, view({ rejectedPayments: [] } as never))).toBe('0xown');
    const rejected = view({
      rejectedPayments: [
        { txKey: '0xnew', reason: 'user_operation_lost', final: false },
        { txKey: '0xold', reason: 'reverted', final: true },
      ],
    } as never);
    expect(unconfirmedTxKey({ txKey: null, txHash: null }, rejected)).toBe('0xnew');
    expect(unconfirmedTxKey({ txKey: null, txHash: null }, view())).toBeNull();
    expect(unconfirmedTxKey({ txKey: null, txHash: null }, null)).toBeNull();
  });
});

// The paying wallet confirms the invoice right after the wallet and the method, before the price
describe('the step that confirms the paying wallet', () => {
  const view = { invoice: { status: 'open', replacedBy: null } } as unknown as CheckoutView;
  const state = (phase: string, payerProof: string, quote: CheckoutQuote | null = null) =>
    ({ phase, checkout: view, quote, payerProof }) as Parameters<typeof checkoutScreen>[0];

  it('shows while the wallet must confirm the invoice after the buyer continued, and while it confirms', () => {
    expect(checkoutScreen(state('selectMethod', 'required'), { confirmWallet: true })).toBe('confirmWallet');
    expect(checkoutScreen(state('selectMethod', 'confirming'), { confirmWallet: true })).toBe('confirmWallet');
    // Confirmed: the price is being locked, on the same step
    expect(checkoutScreen(state('quoting', 'confirmed'), { confirmWallet: true })).toBe('confirmWallet');
  });

  it('gives way to the method step before the buyer continued, and after a refused price', () => {
    expect(checkoutScreen(state('selectMethod', 'required'))).toBe('method');
    const refused = { ...state('selectMethod', 'confirmed'), error: { code: 'price_unavailable', message: '' } };
    expect(checkoutScreen(refused as never, { confirmWallet: true })).toBe('method');
    expect(checkoutScreen(state('selectMethod', 'not_needed'), { confirmWallet: true })).toBe('method');
  });

  it('stays mounted between the signature and the price, so the method step never flashes', () => {
    expect(checkoutScreen(state('selectMethod', 'confirmed'), { confirmWallet: true })).toBe('confirmWallet');
    expect(checkoutScreen(state('selectMethod', 'confirmed'))).toBe('method');
  });

  it('shows on an underpaid invoice for a wallet that has not confirmed it, and its outcome otherwise', () => {
    expect(checkoutScreen(state('underpaid', 'required'), { confirmWallet: true })).toBe('confirmWallet');
    expect(checkoutScreen(state('underpaid', 'confirming'), { confirmWallet: true })).toBe('confirmWallet');
    expect(checkoutScreen(state('underpaid', 'required'))).toBe('underpaid');
    expect(checkoutScreen(state('underpaid', 'not_needed'), { confirmWallet: true })).toBe('underpaid');
  });

  it('Pay the rest with a new wallet: the wallet confirms the invoice first, then the price is locked', async () => {
    let confirmWallet = false;
    const requestQuote = vi.fn(async () => null);
    const store = { getState: () => ({ payerProof: 'required', error: null, requestQuote }) } as never;
    await lockPrice(store, (show) => (confirmWallet = show));
    expect(requestQuote).not.toHaveBeenCalled();
    expect(checkoutScreen(state('underpaid', 'required'), { confirmWallet })).toBe('confirmWallet');
    // Signed: the price follows on the same step, then the pay step
    expect(checkoutScreen(state('underpaid', 'confirmed'), { confirmWallet })).toBe('confirmWallet');
    expect(checkoutScreen(state('quoting', 'confirmed'), { confirmWallet })).toBe('confirmWallet');
    expect(checkoutScreen(state('awaitingPayment', 'confirmed', QUOTE), { confirmWallet })).toBe('pay');
  });

  it('gives way to the pay step once the price is locked, and to the outcomes', () => {
    expect(checkoutScreen(state('awaitingPayment', 'confirmed', QUOTE), { confirmWallet: true })).toBe('pay');
    expect(checkoutScreen(state('blocked', 'confirmed'), { confirmWallet: true })).toBe('blocked');
  });

  it('belongs to the method step, and the deadline counts down on it', () => {
    expect(checkoutSteps('confirmWallet')?.find((step) => step.state === 'current')?.key).toBe('method');
    expect(deadlineState('open', 'confirmWallet')).toBe('paying');
  });
});

describe('payments Quasar ties to no invoice, and the 30 days of settlement retries', () => {
  it('counts a transfer from a wallet that did not confirm the invoice as one that moved money', () => {
    for (const reason of ['payer_mismatch', 'payer_unconfirmed']) {
      expect(isMovedMoneyFailure({ code: 'payment_failed', message: '', reason } as never)).toBe(true);
      expect(isFinalPaymentFailure({ code: 'payment_mismatch', message: '', reason } as never)).toBe(true);
    }
  });

  it('promises the daily settlement retries only while Quasar still makes them', () => {
    const settlement = (rechecked?: true) =>
      ({
        code: 'payment_unconfirmed',
        message: '',
        reason: 'settlement_failed',
        ...(rechecked ? { rechecked } : {}),
      }) as never;
    expect(unconfirmedFollowUp(settlement(true))).toBe('settlementRetrying');
    expect(unconfirmedFollowUp(settlement())).toBe('settlementFailed');
  });
});

// Another wallet becoming active over a locked price
// The step asks one wallet to sign: it must be the one connected, whatever happened on the way here
describe('walletOnConfirmStep', () => {
  const on = { open: true, storePayer: '0xb', paysRest: true } as const;

  it('does nothing while the step is closed, or for the wallet it already asks', () => {
    expect(walletOnConfirmStep({ ...on, open: false, payer: '0xa' })).toBe('keep');
    expect(walletOnConfirmStep({ ...on, payer: '0xb' })).toBe('keep');
  });

  it('follows another wallet: it signs, or goes on to the price if it already did', () => {
    expect(walletOnConfirmStep({ ...on, payer: '0xa' })).toBe('follow');
  });

  it('closes the step without a wallet for this method, and for one that may not pay the rest', () => {
    expect(walletOnConfirmStep({ ...on, payer: null })).toBe('leave');
    expect(walletOnConfirmStep({ ...on, payer: '0xa', paysRest: false })).toBe('leave');
  });
});

describe('lockedPriceOnWallet', () => {
  const locked = { phase: 'awaitingPayment', quotePayer: '0xa' } as const;

  it('locks the price again for another wallet, and goes back to the methods without one', () => {
    expect(lockedPriceOnWallet({ ...locked, payer: '0xb' })).toBe('lock');
    expect(lockedPriceOnWallet({ ...locked, payer: null })).toBe('release');
  });

  it('keeps it for the same wallet', () => {
    expect(lockedPriceOnWallet({ ...locked, payer: '0xa' })).toBe('keep');
  });

  it('keeps it when no price is locked for a payer, or once the payment went on', () => {
    expect(lockedPriceOnWallet({ ...locked, quotePayer: null, payer: '0xb' })).toBe('keep');
    expect(lockedPriceOnWallet({ ...locked, quotePayer: undefined, payer: '0xb' })).toBe('keep');
    for (const phase of ['idle', 'quoting', 'sending', 'confirming', 'done']) {
      expect(lockedPriceOnWallet({ ...locked, phase, payer: '0xb' })).toBe('keep');
    }
  });
});

// The checkout opened in the language of its invoice whatever the page around it spoke: a Ukrainian shop got an English
// checkout for an invoice its server had issued without a language
describe('the language a checkout shows', () => {
  it('is the language of the invoice when the page around it says none, and English before the invoice is read', () => {
    expect(shownLocale({ picked: null, page: null, invoice: 'de' })).toBe('de');
    expect(shownLocale({ picked: null, page: null, invoice: null })).toBe('en');
    expect(shownLocale({ picked: null, page: null, invoice: undefined })).toBe('en');
  });

  it('is the language of the page around it, also before the invoice is read', () => {
    expect(shownLocale({ picked: null, page: 'uk', invoice: 'en' })).toBe('uk');
    expect(shownLocale({ picked: null, page: 'uk', invoice: null })).toBe('uk');
  });

  it('is the language the buyer picked in the menu, over the page and the invoice', () => {
    expect(shownLocale({ picked: { locale: 'de', page: 'uk' }, page: 'uk', invoice: 'en' })).toBe('de');
    expect(shownLocale({ picked: { locale: 'de', page: null }, page: null, invoice: 'en' })).toBe('de');
  });

  it('follows the page again once the page changes its language after a pick', () => {
    expect(shownLocale({ picked: { locale: 'de', page: 'uk' }, page: 'zh-CN', invoice: 'de' })).toBe('zh-CN');
    // A page that stops saying its language leaves the invoice, which holds the pick
    expect(shownLocale({ picked: { locale: 'de', page: 'uk' }, page: null, invoice: 'de' })).toBe('de');
  });
});

// "+15 min" of an invoice due in 48 seconds: its price ends with the invoice
describe('how long a price can be held', () => {
  const now = Date.parse('2026-11-25T07:39:30Z');
  const at = (seconds: number) => new Date(now + seconds * 1000).toISOString();

  it('is the time the seller gives it, or what is left of the invoice', () => {
    expect(priceLockMinutes({ ttlSeconds: 900, dueAt: null, now })).toBe(15);
    expect(priceLockMinutes({ ttlSeconds: 900, dueAt: at(3600), now })).toBe(15);
    expect(priceLockMinutes({ ttlSeconds: 900, dueAt: at(130), now })).toBe(2);
    expect(priceLockMinutes({ ttlSeconds: 900, dueAt: at(48), now })).toBe(1);
    // Never "0 minutes"
    expect(priceLockMinutes({ ttlSeconds: 900, dueAt: at(20), now })).toBe(1);
    // Past due while a payment sent in time is on its way: what the engine gives it is not known here
    expect(priceLockMinutes({ ttlSeconds: 900, dueAt: at(-5), now })).toBe(15);
  });

  it('is no longer than the invoice once both end together, a second of rounding apart', () => {
    expect(priceEndsWithInvoice(at(120), at(120))).toBe(true);
    expect(priceEndsWithInvoice(at(120), new Date(now + 120_900).toISOString())).toBe(true);
    expect(priceEndsWithInvoice(at(120), at(122))).toBe(false);
    expect(priceEndsWithInvoice(at(120), null)).toBe(false);
    // A price without an end (a refund, a QR of an address) has nothing to keep either
    expect(priceEndsWithInvoice(null, at(120))).toBe(false);
  });
});
