/**
 * @file What the outcome steps show: how to reach the seller, when to ask before leaving, what a refusal means, what an
 * underpaid invoice still needs, and what arrived on an invoice.
 */

import { parseCaip10AccountId } from '@tuwaio/orbit-core';
import type { RefundPreview } from '@tuwaio/quasar-sdk';
import type {
  CheckoutError,
  CheckoutInvoice,
  CheckoutMerchant,
  CheckoutPhase,
  CheckoutQuote,
} from '@tuwaio/quasar-sdk/checkout';

import type { OutOfGas } from '../adapters/types';
import { formatLabel, type NovaPaymentsLabels } from '../i18n';
import { isMovedMoneyFailure, isPaidElsewhere, type UnconfirmedFollowUp, unconfirmedFollowUp } from './checkout';
import { joinSentences } from './format';
import type { CheckoutWallet } from './methods';
import { refusalOfAnyStepText } from './refusals';
import { safeHttpUrl } from './safeHttpUrl';

/**
 * Where "Contact <seller>" leads: an email to the seller's support address about the invoice, else the seller's site.
 *
 * @param merchant - The seller's support email and site.
 * @param merchant.supportEmail - The support email, if any.
 * @param merchant.website - The site (http(s) only), if any.
 * @param subject - The subject of the email, for example `Invoice INV-2026-42`.
 * @returns The link, or `null` when the seller gave neither.
 */
export function contactHref(
  merchant: Pick<CheckoutMerchant, 'supportEmail' | 'website'>,
  subject: string,
): string | null {
  if (merchant.supportEmail) return `mailto:${merchant.supportEmail}?subject=${encodeURIComponent(subject)}`;
  // Enforce http(s) on the client so an untrusted website field cannot render a javascript: or data: link
  return safeHttpUrl(merchant.website);
}

/**
 * The notes of the follow-ups after which a payment left the wallet, or may have, that the steps before a payment say
 * instead of their own texts.
 */
const LEFT_THE_WALLET: Partial<
  Record<
    UnconfirmedFollowUp,
    | 'unconfirmedClosed'
    | 'unconfirmedNonceSpent'
    | 'unconfirmedTakenElsewhere'
    | 'unconfirmedSettlementRetrying'
    | 'unconfirmedSettlementFailed'
    | 'unconfirmedInvoiceFull'
  >
> = {
  nonceSpent: 'unconfirmedNonceSpent',
  closed: 'unconfirmedClosed',
  takenElsewhere: 'unconfirmedTakenElsewhere',
  settlementRetrying: 'unconfirmedSettlementRetrying',
  settlementFailed: 'unconfirmedSettlementFailed',
  invoiceFull: 'unconfirmedInvoiceFull',
};

/**
 * What the checkout says about a payment Quasar ended as failed for good (`payment_failed`), by the reason Quasar gives.
 * Only a transaction that reverted on the network spent a fee, and only that one is said to have: a transaction whose
 * time ran out before it landed (`expired`, a Solana blockhash) sent nothing, one the buyer cancelled in the wallet
 * (`cancelled`) was their own doing, and for anything else (a relay operation that was lost, a cause Quasar does not
 * name, an older Quasar that gives no reason) the page knows only that the invoice is not paid.
 *
 * @param error - The store's `payment_failed` error.
 * @param labels - The labels of the checkout language.
 * @param network - The name of the network of the payment, on the pay step; the method step does not know it.
 * @param outOfGas - What the chain adapter told of the transaction that reverted, when it ran out of gas
 *   (`outOfGas`): the text then says what gas limit to set in the wallet ({@link outOfGasText}).
 * @returns The text.
 */
export function paymentFailedText(
  error: CheckoutError,
  labels: NovaPaymentsLabels,
  network?: string,
  outOfGas?: OutOfGas | null,
): string {
  const reason = (error as { reason?: string }).reason;
  if (reason === 'expired') return labels.pay.failedExpired;
  if (reason === 'cancelled') return labels.pay.failedCancelled;
  if (reason === 'reverted') {
    if (!network) return labels.method.paymentFailed;
    const failed = formatLabel(labels.pay.failed, { network });
    return outOfGas ? joinSentences(failed, outOfGasText(outOfGas, labels)) : failed;
  }
  return labels.pay.didNotGoThrough;
}

/** A gas limit to set in a wallet is rounded up to whole thousands: a round number to type, with a little more room. */
const GAS_ROUNDING = 1000n;

/**
 * What the checkout says about a payment that ran out of gas (`outOfGas` of the chain adapter): its wallet set the gas
 * limit too low, and what limit to set in the wallet before paying again. Some wallets set a limit of their own
 * whatever the page asks for, and the buyer who only reads that the payment failed pays again with the same limit. The
 * limit is the one this page asks for the transfer, rounded up to whole thousands and written in digits only, as the
 * wallet's field takes it; without it, the text says to raise the limit.
 *
 * @param outOfGas - What the adapter told of the transaction.
 * @param labels - The labels of the checkout language.
 * @returns The text, for example `… set the gas limit in the wallet to at least 31000.` for a limit of 30492.
 */
export function outOfGasText(outOfGas: OutOfGas, labels: NovaPaymentsLabels): string {
  if (outOfGas.needed === null) return labels.pay.outOfGasUnknown;
  const gas = ((outOfGas.needed + GAS_ROUNDING - 1n) / GAS_ROUNDING) * GAS_ROUNDING;
  return formatLabel(labels.pay.outOfGas, { gas: gas.toString() });
}

/**
 * The transaction of a payment that ended without paying the invoice, when the store's error names one: a transaction
 * the network has (it reverted, or it succeeded and sent something else), which the page shows with a link to the
 * explorer next to what it says.
 *
 * @param error - The store's error, if any.
 * @returns The transaction's key, or `null` for any other error, or one that names no transaction.
 */
export function failedPaymentTx(error: CheckoutError | null | undefined): string | null {
  if (error?.code !== 'payment_failed' && error?.code !== 'payment_mismatch') return null;
  const { txKey } = error as { txKey?: unknown };
  return typeof txKey === 'string' && txKey ? txKey : null;
}

/**
 * Rejection reasons of a transfer Quasar ties to no invoice: it came from a wallet that did not confirm the invoice.
 * With `unmatched` Quasar recorded it as an unmatched transfer, which the seller can refund, and it does not
 * change the invoice; without it the text promises no refund.
 */
const FROM_ANOTHER_WALLET: ReadonlySet<string> = new Set(['payer_mismatch', 'payer_unconfirmed']);

/**
 * What the checkout says about a payment that left the wallet, or may have, from the store's error: a transaction that
 * does not pay the invoice (`pay.mismatch`; `pay.mismatchTakenElsewhere` when Quasar credited it to another invoice;
 * `pay.mismatchUnmatchedElsewhere` when it is an unmatched transfer at another invoice, refunded only, `unmatched`;
 * `pay.mismatchOtherWallet` for a transfer from a wallet that did not confirm the invoice,
 * `pay.mismatchOtherWalletUnmatched` when Quasar recorded it as an unmatched transfer the seller returns, `unmatched`;
 * `pay.mismatchNoReferenceUnmatched` for a Solana Pay transfer without the invoice's reference recorded on this
 * invoice, `unmatched`; `pay.mismatchChargeUnmatched` for a payment sent under an earlier price of the invoice,
 * `quote_changed`), a payment Quasar closed after 24 hours without a result on chain
 * (`outcome.unconfirmedClosed`), a transaction another invoice handed over first (`outcome.unconfirmedTakenElsewhere`)
 * and a payment the network confirmed that Quasar has not recorded yet (`outcome.unconfirmedSettlementRetrying` while
 * Quasar settles it again daily, for 30 days, else `outcome.unconfirmedSettlementFailed`). Never "it failed", "only the
 * network fee was spent" or "nothing was charged" for them.
 *
 * @param error - The store's error, if any.
 * @param labels - The labels of the checkout language.
 * @param merchant - The seller's name.
 * @returns The text, or `null` for any other error, or none.
 */
export function leftTheWalletText(
  error: CheckoutError | null | undefined,
  labels: NovaPaymentsLabels,
  merchant = '',
): string | null {
  if (isMovedMoneyFailure(error)) {
    const reason = (error as { reason?: string }).reason ?? '';
    // `unmatched`: Quasar recorded the transfer as an unmatched transfer, here or at another invoice; it pays neither
    const unmatched = (error as { unmatched?: boolean }).unmatched === true;
    if (reason === 'quote_changed') return formatLabel(labels.pay.mismatchChargeUnmatched, { merchant });
    if (reason === 'too_many_parts') return formatLabel(labels.pay.mismatchTooManyParts, { merchant });
    // Recorded on this invoice, not another one: the wallet dropped the Solana Pay reference, and "tied to another
    // invoice" would send the buyer looking for an invoice that does not exist
    if (reason === 'reference_missing' && unmatched) {
      return formatLabel(labels.pay.mismatchNoReferenceUnmatched, { merchant });
    }
    const text = FROM_ANOTHER_WALLET.has(reason)
      ? unmatched
        ? labels.pay.mismatchOtherWalletUnmatched
        : labels.pay.mismatchOtherWallet
      : unmatched
        ? labels.pay.mismatchUnmatchedElsewhere
        : isPaidElsewhere(error)
          ? labels.pay.mismatchTakenElsewhere
          : labels.pay.mismatch;
    return formatLabel(text, { merchant });
  }
  const followUp = unconfirmedFollowUp(error);
  const note = followUp ? LEFT_THE_WALLET[followUp] : undefined;
  return note ? formatLabel(labels.outcome[note], { merchant }) : null;
}

/** Phases in which nothing has been sent yet: leaving ends the price lock and loses no payment. */
const NOTHING_SENT: CheckoutPhase[] = ['buyer', 'selectMethod', 'quoting', 'awaitingPayment'];

/**
 * Whether closing the checkout asks first: only while nothing has been sent. Once a transaction is on its way, or the
 * invoice is settled, the checkout closes without a question; also after a payment that left the wallet, or may have
 * ({@link leftTheWalletText}: a transaction that does not pay the invoice, a payment Quasar closed without a result on
 * chain within 24 hours, a transaction another invoice handed over first, a confirmed payment Quasar has not recorded
 * yet), so the question's "Nothing is sent yet" would not be true. Nor is it on the rest of an underpaid invoice, whose
 * price stays as it is.
 *
 * @param phase - Where the payment stands.
 * @param error - The store's last error, if any.
 * @param status - The state of the invoice, when known.
 * @returns `true` to ask.
 */
export function needsLeaveConfirm(phase: CheckoutPhase, error?: CheckoutError | null, status?: string | null): boolean {
  if (status === 'underpaid') return false;
  const followUp = unconfirmedFollowUp(error);
  return NOTHING_SENT.includes(phase) && !isMovedMoneyFailure(error) && !(followUp && LEFT_THE_WALLET[followUp]);
}

/**
 * Refusals that say the invoice cannot be paid with this method, whoever pays and however often a price is asked for:
 * the seller turned it off, the total is outside its limits, its receiving wallet has not signed, the seller has no RPC
 * for its network or for the one its price is read on, nothing prices it, the invoice is not paid on its network, its
 * asset is backed by the Russian rouble, in which no invoice is paid, or another token has replaced its own.
 */
const METHOD_NOT_OFFERED: ReadonlySet<string> = new Set([
  'method_not_found',
  'amount_out_of_range',
  'payee_unsigned',
  'no_rpc',
  'price_no_rpc',
  'method_not_priced',
  'testnet_required',
  'mainnet_required',
  'mainnet_disabled_on_node',
  'rouble_asset',
  'token_retired',
]);

/**
 * Whether a refusal says that this method cannot pay the invoice now. Only the seller can change that, so the page
 * never asks the buyer to try again: it sends them to another method, or to the seller about the rest of an underpaid
 * invoice, which has one method only.
 *
 * @param error - The store's error, if any.
 * @returns `true` for such a refusal.
 * @internal
 */
export function isMethodNotOffered(error: Pick<CheckoutError, 'code'> | null | undefined): boolean {
  return Boolean(error && METHOD_NOT_OFFERED.has(error.code));
}

/**
 * The text of a refusal on the method step, with what to do.
 *
 * @param error - The store's error.
 * @param labels - The labels of the checkout language.
 * @param merchant - The seller's name, for a payment that left the wallet, or may have ({@link leftTheWalletText}).
 * @returns The text.
 */
export function methodErrorText(error: CheckoutError, labels: NovaPaymentsLabels, merchant = ''): string {
  // It may have moved money: never "something went wrong", say what happens to it and whom to contact
  const leftTheWallet = leftTheWalletText(error, labels, merchant);
  if (leftTheWallet !== null) return leftTheWallet;
  // The shop starts no payment now: no other method or wallet helps, and only the seller can say more
  const ofAnyStep = refusalOfAnyStepText(error, labels, merchant);
  if (ofAnyStep !== null) return ofAnyStep;
  if (isMethodNotOffered(error)) return labels.method.methodUnavailable;
  switch (error.code) {
    case 'screening_unavailable':
      return labels.pay.screeningUnavailable;
    case 'request_failed':
      return labels.pay.noAnswer;
    case 'payer_not_expected':
      return labels.method.payerNotExpected;
    // A transfer from the merchant's own wallet to itself would pay nothing
    case 'payer_is_recipient':
      return labels.method.payerIsRecipient;
    case 'too_many_payments':
      return formatLabel(labels.method.tooManyPayments, { merchant });
    // Only a wallet that cannot sign for Quasar hears this: one that can is asked to
    case 'too_many_payers':
      return formatLabel(labels.method.tooManyPayers, { merchant });
    case 'native_from_contract':
      return labels.method.nativeFromSmartWallet;
    case 'price_unavailable':
      return labels.method.priceUnavailable;
    case 'consent_required':
      return labels.method.consentRequired;
    // Quasar wants the wallet confirmed before the price: the step that confirms it says so. Its other answers land here
    // when the buyer has left that step
    case 'payer_proof_required':
    case 'payer_proof_declined':
      return labels.payerProof.text;
    case 'payer_proof_invalid':
      return labels.payerProof.invalid;
    case 'payer_proof_unavailable':
      return labels.payerProof.unavailable;
    // A payment that failed for good, seen after the price lock ended or on a rest: the pay step has the same sentence
    case 'payment_failed':
      return paymentFailedText(error, labels);
    // Quasar takes the rest only in the method that paid first
    case 'rest_method_mismatch':
      return labels.method.restSameMethod;
    default:
      return labels.error.generic;
  }
}

/**
 * What the buyer sends for the rest of an underpaid invoice, in base units of the locked token: the amount of the price
 * of the rest, which for a token that takes a fee on transfers is more than what is missing.
 *
 * @param quote - The locked quote: of the rest, or the one the payment was for.
 * @param amountPaid - What arrived, in base units of that token.
 * @returns The amount (what is missing, while the quote is not of the rest), or `null` when it is unknown or nothing is
 *   left.
 */
export function underpaidRest(
  quote:
    (Pick<CheckoutQuote, 'cryptoAmountExpected'> & Partial<Pick<CheckoutQuote, 'amountDue' | 'amountToSend'>>) | null,
  amountPaid: string | null,
): string | null {
  if (!quote || amountPaid === null) return null;
  const missing = BigInt(quote.cryptoAmountExpected) - BigInt(amountPaid);
  if (missing <= 0n) return null;
  const rest = missing.toString();
  return quote.amountDue === rest && quote.amountToSend ? quote.amountToSend : rest;
}

/**
 * What the buyer is told about the rate of the rest of an underpaid invoice, in an asset that moves against the invoice
 * currency (`rateHeldUntil` of the quote): until when a payment settles by itself, or that the seller now decides.
 *
 * @param quote - The locked quote.
 * @param now - The time now, in milliseconds.
 * @param labels - The labels of the checkout language.
 * @param merchant - The seller's name.
 * @param locale - The language of the checkout.
 * @param ended - What is said past that time; the payment step's `pay.restRateEnded` speaks of the payment being made.
 * @returns The text, or `null` when the rate holds until the due date.
 */
export function restRateText(
  quote: Pick<CheckoutQuote, 'rateHeldUntil'> | null,
  now: number,
  labels: NovaPaymentsLabels,
  merchant: string,
  locale: string,
  ended: string = labels.pay.restRateEnded,
): string | null {
  const heldUntil = quote?.rateHeldUntil ? Date.parse(quote.rateHeldUntil) : null;
  if (heldUntil === null) return null;
  if (heldUntil <= now) return formatLabel(ended, { merchant });
  const time = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(heldUntil);
  return formatLabel(labels.pay.restRateUntil, { time, merchant });
}

/**
 * The address of a wallet Quasar names: it keeps the wallet that paid first as an address or as a CAIP-10 account.
 *
 * @param wallet - The wallet, in either form.
 * @returns The address.
 */
export function addressOfWallet(wallet: string): string {
  return parseCaip10AccountId(wallet)?.address ?? wallet;
}

/**
 * Whom to name as the sender of a transaction the buyer typed. Quasar records none without a sender where the price
 * names no payer, as the price of a QR code: the connected wallet, while it is of the kind of network the transaction is of,
 * else the wallet of the last payment of the invoice, or the one that paid a part of it first.
 *
 * @param txKey - The transaction: an EVM hash or a Solana signature.
 * @param wallet - The connected wallet; `null` for none.
 * @param invoice - The invoice, as the page has it.
 * @returns The address; `undefined` when nothing says who sent it.
 */
export function senderOfTyped(
  txKey: string,
  wallet: CheckoutWallet | null,
  invoice: Pick<CheckoutInvoice, 'originWallet' | 'payments'>,
): string | undefined {
  const isEvm = txKey.startsWith('0x');
  if (wallet && (wallet.family === 'eip155') === isEvm) return wallet.address;
  const known = [...(invoice.payments ?? []).map(({ from }) => from).reverse(), invoice.originWallet];
  return known.flatMap((from) => (from ? [addressOfWallet(from)] : [])).find((from) => from.startsWith('0x') === isEvm);
}

/**
 * Whether two wallets Quasar names are one: an EVM address in any letter case, any other exactly.
 *
 * @param a - A wallet, as an address or an account.
 * @param b - Another one.
 * @returns `true` for the same wallet.
 */
export function isSameWallet(a: string, b: string): boolean {
  const left = addressOfWallet(a);
  const right = addressOfWallet(b);
  return left.startsWith('0x') ? left.toLowerCase() === right.toLowerCase() : left === right;
}

/**
 * What arrived on an invoice, when anything did: an expired invoice says so instead of "nothing was charged".
 *
 * @param amountPaid - What arrived, in base units of the locked token (`amountPaid` of the invoice).
 * @returns The amount, or `null` when nothing arrived.
 */
export function receivedAmount(amountPaid: string | null): string | null {
  return amountPaid && /^\d+$/.test(amountPaid) && BigInt(amountPaid) > 0n ? amountPaid : null;
}

/**
 * Whether a refund sends more tokens than came in, or a noticeably different number of tokens than its amount took at the rate of the payment: half a
 * percent or more, so a stablecoin at par never asks.
 *
 * @param preview - What the refund would send.
 * @returns Whether the merchant should look first.
 */
export function refundRateMoved(
  preview: Pick<RefundPreview, 'cryptoAmount' | 'atPaymentRate'> & Partial<Pick<RefundPreview, 'received'>>,
): boolean {
  const now = BigInt(preview.cryptoAmount);
  // Noticeably more goes out than came in, whatever the rate says: a discount of the method, an accepted underpayment
  const received = preview.received ? BigInt(preview.received) : null;
  if (received && now > received && (now - received) * 200n >= received) return true;
  if (!preview.atPaymentRate) return false;
  const then = BigInt(preview.atPaymentRate);
  if (then === 0n) return false;
  return (now > then ? now - then : then - now) * 200n >= then;
}

/** The phases nothing counts down on: their page stays as it is until the invoice changes. */
const STILL_PHASES: ReadonlySet<string> = new Set([
  'needs_review',
  'refunded',
  'expired',
  'cancelled',
  'blocked',
  'error',
]);

/**
 * Whether the checkout needs its second tick: for the deadline, the price lock and the return countdown. A receipt or an
 * expired page left open would otherwise render everything once a second for nothing.
 *
 * @param phase - The checkout's phase.
 * @param autoReturnSeconds - The seconds before the paid outcome returns to the seller, when set.
 * @param labelsShown - Whether the labels of the language are there: their file shows with a render.
 * @returns Whether to tick.
 * @internal
 */
export function needsTheClock(phase: string, autoReturnSeconds: number | undefined, labelsShown: boolean): boolean {
  if (!labelsShown) return true;
  if (phase === 'paid') return autoReturnSeconds !== 0;
  return !STILL_PHASES.has(phase);
}
