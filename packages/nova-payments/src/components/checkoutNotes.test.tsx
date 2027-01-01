import type { CheckoutInvoice, CheckoutView } from '@tuwaio/quasar-sdk/checkout';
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
vi.mock('../hooks/useAsyncValue', () => ({ useAsyncValue: () => null, useRereadValue: () => null }));
vi.mock('../hooks/usePayment', () => ({
  usePayment: () => ({ status: 'idle', problem: null, pay: vi.fn(), switchNetwork: vi.fn(), dismiss: vi.fn() }),
}));
vi.mock('../hooks/useSolanaClusterSync', () => ({ useSolanaClusterSync: vi.fn() }));

const { render, unmount } = await import('../testing/hookHarness');
const fixture = await import('../testing/checkoutFixture');
const { PayScreen } = await import('./PayScreen');
const { OutcomeScreen } = await import('./OutcomeScreen');
const { StatusHead } = await import('./StatusHead');
const { NameTransaction } = await import('./NameTransaction');
const { DetailRow, PrimaryButton, SecondaryButton } = await import('./ScreenParts');

const BASE = 'eip155:8453';
const PAYER = '0x1111111111111111111111111111111111111111';
const MERCHANT_WALLET = '0x2222222222222222222222222222222222222222';

/** Whether the tree shows the transaction `hash`. */
const showsHash = (node: unknown, hash: string) =>
  fixture.elements(node).some((element) => element.props.hash === hash);

/** The texts that send the buyer to the merchant with the transaction hash. */
const CONTACT =
  'Quasar does not check this payment again. If it left your wallet, contact Cosmos with the transaction hash.';
const NOT_RECEIVED =
  'Quasar has no record of this payment. If it left your wallet, contact Cosmos with the transaction hash.';
const CLOSED =
  'Quasar did not find this payment on the network within 24 hours and no longer checks it. If it left your wallet, contact Cosmos with the transaction hash.';

/** A transaction another invoice handed over first, while Quasar decides. */
const TAKEN_ELSEWHERE =
  'This transaction was handed over for another invoice first. Quasar credits it to the invoice the wallet that sent it confirmed, and this page shows the result while it follows the payment. Do not pay again; if your payment does not show here, contact Cosmos with the transaction hash.';
/** A transaction Quasar credited to another invoice. */
const PAYS_ANOTHER =
  'This transaction pays another invoice. If it was your payment for this one, contact Cosmos with the transaction hash.';
/** A confirmed payment Quasar has not recorded, without promising retries. */
const SETTLEMENT_FAILED =
  'The network confirmed your payment, but Quasar has not recorded it. Do not pay again; contact Cosmos with the transaction hash.';
/** The errors of a payment that left the wallet and may still pay the invoice, with what the checkout says. */
const LEFT_THE_WALLET = [
  [{ code: 'payment_unconfirmed', message: '', reason: 'tx_already_used', status: 409 }, TAKEN_ELSEWHERE],
  [{ code: 'payment_unconfirmed', message: '', reason: 'settlement_failed' }, SETTLEMENT_FAILED],
  // An older store reports a settlement failure as a mismatch
  [{ code: 'payment_mismatch', message: '', reason: 'settlement_failed' }, SETTLEMENT_FAILED],
] as const;

/** The text of the rendered tree. */
const textOf = (node: unknown): string =>
  fixture
    .elements(node)
    .flatMap((element) => [element.props.children].flat())
    .filter((child): child is string => typeof child === 'string')
    .join(' ');

/** 80 USDC of 89.54 locked for the connected wallet on Base. */
const quote = {
  object: 'checkout_quote',
  methodId: 'usdc-base',
  payer: `${BASE}:${PAYER}`,
  cryptoAmountExpected: '89540000',
  amountDue: '89540000',
  amountToSend: '89540000',
  transferFee: null,
  decimals: 6,
  symbol: 'USDC',
  markupBps: 0,
  discountBps: 0,
  gasless: null,
  expiresAt: new Date(Date.now() + 600_000).toISOString(),
  instructions: {
    family: 'eip155',
    chainId: 8453,
    to: MERCHANT_WALLET,
    token: '0x3',
    amount: '89540000',
    decimals: 6,
    symbol: 'USDC',
  },
};

/** The checkout context on a screen, the invoice and view changed by `invoice` and `view`. */
function show(
  screen: CheckoutContextValue['screen'],
  invoice: Partial<CheckoutView['invoice']> = {},
  view: Record<string, unknown> = {},
  stateQuote: typeof quote | null = quote,
) {
  const checkout = {
    ...fixture.checkout,
    ...view,
    invoice: { ...fixture.checkout.invoice, dueAt: '2026-10-27T12:00:00.000Z', ...invoice },
  } as CheckoutView;
  ctx = fixture.checkoutContextValue(
    {},
    {
      checkout,
      screen,
      now: Date.now(),
      state: {
        phase: 'awaitingPayment',
        checkout,
        methodId: 'usdc-base',
        quote: stateQuote,
        error: null,
        paymasterUrl: null,
      } as never,
      wallet: { family: 'eip155', address: PAYER, chainId: BASE, name: 'MetaMask', walletId: 'metamask' } as never,
    },
  );
}

afterEach(() => unmount());

// A name of two words is no matter: these two hold the name of the seller, and a percent after words that are long in Italian
describe('the amounts of a token that keeps a fee on transfers', () => {
  it('have two names that may be longer than the card, and wrap', () => {
    const fee = { bps: 20, maxFee: null, source: 'contract' };
    show('pay', {}, {}, { ...quote, amountToSend: '89720000', transferFee: fee as never });
    const rows = fixture.ofType(render(PayScreen, {}), DetailRow).map(({ props }) => [props.name, props.longName]);
    expect(rows).toEqual([
      ['Invoice total', undefined],
      ['Token transfer fee 0.2%', true],
      ['Cosmos receives', true],
      ['Rate', undefined],
      ['Network fee', undefined],
      ['To', undefined],
    ]);
  });
});

describe('the note under the pay button', () => {
  it("says that paying wallets are checked when the merchant screens them, in the merchant's name", () => {
    show('pay', {}, { amlScreening: true });
    const text = textOf(render(PayScreen, {}));
    expect(text).toContain(
      "Payments go straight to Cosmos and can't be reversed; refunds come from the seller. Cosmos checks paying wallets against sanctions lists and, where available, other risk signals.",
    );
  });

  it('says nothing about screening when the merchant turned it off', () => {
    show('pay', {}, { amlScreening: false });
    const text = textOf(render(PayScreen, {}));
    expect(text).toContain("Payments go straight to Cosmos and can't be reversed; refunds come from the seller.");
    expect(text).not.toMatch(/screen|checks paying wallets|sanctions/);
  });

  it('keeps the screening sentence for a Quasar version without the field', () => {
    show('pay');
    expect(textOf(render(PayScreen, {}))).toContain(
      'Cosmos checks paying wallets against sanctions lists and, where available, other risk signals.',
    );
  });

  it('joins the sentences without a space after a full-width stop', () => {
    show('pay', {}, { amlScreening: true });
    ctx = {
      ...ctx,
      labels: {
        ...ctx.labels,
        pay: { ...ctx.labels.pay, disclaimer: '款项直接付给 {merchant}。', disclaimerScreening: '{merchant} 会核查。' },
      },
    };
    expect(textOf(render(PayScreen, {}))).toContain('款项直接付给 Cosmos。Cosmos 会核查。');
  });
});

describe('a payment the seller reviews', () => {
  it('says that it arrived after the price lock ran out', () => {
    show('needs_review', {
      status: 'needs_review',
      amountPaid: '89540000',
      review: { reason: 'quote_expired' } as never,
    });
    expect(textOf(OutcomeScreen({ kind: 'needs_review' }))).toContain(
      'The payment arrived after the price lock ran out. It is recorded and waits for Cosmos to decide what happens to it.',
    );
  });

  // Coin a contract moved to the invoice's own address waits for the seller: the page said "after the invoice closed"
  // of an invoice that was open
  it('says that the money reached the invoice address, cannot be confirmed automatically and waits for the seller', () => {
    show('needs_review', {
      status: 'needs_review',
      amountPaid: '89540000',
      review: { reason: 'unverified_arrival' } as never,
    });
    const text = textOf(OutcomeScreen({ kind: 'needs_review' }));
    expect(text).toContain(
      'The money reached the address of this invoice, but it cannot be confirmed automatically. It is recorded and waits for Cosmos to check it.',
    );
    expect(text).not.toContain('after the invoice closed');
  });
});

describe('an expired invoice', () => {
  it('says that nothing was charged when nothing arrived', () => {
    show('expired', { status: 'expired', amountPaid: null });
    const text = textOf(OutcomeScreen({ kind: 'expired' }));
    expect(text).toContain('Ask Cosmos for a new one; nothing was charged.');
  });

  it('says what arrived before it expired, and to ask the seller to get it back, instead of "nothing was charged"', () => {
    show('expired', { status: 'expired', amountPaid: '80000000' });
    const text = textOf(OutcomeScreen({ kind: 'expired' }));
    expect(text).toContain('Part of the payment arrived: 80.00 USDC.');
    expect(text).toContain('To get it back, contact Cosmos with the transaction hash from your wallet.');
    expect(text).not.toContain('nothing was charged');
  });

  it("formats what arrived with the invoice's locked quote when the buyer's quote is gone", () => {
    show('expired', { status: 'expired', amountPaid: '80000000' }, { quote }, null);
    expect(textOf(OutcomeScreen({ kind: 'expired' }))).toContain('Part of the payment arrived: 80.00 USDC.');
  });

  it('keeps the deadline and says that part of the payment arrived when no quote tells its token', () => {
    show('expired', { status: 'expired', amountPaid: '80000000' }, { quote: null }, null);
    const text = textOf(OutcomeScreen({ kind: 'expired' }));
    expect(text).toMatch(/It was payable until .+\. Part of the payment arrived\./);
    expect(text).not.toContain('80000000');
    expect(text).toContain('To get it back, contact Cosmos with the transaction hash from your wallet.');
    expect(text).not.toContain('nothing was charged');
  });
});

// A payment sent before the deadline counts, but the invoice can still close while it confirms (the
// grace ran out, or Quasar never heard of it in time): the buyer whose payment is on its way never reads "nothing was
// charged"
describe('an invoice that expired while the payment of this page was confirming', () => {
  /** The expired outcome after this page sent `txKey`. */
  const expiredAfterSending = (amountPaid: string | null) => {
    show('expired', { status: 'expired', amountPaid });
    ctx = { ...ctx, state: { ...ctx.state, phase: 'expired', txKey: '0xabc' } as never };
  };

  it('says that the payment, if it arrives, is recorded for the seller, who decides what happens to it', () => {
    expiredAfterSending(null);
    const text = textOf(OutcomeScreen({ kind: 'expired' }));
    // F2: Quasar records a payment that lands late, and the merchant sees it
    expect(text).toContain(
      'The invoice closed before your payment was confirmed. If it arrives, it is recorded and shown to Cosmos, who decides what happens to it. For questions, contact Cosmos with the transaction hash from your wallet.',
    );
    expect(text).not.toContain('nothing was charged');
    expect(text).not.toContain('Ask Cosmos for a new one');
  });

  it('still says what arrived before', () => {
    expiredAfterSending('80000000');
    const text = textOf(OutcomeScreen({ kind: 'expired' }));
    expect(text).toContain('Part of the payment arrived: 80.00 USDC.');
    expect(text).toContain('The invoice closed before your payment was confirmed.');
    expect(text).not.toContain('nothing was charged');
  });

  it('follows the store: a relay answered `sending` has no transaction key but is on its way', () => {
    show('expired', { status: 'expired', amountPaid: null });
    ctx = { ...ctx, state: { ...ctx.state, phase: 'expired', txKey: null, paymentOnTheWay: true } as never };
    const text = textOf(OutcomeScreen({ kind: 'expired' }));
    expect(text).toContain('The invoice closed before your payment was confirmed.');
    expect(text).not.toContain('nothing was charged');
  });

  it('says that nothing was charged once Quasar says that the payment failed for good', () => {
    show('expired', { status: 'expired', amountPaid: null });
    const failed = { code: 'payment_failed', message: '', reason: 'reverted' };
    ctx = {
      ...ctx,
      state: { ...ctx.state, phase: 'expired', txKey: '0xabc', paymentOnTheWay: false, error: failed } as never,
    };
    const text = textOf(OutcomeScreen({ kind: 'expired' }));
    expect(text).toContain('Ask Cosmos for a new one; nothing was charged.');
    expect(text).not.toContain('The invoice closed before your payment was confirmed.');
  });

  // The store stops following an expired invoice 35 minutes past the deadline; Quasar may still settle the payment
  it('never says that nothing was charged after the store stopped following the payment', () => {
    show('expired', { status: 'expired', amountPaid: null });
    ctx = {
      ...ctx,
      paymentSent: true,
      state: { ...ctx.state, phase: 'expired', txKey: '0xabc', paymentOnTheWay: false } as never,
    };
    const text = textOf(OutcomeScreen({ kind: 'expired' }));
    expect(text).toContain('The invoice closed before your payment was confirmed.');
    expect(text).not.toContain('nothing was charged');
  });

  it('says to check the wallet when Quasar could not confirm the payment, and reads it again', () => {
    show('expired', { status: 'expired', amountPaid: null });
    const unconfirmed = { code: 'payment_unconfirmed', message: '', reason: 'timeout', rechecked: true };
    ctx = {
      ...ctx,
      paymentSent: true,
      state: { ...ctx.state, phase: 'expired', paymentOnTheWay: false, error: unconfirmed } as never,
    };
    const text = textOf(OutcomeScreen({ kind: 'expired' }));
    expect(text).toContain(
      'Your payment could not be confirmed yet. Check your wallet: if the payment left it, Quasar checks it again for 24 hours. If it arrives, it is recorded and shown to Cosmos, who decides what happens to it. For questions, contact Cosmos with the transaction hash from your wallet.',
    );
    expect(text).not.toContain('nothing was charged');
  });

  // Quasar never reads again a payment rejected for another reason (a relay operation lost, transaction_failed)
  // Past the due date is the normal case with the default expiry: the text asked for a hash "below", and nothing was below
  for (const kind of ['expired', 'cancelled'] as const) {
    it(`asks for the transaction that spent the nonce on an invoice ${kind}, with a field for it`, () => {
      show(kind, { status: kind, amountPaid: null });
      const spent = { code: 'payment_unconfirmed', message: '', reason: 'nonce_spent_unexplained' };
      ctx = {
        ...ctx,
        paymentSent: true,
        state: { ...ctx.state, phase: kind, txKey: '0xabc', paymentOnTheWay: false, error: spent } as never,
      };
      const tree = OutcomeScreen({ kind });
      expect(textOf(tree)).toContain('Your wallet used the number of this transaction for another one');
      expect(fixture.ofType(tree, NameTransaction)).toHaveLength(1);
    });
  }

  const unconfirmedOf = (reason: string) => {
    show('unconfirmed' as never, { status: 'open', amountPaid: null });
    ctx = {
      ...ctx,
      paymentSent: true,
      state: {
        ...ctx.state,
        phase: 'unconfirmed',
        invoiceStatus: 'open',
        txKey: '0xabc',
        paymentOnTheWay: false,
        error: { code: 'payment_unconfirmed', message: '', reason },
      } as never,
    };
    return OutcomeScreen({ kind: 'unconfirmed' } as never);
  };

  it('shows the transaction whose nonce is unexplained, not the hash named since', () => {
    const tree = unconfirmedOf('nonce_spent_unexplained');
    ctx = {
      ...ctx,
      state: {
        ...ctx.state,
        txKey: '0xnamed',
        error: { code: 'payment_unconfirmed', message: '', reason: 'nonce_spent_unexplained', txKey: '0xspent' },
      } as never,
    };
    expect(showsHash(OutcomeScreen({ kind: 'unconfirmed' } as never), '0xspent')).toBe(true);
    expect(tree).toBeTruthy();
  });

  // Past its first day the closing still reads it for a month, and the page said it never would again
  it('says that Quasar reads a payment it lost sight of past its first day', () => {
    show('unconfirmed' as never, { status: 'open', amountPaid: null });
    ctx = {
      ...ctx,
      paymentSent: true,
      state: {
        ...ctx.state,
        phase: 'unconfirmed',
        invoiceStatus: 'open',
        txKey: '0xabc',
        paymentOnTheWay: false,
        error: { code: 'payment_unconfirmed', message: '', reason: 'timeout', stillRead: true },
      } as never,
    };
    const text = textOf(OutcomeScreen({ kind: 'unconfirmed' } as never));
    expect(text).toContain('Quasar reads this payment for a week');
    expect(text).not.toContain('does not check this payment again');
  });

  // What the fix of a page that invited a second payment rests on: nothing noticed when these were taken out
  it('offers no payment, and a way to name the transaction, when the nonce is unexplained', () => {
    const tree = unconfirmedOf('nonce_spent_unexplained');
    expect(fixture.ofType(tree, NameTransaction)).toHaveLength(1);
    expect(textOf(tree)).not.toContain('did not leave my wallet');
  });

  // "Quasar does not check this payment again" stood next to "The payment did not leave my wallet", while the engine reads it
  // hourly for a week and the merchant's page said so: a buyer who believed it paid twice
  it('says that Quasar reads a payment seen and not mined for a day, with its transaction', () => {
    const tree = unconfirmedOf('unmined_after_24h');
    const text = textOf(tree);
    expect(text).toContain('Quasar reads this payment for a week');
    expect(text).not.toContain('does not check this payment again');
    expect(showsHash(tree, '0xabc')).toBe(true);
  });

  it('promises no re-check for a payment Quasar does not read again: contact the merchant with the hash', () => {
    show('expired', { status: 'expired', amountPaid: null });
    const unconfirmed = { code: 'payment_unconfirmed', message: '', reason: 'user_operation_lost' };
    ctx = {
      ...ctx,
      paymentSent: true,
      state: { ...ctx.state, phase: 'expired', txKey: '0xabc', paymentOnTheWay: false, error: unconfirmed } as never,
    };
    const tree = OutcomeScreen({ kind: 'expired' });
    const text = textOf(tree);
    expect(text).toContain(CONTACT);
    expect(text).not.toContain('24 hours');
    expect(text).not.toContain('it is recorded');
    expect(text).not.toContain('nothing was charged');
    expect(showsHash(tree, '0xabc')).toBe(true);
  });

  // N7a: the store gave up handing the transaction over, so Quasar never recorded it
  it('says that Quasar has no record of a payment the store gave up sending it', () => {
    show('expired', { status: 'expired', amountPaid: null });
    const unconfirmed = { code: 'payment_unconfirmed', message: '', reason: 'submit_failed' };
    ctx = {
      ...ctx,
      paymentSent: true,
      state: { ...ctx.state, phase: 'expired', txKey: '0xabc', paymentOnTheWay: false, error: unconfirmed } as never,
    };
    const text = textOf(OutcomeScreen({ kind: 'expired' }));
    expect(text).toContain(NOT_RECEIVED);
    expect(text).not.toContain('24 hours');
    expect(text).not.toContain('nothing was charged');
  });

  it('asks to keep the page open while the store sends the transaction again', () => {
    show('expired', { status: 'expired', amountPaid: null });
    const unconfirmed = { code: 'payment_unconfirmed', message: '', reason: 'submit_retrying' };
    ctx = {
      ...ctx,
      paymentSent: true,
      state: { ...ctx.state, phase: 'expired', txKey: '0xabc', paymentOnTheWay: false, error: unconfirmed } as never,
    };
    const text = textOf(OutcomeScreen({ kind: 'expired' }));
    expect(text).toContain('This page keeps sending the transaction of your payment to Quasar.');
    expect(text).not.toContain('24 hours');
    expect(text).not.toContain('nothing was charged');
  });

  // Quasar closes a payment with no result on chain within 24 hours (a final reason), which may have left the wallet
  it('never says that nothing was charged after Quasar closed a payment without a result', () => {
    show('expired', { status: 'expired', amountPaid: null });
    const closed = { code: 'payment_failed', message: '', reason: 'unresolved_after_24h' };
    ctx = {
      ...ctx,
      paymentSent: false,
      state: { ...ctx.state, phase: 'expired', txKey: '0xabc', paymentOnTheWay: false, error: closed } as never,
    };
    const tree = OutcomeScreen({ kind: 'expired' });
    const text = textOf(tree);
    expect(text).toContain(CLOSED);
    expect(text).not.toContain('nothing was charged');
    expect(showsHash(tree, '0xabc')).toBe(true);
  });

  // A page reopened on an invoice that expired while a payment of it is on its way
  it('never says that nothing was charged while Quasar reports a payment of the invoice on its way', () => {
    show('expired', { status: 'expired', amountPaid: null });
    ctx = { ...ctx, state: { ...ctx.state, phase: 'expired', invoicePaymentOnTheWay: true } as never };
    expect(textOf(OutcomeScreen({ kind: 'expired' }))).toContain(
      'The invoice closed before your payment was confirmed.',
    );
    // An older store: the pending payments of the checkout it read
    show('expired', { status: 'expired', amountPaid: null, pendingPayments: 1 } as never);
    ctx = { ...ctx, state: { ...ctx.state, phase: 'expired' } as never };
    const text = textOf(OutcomeScreen({ kind: 'expired' }));
    expect(text).toContain('The invoice closed before your payment was confirmed.');
    expect(text).not.toContain('nothing was charged');
  });

  // F3: a payment Quasar reports as unresolved (stuck past the tracking ceiling, or read again for 24 hours) with none
  // on its way, also on a reopened page that never handed it over
  it('never says that nothing was charged while Quasar reports an unresolved payment', () => {
    show('expired', { status: 'expired', amountPaid: null });
    ctx = { ...ctx, state: { ...ctx.state, phase: 'expired', invoicePaymentUnresolved: true } as never };
    let text = textOf(OutcomeScreen({ kind: 'expired' }));
    expect(text).toContain('Your payment could not be confirmed yet. Check your wallet');
    expect(text).not.toContain('nothing was charged');
    // An older store: the unresolved payments of the checkout it read
    show('expired', { status: 'expired', amountPaid: null, unresolvedPayments: 1 } as never);
    ctx = { ...ctx, state: { ...ctx.state, phase: 'expired' } as never };
    text = textOf(OutcomeScreen({ kind: 'expired' }));
    expect(text).toContain('Your payment could not be confirmed yet. Check your wallet');
    expect(text).not.toContain('nothing was charged');
  });

  // F9: the transaction succeeded on chain without paying the invoice, and may have moved money
  it('says that the transaction does not pay the invoice, never that nothing was charged', () => {
    for (const error of [
      { code: 'payment_mismatch', message: '', reason: 'no_matching_transfer' },
      // An older store reports it as payment_failed with the reason
      { code: 'payment_failed', message: '', reason: 'reference_missing' },
    ]) {
      show('expired', { status: 'expired', amountPaid: null });
      ctx = {
        ...ctx,
        paymentSent: false,
        state: { ...ctx.state, phase: 'expired', paymentOnTheWay: false, error } as never,
      };
      const text = textOf(OutcomeScreen({ kind: 'expired' }));
      expect(text).toContain('This transaction does not pay the invoice. If money left your wallet, contact Cosmos.');
      expect(text).not.toContain('nothing was charged');
      expect(text).not.toContain('did not go through');
    }
  });
});

// F3: a cancelled invoice never says that nothing was charged while a payment may still arrive
describe('a cancelled invoice', () => {
  it('says that nothing was charged when no payment was made', () => {
    show('cancelled', { status: 'cancelled', amountPaid: null });
    expect(textOf(OutcomeScreen({ kind: 'cancelled' }))).toContain('Cosmos cancelled it; nothing was charged.');
  });

  it('says what happens to a payment that may still arrive', () => {
    for (const extra of [
      { paymentSent: true },
      { state: { invoicePaymentUnresolved: true } },
      { state: { paymentOnTheWay: true } },
      { state: { error: { code: 'payment_unconfirmed', message: '', reason: 'timeout', rechecked: true } } },
    ]) {
      show('cancelled', { status: 'cancelled', amountPaid: null });
      ctx = {
        ...ctx,
        paymentSent: extra.paymentSent ?? false,
        state: { ...ctx.state, phase: 'cancelled', ...extra.state } as never,
      };
      const text = textOf(OutcomeScreen({ kind: 'cancelled' }));
      expect(text).toContain(
        'Cosmos cancelled it. If your payment arrives, it is recorded and shown to Cosmos, who decides what happens to it. For questions, contact Cosmos with the transaction hash from your wallet.',
      );
      expect(text).not.toContain('nothing was charged');
    }
  });

  // A payment Quasar does not read again is not "recorded if it arrives": the buyer contacts the merchant
  it('sends the buyer to the merchant with the hash for a payment Quasar does not read again', () => {
    for (const [error, expected] of [
      [{ code: 'payment_unconfirmed', message: '', reason: 'transaction_failed' }, CONTACT],
      [{ code: 'payment_unconfirmed', message: '', reason: 'submit_failed' }, NOT_RECEIVED],
      [{ code: 'payment_failed', message: '', reason: 'unresolved_after_24h' }, CLOSED],
    ] as const) {
      show('cancelled', { status: 'cancelled', amountPaid: null });
      ctx = { ...ctx, paymentSent: true, state: { ...ctx.state, phase: 'cancelled', txKey: '0xabc', error } as never };
      const tree = OutcomeScreen({ kind: 'cancelled' });
      const text = textOf(tree);
      expect(text).toContain(expected);
      expect(text).not.toContain('it is recorded');
      expect(text).not.toContain('nothing was charged');
      expect(showsHash(tree, '0xabc')).toBe(true);
    }
  });

  // The payment left the wallet; the merchant or Quasar decides, with its hash
  it('says what happens to a transaction another invoice took or a confirmed payment not recorded yet', () => {
    for (const [error, expected] of LEFT_THE_WALLET) {
      show('cancelled', { status: 'cancelled', amountPaid: null });
      ctx = { ...ctx, state: { ...ctx.state, phase: 'cancelled', txKey: '0xabc', error } as never };
      const tree = OutcomeScreen({ kind: 'cancelled' });
      const text = textOf(tree);
      expect(text).toContain(expected);
      expect(text).not.toContain('nothing was charged');
      expect(text).not.toContain('does not pay the invoice');
      expect(showsHash(tree, '0xabc')).toBe(true);
    }
  });

  it('says that the transaction pays another invoice, with its hash', () => {
    show('cancelled', { status: 'cancelled', amountPaid: null });
    const error = { code: 'payment_mismatch', message: '', reason: 'tx_already_used' };
    // The store ended the payment: nothing of it is on its way
    ctx = {
      ...ctx,
      state: { ...ctx.state, phase: 'cancelled', txKey: '0xabc', paymentOnTheWay: false, error } as never,
    };
    const tree = OutcomeScreen({ kind: 'cancelled' });
    expect(textOf(tree)).toContain(PAYS_ANOTHER);
    expect(textOf(tree)).not.toContain('nothing was charged');
    expect(showsHash(tree, '0xabc')).toBe(true);
  });

  // A QR code the page showed may have been paid from a phone, which this page does not see
  it('never says that nothing was charged after the page showed a QR code', () => {
    show('cancelled', { status: 'cancelled', amountPaid: null }, {}, null);
    ctx = { ...ctx, qrShown: true, state: { ...ctx.state, phase: 'cancelled' } as never };
    const text = textOf(OutcomeScreen({ kind: 'cancelled' }));
    expect(text).toContain(
      'Cosmos cancelled it. If you paid with the QR code, the money went to Cosmos, who decides what happens to it. For questions, contact Cosmos with the transaction hash from your wallet.',
    );
    expect(text).not.toContain('nothing was charged');
  });

  it('says what happens to a payment on its way also after the page showed a QR code', () => {
    show('cancelled', { status: 'cancelled', amountPaid: null }, {}, null);
    ctx = { ...ctx, qrShown: true, state: { ...ctx.state, phase: 'cancelled', paymentOnTheWay: true } as never };
    const text = textOf(OutcomeScreen({ kind: 'cancelled' }));
    expect(text).toContain(
      'Cosmos cancelled it. If your payment arrives, it is recorded and shown to Cosmos, who decides what happens to it. For questions, contact Cosmos with the transaction hash from your wallet.',
    );
    expect(text).not.toContain('nothing was charged');
  });

  it('says that the transaction does not pay the invoice after a mismatch', () => {
    show('cancelled', { status: 'cancelled', amountPaid: null });
    const error = { code: 'payment_mismatch', message: '', reason: 'no_matching_transfer' };
    ctx = { ...ctx, state: { ...ctx.state, phase: 'cancelled', error } as never };
    const text = textOf(OutcomeScreen({ kind: 'cancelled' }));
    expect(text).toContain('This transaction does not pay the invoice. If money left your wallet, contact Cosmos.');
    expect(text).not.toContain('nothing was charged');
  });
});

// "Nothing was charged" stood on the page while the wallet still showed the request: confirmed there, it paid an invoice
// that can be paid no more
describe('a request that waits in the wallet as the invoice ends', () => {
  it.each(['expired', 'cancelled'] as const)('is to be rejected there: %s', (kind) => {
    const REJECT = 'Your wallet still asks for the payment of this invoice. Reject that request.';
    const saidWith = (walletRequest: CheckoutContextValue['walletRequest']) => {
      show(kind, { status: kind, amountPaid: null });
      ctx = { ...ctx, walletRequest, state: { ...ctx.state, phase: kind } as never };
      return textOf(OutcomeScreen({ kind }));
    };
    expect(saidWith('waiting')).toContain(REJECT);
    expect(saidWith('taken')).not.toContain(REJECT);
    expect(saidWith(null)).not.toContain(REJECT);
  });
});

// Corrected before anybody paid it: a payment of the buyer who still had its page open stays on it for the seller to
// decide, while the new invoice asks for the whole amount
describe('an invoice corrected while it was open', () => {
  const PAID =
    'Already paid? The payment did not move to INV-2: Cosmos sees it and decides what happens to it. Contact Cosmos before you pay again.';
  /** The outcome of the corrected invoice, with what this page knows of a payment. */
  const corrected = (
    state: object = {},
    context: object = {},
    view: Record<string, unknown> = {},
    replacedBy: CheckoutInvoice['replacedBy'] = { number: 'INV-2', checkoutToken: 'next' },
  ) => {
    show('replaced', { status: 'cancelled', amountPaid: null, replacedBy }, view, null);
    ctx = { ...ctx, ...context, state: { ...ctx.state, phase: 'cancelled', ...state } as never };
    return OutcomeScreen({ kind: 'replaced' });
  };

  it('says that a payment did not move to the new one, and opens that one', () => {
    const tree = corrected();
    expect(textOf(tree)).toContain('INV-2 replaces it. This invoice can no longer be paid.');
    expect(textOf(tree)).toContain(PAID);
    expect(fixture.ofType(tree, PrimaryButton)).toHaveLength(1);
    expect(fixture.ofType(tree, SecondaryButton)).toHaveLength(0);
  });

  it.each<[string, object, object, Record<string, unknown>?]>([
    ['the wallet sent one from this page', {}, { paymentSent: true }],
    ['one is on its way', { paymentOnTheWay: true }, {}],
    ['Quasar knows of one that another page sent', { invoicePaymentOnTheWay: true }, {}],
    ['a QR code was shown, which a phone may have paid', {}, { qrShown: true }],
    ['Quasar could not confirm one', { error: { code: 'payment_unconfirmed', message: '', reason: 'not_found' } }, {}],
    [
      'Quasar closed one after a day without a result',
      { error: { code: 'payment_failed', message: '', reason: 'unresolved_after_24h' } },
      {},
    ],
    [
      'the money left the wallet and paid nothing',
      { error: { code: 'payment_mismatch', message: '', reason: 'no_matching_transfer' } },
      {},
    ],
  ])('leads nobody who may have paid to pay again: %s', (_, state, context, view) => {
    const tree = corrected(state, context, view);
    expect(textOf(tree)).toContain(PAID);
    expect(fixture.ofType(tree, PrimaryButton)).toHaveLength(0);
    expect(fixture.ofType(tree, SecondaryButton)).toHaveLength(1);
  });

  // The link of the first email, opened for the receipt by a buyer who paid the new invoice: told there that a payment did
  // not move to INV-2, they took it for the one they had made
  it.each(['paid', 'partially_refunded'] as const)(
    'says that the new one is paid, and nothing of another payment: %s',
    (status) => {
      const tree = corrected({}, {}, {}, { number: 'INV-2', status, checkoutToken: null });
      expect(textOf(tree)).toContain('INV-2 replaces it. This invoice can no longer be paid.');
      expect(textOf(tree)).toContain('INV-2 is paid, so there is nothing left to pay.');
      expect(textOf(tree)).not.toContain('Already paid?');
      expect(fixture.ofType(tree, PrimaryButton)).toHaveLength(0);
      expect(fixture.ofType(tree, SecondaryButton)).toHaveLength(0);
    },
  );

  // Of a payment that is not final yet, came in part or waits for the seller, it is too early to say that it pays, and one
  // the seller returned pays nothing any more
  it.each([
    ['processing', 'next'],
    ['underpaid', 'next'],
    ['needs_review', null],
    ['refunded', null],
  ] as const)('says neither where the new one has a payment, or had one: %s', (status, checkoutToken) => {
    const tree = corrected({}, {}, {}, { number: 'INV-2', status, checkoutToken });
    expect(textOf(tree)).toContain('INV-2 replaces it.');
    expect(textOf(tree)).not.toContain('is paid');
    expect(textOf(tree)).not.toContain('Already paid?');
    // Its own page says how that payment stands, and what is left to pay
    expect(fixture.ofType(tree, PrimaryButton)).toHaveLength(checkoutToken ? 1 : 0);
  });

  it.each(['open', 'expired', 'cancelled'] as const)(
    'says that a payment did not move where the new one never had any: %s',
    (status) => {
      const text = textOf(corrected({}, {}, {}, { number: 'INV-2', status, checkoutToken: null }));
      expect(text).toContain(PAID);
      expect(text).not.toContain('is paid');
    },
  );

  // It would be the second one, and only the seller can return it
  it('still says it of a payment this page knows of, also once the new one is paid', () => {
    const paid = { number: 'INV-2', status: 'paid', checkoutToken: null } as const;
    expect(textOf(corrected({}, { paymentSent: true }, {}, paid))).toContain(PAID);
    expect(textOf(corrected({ paymentOnTheWay: true }, {}, {}, paid))).toContain(PAID);
    expect(textOf(corrected({}, { qrShown: true }, {}, paid))).toContain(PAID);
    expect(textOf(corrected({}, { walletRequest: 'waiting' }, {}, paid))).toContain(PAID);
    expect(textOf(corrected({ error: { code: 'payment_mismatch', message: '' } }, {}, {}, paid))).toContain(PAID);
  });

  // The wallet shows its requests one after another, and this one is first: for the same amount, to the same seller
  it('asks to reject the request of the old invoice that still waits in the wallet', () => {
    const REJECT = 'Your wallet still asks for the payment of this invoice. Reject that request before you pay INV-2.';
    const waiting = corrected({}, { walletRequest: 'waiting' });
    expect(textOf(waiting)).toContain(REJECT);
    // After the line that names the new invoice, and before the one for whoever has paid: on a small phone the buttons cover
    // what stands lower, until the buyer scrolls
    expect(textOf(waiting).indexOf('INV-2 replaces it.')).toBeLessThan(textOf(waiting).indexOf(REJECT));
    expect(textOf(waiting).indexOf(REJECT)).toBeLessThan(textOf(waiting).indexOf(PAID));
    expect(fixture.ofType(waiting, PrimaryButton)).toHaveLength(0);
    expect(fixture.ofType(waiting, SecondaryButton)).toHaveLength(1);
    // Taken, it can be rejected no more, and may land
    const taken = corrected({}, { walletRequest: 'taken' });
    expect(textOf(taken)).not.toContain(REJECT);
    expect(fixture.ofType(taken, PrimaryButton)).toHaveLength(0);
    expect(textOf(corrected())).not.toContain(REJECT);
  });

  // Paid from a phone meanwhile, or closed by the seller: "before you pay INV-2" stood there with nothing left to pay. The
  // words go with the button that opens the new invoice
  it.each([
    ['open', 'next'],
    ['underpaid', 'next'],
    ['paid', null],
    ['needs_review', null],
    ['refunded', null],
    ['expired', null],
    ['cancelled', null],
  ] as const)('speaks of paying the new one only while it can be paid: %s', (status, checkoutToken) => {
    const tree = corrected({}, { walletRequest: 'waiting' }, {}, { number: 'INV-2', status, checkoutToken });
    const text = textOf(tree);
    const rejected = text.indexOf('Your wallet still asks for the payment of this invoice. Reject that request');
    expect(rejected).toBeGreaterThan(text.indexOf('INV-2 replaces it.'));
    expect(text.indexOf(PAID)).toBeGreaterThan(rejected);
    expect(text.includes('Reject that request before you pay INV-2.')).toBe(checkoutToken !== null);
    expect(text.includes('Reject that request.')).toBe(checkoutToken === null);
    expect(fixture.ofType(tree, SecondaryButton)).toHaveLength(checkoutToken ? 1 : 0);
  });

  // The payment that came to the old invoice went back, and the new one still asks for the money: the page said only
  // "Refunded"
  it('leads to the new invoice once the payment of the old one went back', () => {
    const refunded = (replacedBy: object | null) => {
      show('refunded', { status: 'refunded', refundedTotalMinor: '8954', replacedBy } as never, {}, null);
      return OutcomeScreen({ kind: 'refunded' });
    };
    const tree = refunded({ number: 'INV-2', checkoutToken: 'next' });
    expect(textOf(tree)).toContain('89.54');
    expect(textOf(tree)).toContain('INV-2 replaces it. This invoice can no longer be paid.');
    const [button] = fixture.ofType(tree, PrimaryButton);
    (button.props as { onClick: () => void }).onClick();
    expect(ctx.openInvoice).toHaveBeenCalledWith('next');
    // The new one was paid or cancelled since: it is named, and there is nothing to open
    const closed = refunded({ number: 'INV-2', checkoutToken: null });
    expect(textOf(closed)).toContain('INV-2 replaces it.');
    expect(fixture.ofType(closed, PrimaryButton)).toHaveLength(0);
    // Refunded with no correction, as most are
    const plain = refunded(null);
    expect(textOf(plain)).not.toContain('replaces it');
    expect(fixture.ofType(plain, PrimaryButton)).toHaveLength(0);
  });

  // While the seller decides, nobody is led to pay again
  it('opens no new invoice while the payment of the old one waits for the seller', () => {
    const replacedBy = { number: 'INV-2', checkoutToken: 'next' };
    show('needs_review', { status: 'needs_review', replacedBy }, {}, null);
    expect(fixture.ofType(OutcomeScreen({ kind: 'needs_review' }), PrimaryButton)).toHaveLength(0);
  });

  it('says until when the page follows a payment on its way, and nothing of it without one', () => {
    const followingUntil = '2026-10-27T12:35:00.000Z';
    const until = ctx.labels.outcome.followingUntil.split('{time}')[0];
    expect(textOf(corrected({ paymentOnTheWay: true, followingUntil }))).toContain(until);
    expect(textOf(corrected({ followingUntil }))).not.toContain(until);
  });
});

// F9: the pay step after a transaction that does not pay the invoice
describe('the pay step after a transaction that does not pay the invoice', () => {
  it('says so and whom to contact, never that it failed or that only the fee was spent', () => {
    show('pay');
    ctx = {
      ...ctx,
      state: {
        ...ctx.state,
        error: { code: 'payment_mismatch', message: '', reason: 'no_matching_transfer' },
      } as never,
    };
    const text = textOf(render(PayScreen, {}));
    expect(text).toContain('This transaction does not pay the invoice. If money left your wallet, contact Cosmos.');
    expect(text).not.toContain('Only the network fee was spent');
  });
});

// Quasar closed the payment after 24 hours without a result on chain; it may still have left the wallet
describe('the pay step after a payment Quasar closed without a result', () => {
  it('sends the buyer to the merchant with the hash, never that only the fee was spent', () => {
    show('pay');
    ctx = {
      ...ctx,
      state: {
        ...ctx.state,
        error: { code: 'payment_failed', message: '', reason: 'unresolved_after_24h' },
      } as never,
    };
    const text = textOf(render(PayScreen, {}));
    expect(text).toContain(CLOSED);
    expect(text).not.toContain('Only the network fee was spent');
  });
});

// A payment Quasar could not confirm (not found, no receipt in time, replaced) may still reach the
// seller: the buyer checks the wallet before paying again, and the screen offers no payment
describe('a payment Quasar could not confirm', () => {
  const unconfirmedScreen = (
    payAgain?: () => void,
    {
      reason = 'not_found',
      status = 'open',
      rechecked = true,
      code = 'payment_unconfirmed',
      txKey = null,
      invoice = {},
      unmatched = false,
    }: {
      reason?: string;
      status?: string;
      rechecked?: boolean;
      code?: string;
      txKey?: string | null;
      invoice?: Record<string, unknown>;
      unmatched?: boolean;
    } = {},
  ) => {
    show('unconfirmed', { status: status as never, ...invoice });
    ctx = {
      ...ctx,
      store: { getState: () => ({ ...fixture.fakeStore().actions, payAgain }) } as never,
      state: {
        ...ctx.state,
        phase: 'unconfirmed',
        invoiceStatus: status,
        paymentOnTheWay: false,
        txKey,
        error: {
          code,
          message: '',
          reason,
          ...(rechecked ? { rechecked: true } : {}),
          ...(unmatched ? { unmatched } : {}),
        },
      } as never,
    };
    return OutcomeScreen({ kind: 'unconfirmed' });
  };

  // F2: Quasar reads such a payment again for 24 hours and records it if it arrives; the page promises no more
  it('says that Quasar checks the payment again and records it for the merchant if it arrives', () => {
    expect(textOf(unconfirmedScreen())).toContain(
      'Quasar checks your payment again for 24 hours. If it arrives, it is recorded and shown to Cosmos.',
    );
  });

  // Only a rejection Quasar reads again (not_found, timeout, replaced, still unresolved) carries `rechecked`
  it('promises no re-check for a payment Quasar does not read again, and shows the hash to contact the merchant', () => {
    for (const reason of ['user_operation_lost', 'pimlico_key_required', 'transaction_failed', 'not_found']) {
      const tree = unconfirmedScreen(undefined, { reason, rechecked: false, txKey: '0xabc' });
      const text = textOf(tree);
      expect(text).toContain(CONTACT);
      expect(text).not.toContain('24 hours');
      expect(text).not.toContain('it is recorded');
      expect(showsHash(tree, '0xabc')).toBe(true);
    }
  });

  it('shows the hash of the newest rejected payment on a reopened page', () => {
    const tree = unconfirmedScreen(undefined, {
      reason: 'user_operation_lost',
      rechecked: false,
      invoice: { rejectedPayments: [{ txKey: '0xnew', reason: 'user_operation_lost', final: false }] },
    });
    expect(showsHash(tree, '0xnew')).toBe(true);
  });

  // N7a: after an hour of hand-overs without an answer the store gives up; Quasar never recorded the transaction
  it('says that Quasar has no record of a payment the store gave up sending it', () => {
    const tree = unconfirmedScreen(undefined, { reason: 'submit_failed', rechecked: false, txKey: '0xabc' });
    const text = textOf(tree);
    expect(text).toContain(NOT_RECEIVED);
    expect(text).not.toContain('This page keeps sending the transaction of your payment');
    expect(text).not.toContain('24 hours');
    expect(showsHash(tree, '0xabc')).toBe(true);
  });

  // A transfer that moved money without paying the invoice, which Quasar has not called final
  it('says that a transaction that moved money does not pay the invoice, with no re-check promise', () => {
    const tree = unconfirmedScreen(vi.fn(), {
      code: 'payment_mismatch',
      reason: 'no_matching_transfer',
      rechecked: false,
      txKey: '0xabc',
    });
    const text = textOf(tree);
    expect(text).toContain('This transaction does not pay the invoice. If money left your wallet, contact Cosmos.');
    expect(text).not.toContain('24 hours');
    expect(text).not.toContain('your payment may still be on its way');
    expect(fixture.ofType(tree, PrimaryButton)).toHaveLength(0);
    expect(showsHash(tree, '0xabc')).toBe(true);
  });

  // F8: the wallet sent the transaction, and the store keeps handing it over to Quasar, which has not received it yet
  it('asks to keep the page open while the store sends the transaction again', () => {
    const text = textOf(unconfirmedScreen(undefined, { reason: 'submit_retrying', rechecked: false }));
    expect(text).toContain(
      'This page keeps sending the transaction of your payment to Quasar. Keep it open until the payment shows here.',
    );
    expect(text).not.toContain('Quasar checks your payment again for 24 hours');
  });

  it('offers no payment on an invoice that can no longer be paid', () => {
    const tree = unconfirmedScreen(vi.fn(), { reason: 'submit_retrying', status: 'expired' });
    expect(fixture.ofType(tree, PrimaryButton)).toHaveLength(0);
    expect(fixture.ofType(tree, SecondaryButton)).toHaveLength(0);
  });

  it('asks the buyer to check the wallet before paying again', () => {
    const tree = unconfirmedScreen();
    const text = textOf(tree);
    expect(fixture.ofType(tree, StatusHead)[0].props).toMatchObject({
      title: 'We could not confirm your payment',
      chip: 'Unconfirmed',
      tone: 'pending',
    });
    expect(text).toContain('Check your wallet before paying again: your payment may still be on its way.');
    expect(text).not.toContain('nothing was charged');
  });

  it('offers no payment: no main button, and paying again only once the buyer checked the wallet', () => {
    const payAgain = vi.fn();
    const tree = unconfirmedScreen(payAgain);
    expect(fixture.ofType(tree, PrimaryButton)).toHaveLength(0);
    const checked = fixture.ofType(tree, SecondaryButton);
    expect(checked).toHaveLength(1);
    expect(checked[0].props.children).toBe('The payment did not leave my wallet');
    (checked[0].props.onClick as () => void)();
    expect(payAgain).toHaveBeenCalledOnce();
  });

  // Quasar read it from the chain, so "it did not leave my wallet" would be false, and the invoice can still be paid
  it('offers to pay again, as the main button, after an unmatched transfer from another wallet', () => {
    const payAgain = vi.fn();
    const tree = unconfirmedScreen(payAgain, {
      code: 'payment_mismatch',
      reason: 'payer_mismatch',
      unmatched: true,
      rechecked: false,
      txKey: '0xabc',
    });
    expect(textOf(tree)).not.toContain('did not leave');
    const [main] = fixture.ofType(tree, PrimaryButton);
    expect(main.props.children).toBe('Pay again');
    (main.props.onClick as () => void)();
    expect(payAgain).toHaveBeenCalledOnce();
    expect(showsHash(tree, '0xabc')).toBe(true);
  });

  it('keeps paying again a second action after a transfer nobody returns: the note says to contact the seller', () => {
    const tree = unconfirmedScreen(vi.fn(), {
      code: 'payment_mismatch',
      reason: 'payer_mismatch',
      rechecked: false,
      txKey: '0xabc',
    });
    expect(fixture.ofType(tree, PrimaryButton)).toHaveLength(0);
    expect(fixture.ofType(tree, SecondaryButton)[0].props.children).toBe('Pay again');
  });

  // The payment left the wallet and may still pay the invoice: no second payment, and
  // the store's payAgain does nothing for it
  it('offers no payment after a transaction another invoice took or a confirmed payment not recorded yet', () => {
    for (const [error, expected] of LEFT_THE_WALLET) {
      const tree = unconfirmedScreen(vi.fn(), {
        code: error.code,
        reason: error.reason,
        rechecked: false,
        txKey: '0xabc',
      });
      const text = textOf(tree);
      expect(text).toContain(expected);
      expect(text).not.toContain('Check your wallet before paying again');
      expect(text).not.toContain('does not pay the invoice');
      expect(text).not.toContain('24 hours');
      expect(fixture.ofType(tree, PrimaryButton)).toHaveLength(0);
      expect(fixture.ofType(tree, SecondaryButton)).toHaveLength(0);
      expect(showsHash(tree, '0xabc')).toBe(true);
    }
  });

  it('says that a transaction Quasar credited to another invoice pays that one, with its hash', () => {
    const tree = unconfirmedScreen(vi.fn(), {
      code: 'payment_mismatch',
      reason: 'tx_already_used',
      rechecked: false,
      txKey: '0xabc',
    });
    expect(textOf(tree)).toContain(PAYS_ANOTHER);
    expect(showsHash(tree, '0xabc')).toBe(true);
  });

  it('offers nothing to pay with a store that cannot go back to the payment', () => {
    expect(fixture.ofType(unconfirmedScreen(), SecondaryButton)).toHaveLength(0);
  });
});

// A QR code the page showed may have been paid from a phone, which this page does not see
describe('an invoice that expired after the page showed a QR code', () => {
  it('never says that nothing was charged, and says what happens to a payment made with it', () => {
    show('expired', { status: 'expired', amountPaid: null }, {}, null);
    ctx = { ...ctx, qrShown: true, state: { ...ctx.state, phase: 'expired' } as never };
    const text = textOf(OutcomeScreen({ kind: 'expired' }));
    expect(text).toContain(
      'If you paid with the QR code, the money went to Cosmos, who decides what happens to it. For questions, contact Cosmos with the transaction hash from your wallet.',
    );
    expect(text).not.toContain('nothing was charged');
    expect(text).not.toContain('A payment sent after the deadline still reaches the seller');
  });

  it('still says what arrived before', () => {
    show('expired', { status: 'expired', amountPaid: '80000000' });
    ctx = { ...ctx, qrShown: true, state: { ...ctx.state, phase: 'expired' } as never };
    const text = textOf(OutcomeScreen({ kind: 'expired' }));
    expect(text).toContain('Part of the payment arrived: 80.00 USDC.');
    expect(text).toContain(
      'If you paid with the QR code, the money went to Cosmos, who decides what happens to it. For questions, contact Cosmos with the transaction hash from your wallet.',
    );
  });
});

// The payment left the wallet; it is not "nothing was charged" on an expired invoice
describe('an expired invoice after a payment that left the wallet', () => {
  it('says what happens to a transaction another invoice took or a confirmed payment not recorded yet', () => {
    for (const [error, expected] of LEFT_THE_WALLET) {
      show('expired', { status: 'expired', amountPaid: null });
      ctx = { ...ctx, paymentSent: true, state: { ...ctx.state, phase: 'expired', txKey: '0xabc', error } as never };
      const tree = OutcomeScreen({ kind: 'expired' });
      const text = textOf(tree);
      expect(text).toContain(expected);
      expect(text).not.toContain('nothing was charged');
      expect(text).not.toContain('24 hours');
      expect(showsHash(tree, '0xabc')).toBe(true);
    }
  });

  it('says that the transaction pays another invoice, with its hash', () => {
    show('expired', { status: 'expired', amountPaid: null });
    const error = { code: 'payment_mismatch', message: '', reason: 'tx_already_used' };
    // The store ended the payment: nothing of it is on its way
    ctx = {
      ...ctx,
      state: { ...ctx.state, phase: 'expired', txKey: '0xabc', paymentOnTheWay: false, error } as never,
    };
    const tree = OutcomeScreen({ kind: 'expired' });
    expect(textOf(tree)).toContain(PAYS_ANOTHER);
    expect(showsHash(tree, '0xabc')).toBe(true);
  });
});

// Quasar credited the transaction to another invoice
describe('the pay step after a transaction that pays another invoice', () => {
  it('says so, with whom to contact', () => {
    show('pay');
    ctx = {
      ...ctx,
      state: { ...ctx.state, error: { code: 'payment_mismatch', message: '', reason: 'tx_already_used' } } as never,
    };
    const text = textOf(render(PayScreen, {}));
    expect(text).toContain(PAYS_ANOTHER);
    expect(text).not.toContain('does not pay the invoice');
  });
});
