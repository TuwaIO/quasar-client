/**
 * @file The headless checkout store: the state of one invoice's payment in the buyer's browser.
 */

import { createStore, type StoreApi } from 'zustand/vanilla';

import { type QuasarRequestIssue, QuasarSDKError } from '../core/errors';
import type { Buyer, InvoiceLocale, InvoiceStatus } from '../modules/payments/types';
import { checkoutApi } from './api';
import { browserLocalStorage } from './browserStorage';
import { checkQuotePayee, type PayeeCheck, type PayeeOptions } from './payee';
import type {
  CheckoutApi,
  CheckoutPayerProof,
  CheckoutQuote,
  CheckoutRejectedPayment,
  CheckoutStatusEvent,
  CheckoutView,
  PayerProofMessage,
  RelayAuthorized,
} from './types';

/**
 * Where the payment stands:
 *
 * - `loading`: reading the checkout.
 * - `buyer`: the buyer details come first ({@link CheckoutState.setBuyer}).
 * - `selectMethod`: choose a method, connect a wallet, confirm it with {@link CheckoutState.confirmPayer} when
 *   {@link CheckoutState.payerProof} is `required` (an EVM payment the buyer's wallet sends), tick the merchant's consent
 *   when there is one, then {@link CheckoutState.requestQuote}.
 * - `quoting`: Quasar screens the payer and locks the price.
 * - `awaitingPayment`: send `quote.instructions` from the wallet (or sign `quote.gasless`), then
 *   {@link CheckoutState.submit} or {@link CheckoutState.relay}.
 * - `submitting`: handing the transaction to Quasar.
 * - `confirming`: Quasar follows the transaction until it is final. Also while Quasar reports a payment of the
 *   invoice on its way that this store did not hand over ({@link CheckoutState.invoicePaymentOnTheWay}: the page was
 *   reopened, or Quasar found a Solana Pay transfer): the page does not offer to pay meanwhile.
 * - `unconfirmed`: Quasar could not confirm the payment (the network never returned the transaction, no receipt in
 *   time…), but it may still have gone through: the page asks the buyer to check the wallet before paying again, and
 *   offers no payment; {@link CheckoutState.payAgain} goes back to it once the buyer did. `error` says why
 *   (`payment_unconfirmed`, with the `reason`). Also where a reopened page finds the latest payment of the invoice
 *   unconfirmed or still unresolved ({@link CheckoutState.invoicePaymentUnresolved}), while the store retries
 *   handing over a transaction the wallet sent (`reason` `submit_retrying`, {@link CheckoutState.submit}), while
 *   Quasar decides about a transaction another invoice handed over first (`reason` `tx_already_used`), and for a
 *   payment the network confirmed that Quasar has not recorded yet (`reason` `settlement_failed`); for these two
 *   {@link CheckoutState.payAgain} does nothing.
 * - `paid`, `underpaid` (the buyer may top it up), `needs_review` (the merchant looks at the payment; the money is
 *   already in the merchant's wallet), `refunded`, `expired`, `cancelled`: the invoice's outcome. An invoice that
 *   expires or is cancelled while a payment is on its way (one this store handed over with `submit` or `relay`, or one
 *   Quasar reports) is not over: the payment may still arrive, and the invoice then becomes `paid` (Quasar lets a
 *   payment it learned of before `dueAt` confirm for up to 30 minutes) or `needs_review` (a late payment, or one to a
 *   cancelled invoice, that the merchant accepts or returns). The store keeps following it while {@link CheckoutState.paymentOnTheWay} or {@link CheckoutState.invoicePaymentOnTheWay} is
 *   `true`, for a limited time. An invoice in `needs_review` is followed until the merchant accepts the payment (`paid`)
 *   or returns it (`refunded`).
 * - `blocked`: AML screening refused the payer's wallet.
 * - `error`: the checkout could not be read (a wrong or retired link, the network).
 */
export type CheckoutPhase =
  | 'loading'
  | 'buyer'
  | 'selectMethod'
  | 'quoting'
  | 'awaitingPayment'
  | 'submitting'
  | 'confirming'
  | 'unconfirmed'
  | 'paid'
  | 'underpaid'
  | 'needs_review'
  | 'refunded'
  | 'expired'
  | 'cancelled'
  | 'blocked'
  | 'error';

/**
 * Why the last action failed: the Payments `code` (`payer_blocked`, `quote_required`, `invoice_expired`…), or
 * `method_required` (no method chosen), `consent_required` (the merchant's consent is not ticked),
 * `payer_proof_required` (the wallet has not confirmed the invoice yet: {@link CheckoutState.confirmPayer}; also Quasar's
 * `409` to a quote), `payer_required` (no wallet to confirm), `payer_proof_declined` (the wallet did not sign the
 * confirmation; nothing was sent), the refusals of a confirmation (`payer_proof_invalid` with `reason`
 * `message_mismatch` or `signature_invalid`, `payer_proof_unavailable` with `reason` `rpc_failed` when the network of a
 * smart wallet cannot be asked now, `payer_chain_mismatch`, `origin_required`, `rate_limited`, `too_many_payers`),
 * `payment_failed`
 * (the transaction did not go through: it reverted, was cancelled, its Solana blockhash expired…; pay again),
 * `payment_mismatch` (the transaction succeeded on chain but does not pay the invoice: a wrong amount, asset or
 * recipient, no Solana Pay reference, sent before the quote, already used; it may have moved money, so never say that
 * nothing was charged: say that it does not pay the invoice and to contact the merchant if money left the wallet; the
 * buyer may pay again once it can never pay the invoice; one that may still pay it keeps `phase` `unconfirmed`, with no
 * plain second payment), `payment_unconfirmed` (Quasar could not confirm the transaction, or has not received it yet,
 * but it may still have gone through: check the wallet before paying again; `rechecked` says whether Quasar reads it
 * again; `reason` `tx_already_used` and `settlement_failed` say more, see {@link CheckoutError.reason}),
 * `rate_limited` (too many calls in a minute, also where a proxy in front of Quasar says so with a 429 that names no
 * code: wait a minute) and `request_failed` (no answer, or one that names no code).
 */
export interface CheckoutError {
  /** Stable code. */
  code: string;
  /** What to show or log. */
  message: string;
  /** HTTP status, when the API answered. */
  status?: number;
  /** What to show in the reader's language, when the app said it: a window prefers it to its own words for the code. */
  text?: string;
  /** The fields at fault of an invalid request. */
  issues?: QuasarRequestIssue[];
  /**
   * Why Quasar refused an action, when it says (`details.reason` of the refusal: `signature_invalid` of
   * `payer_proof_invalid`, `feed_unavailable` of `price_unavailable`…). Why Quasar rejected the payment, for
   * `payment_failed`, `payment_mismatch` and `payment_unconfirmed`: a reason of
   * {@link CheckoutRejectedPayment} (`reverted`, `no_matching_transfer`, `not_found`, `timeout`…), `submit_retrying`
   * while the store retries handing over a transaction Quasar has not recorded yet ({@link CheckoutState.submit}), or
   * `submit_failed` once it gave up after an hour; left out when Quasar did not say. Two reasons of
   * `payment_unconfirmed` are about a payment that left the wallet, and the page offers no payment for them:
   * - `tx_already_used` (with `status` `409`): Quasar tracks the transaction for another invoice whose page handed it
   *   over first (anyone who saw the hash may have done so). Quasar recorded this invoice's claim on it and credits it
   *   to the invoice the wallet that sent it confirmed ({@link CheckoutState.confirmPayer}): when that is this invoice,
   *   it becomes `processing` or `paid` and the error clears; when it is not, Quasar rejects it here with
   *   `tx_already_used` (`payment_mismatch`).
   * - `settlement_failed`: the network confirmed the transaction, but Quasar has not recorded it yet. The money reached
   *   the merchant's address: the buyer contacts the merchant with the transaction hash and does not pay again; never
   *   say that it does not pay the invoice or that nothing was charged. Quasar settles it again daily for 30 days after
   *   it learned of it, while `rechecked` is set; only then may the page say so.
   *
   * `payment_mismatch` with `payer_mismatch` or `payer_unconfirmed`: the transfer came from another wallet than the
   * quoted one, or from one that never confirmed the invoice; it pays no invoice and the merchant returns it to the
   * wallet that sent it. With `reference_missing` and `unmatched`: a Solana Pay transfer without the invoice's
   * reference whose amount alone does not tie it to the invoice, an unmatched transfer on this invoice for a refund to
   * its sender.
   */
  reason?: string;
  /**
   * Set on `payment_unconfirmed` while Quasar still reads the payment again (for up to 24 hours after it learned of
   * it; a `settlement_failed` one daily for 30 days): the rejection is `rechecked`
   * ({@link CheckoutRejectedPayment.rechecked}), or there is no rejection and Quasar reports a payment that may still
   * arrive (`unresolvedPayments` above `0`). Only then may the page promise that Quasar checks the payment again. Left
   * out otherwise (`user_operation_lost`, `transaction_failed`, `submit_failed`, a `settlement_failed` past its 30 days,
   * a Quasar that does not say): Quasar never reads that payment again, so the page asks the buyer to contact the
   * merchant with the transaction hash if money left the wallet.
   */
  rechecked?: true;
  /**
   * Set on a `payment_mismatch` whose transfer is an unmatched transfer the merchant returns to the wallet that sent it
   * ({@link CheckoutRejectedPayment.unmatched}); with the reason `tx_already_used` it is at another invoice: say that
   * the transaction is tied to another invoice, never that it pays one.
   */
  unmatched?: true;
  /**
   * The other invoice Quasar names: the one a rejected transaction is credited to or recorded on as an unmatched
   * transfer, or the one a refused refund names (`details.invoice`).
   */
  otherInvoice?: string;
  /**
   * The wallet that paid the invoice first, on `payer_mismatch` (`409`) of {@link CheckoutState.requestQuote}: Quasar
   * prices the rest of an underpaid invoice only for that wallet, so the buyer pays the rest from it.
   */
  originWallet?: string;
  /**
   * The transaction the error is about, when the network has it to look at: one that reverted (`payment_failed` with
   * the reason `reverted`), one that succeeded without paying the invoice (`payment_mismatch`), and the transaction
   * whose nonce nothing explains, on `nonce_spent_unexplained` (not always the one the page handed over last). A page
   * links to it in the explorer next to what it says. Absent for a payment that never reached the network (a relay
   * operation lost, a transaction that expired or was replaced).
   */
  txKey?: string;
  /**
   * Set on `payment_unconfirmed` for a payment past the first day Quasar still reads, as a node still shows it or nothing could
   * read it: neither the promise of `rechecked` nor that Quasar stopped reading it holds.
   */
  stillRead?: true;
}

/**
 * Whether the connected wallet must confirm the invoice before it pays (a transfer is
 * credited only to an invoice it is tied to by proof):
 *
 * - `not_needed`: no method chosen, a Solana method (the quote's reference ties the transfer), or a Quasar before payer
 *   proofs.
 * - `required`: an EVM payment the buyer's wallet sends (paying the gas, or a smart wallet with or without the
 *   merchant's paymaster): {@link CheckoutState.confirmPayer} before {@link CheckoutState.requestQuote}, which refuses
 *   with `payer_proof_required` until then. Also when Quasar refused a quote with `409 payer_proof_required`.
 * - `unless_relayed`: an EVM method the gasless relay may pay. The quote comes first; paying with
 *   {@link CheckoutState.relay} needs nothing more (the signed EIP-3009 authorization confirms the wallet), while a
 *   transfer from the wallet or a paymaster payment (`quote.gasless.paymaster`) needs
 *   {@link CheckoutState.confirmPayer} before the wallet sends it: Quasar credits a transfer of an unconfirmed wallet to
 *   no invoice and the merchant returns it.
 * - `confirming`: {@link CheckoutState.confirmPayer} is under way for a wallet that confirms before the price. A
 *   wallet the relay may confirm stays `unless_relayed` meanwhile, so a prompt that never answers blocks no new price.
 * - `confirmed`: the wallet confirmed the invoice: on any EVM network for an ordinary wallet (or through the relay's
 *   authorization), on the method's network for a smart wallet. One confirmation per invoice and wallet: a new quote,
 *   another token or network needs none, also on a reopened page (`checkout.payerProofs`).
 */
export type PayerProofStatus = 'not_needed' | 'required' | 'unless_relayed' | 'confirming' | 'confirmed';

/**
 * Signs the message of a payer proof with the connected wallet: `personal_sign` (EIP-191) of `message` exactly as it
 * is, from `request.payer` (a smart wallet signs it through its own flow, ERC-1271 or ERC-6492). Rejects when the buyer
 * refuses or the wallet cannot sign.
 *
 * @param message - The EIP-4361 message to sign.
 * @param request - What Quasar answered: the message with its site, network, nonce and dates.
 * @returns The signature, as hex.
 */
export type PayerProofSigner = (message: string, request: PayerProofMessage) => Promise<string>;

/** The state and actions of {@link createCheckoutStore}. */
export interface CheckoutState {
  /** Where the payment stands. */
  phase: CheckoutPhase;
  /** What the checkout token opens; `null` until loaded. */
  checkout: CheckoutView | null;
  /** State of the invoice, as Quasar last reported it. */
  invoiceStatus: InvoiceStatus | null;
  /** The chosen payment method. */
  methodId: string | null;
  /** The connected wallet as a CAIP-10 account on the method's chain. */
  payer: string | null;
  /** Whether the buyer ticked the merchant's consent (`checkout.consent`). */
  consentGiven: boolean;
  /**
   * Whether the connected wallet must confirm the invoice before it pays, for the chosen method ({@link PayerProofStatus}).
   * Read-only: the store sets it from the method, the wallet and the confirmations Quasar and this page know of.
   */
  readonly payerProof: PayerProofStatus;
  /**
   * The wallets known to have confirmed the invoice in a way that counts for the chosen method, as CAIP-10 accounts: from
   * Quasar (`checkout.payerProofs`), this page and the locked quote. Read-only: a buyer who changed wallets can be told
   * which one needs no new signature.
   */
  readonly confirmedWallets: readonly string[];
  /** The locked quote. */
  quote: CheckoutQuote | null;
  /**
   * The check of the locked quote's payee (`checkQuotePayee`), made again for every new quote: `checking` until it
   * ends, then `verified` (the address may be shown and paid; `signed` says whether the payout record's signature was
   * checked) or `refused` with the reason. Show the address, the QR code or a wallet prompt only while it is
   * `verified` for the quote shown: a refused payee may be a swap of the merchant's address. Read-only; `null` without
   * a quote.
   */
  readonly payeeCheck: PayeeCheck | null;
  /** Language of the page and the documents still to be issued. */
  locale: InvoiceLocale | null;
  /**
   * The transaction handed to Quasar: the hash or signature passed to {@link CheckoutState.submit}, or the hash of a
   * relayed transfer when Quasar returns it. A relay Quasar answers with `sending` has none yet: read
   * {@link CheckoutState.paymentOnTheWay} to know that a payment is on its way.
   */
  txKey: string | null;
  /**
   * Whether a payment this store handed to Quasar ({@link CheckoutState.submit}, {@link CheckoutState.relay}, also a
   * relay still `sending`, without a `txKey`) is on its way: `true` from the hand-over until the payment settles
   * (the invoice becomes `paid`, `underpaid`, `needs_review`, `refunded` or `cancelled`) or ends. It ends when Quasar
   * lists it among the rejected payments (`rejectedPayments` of the status events, by its `txKey`, the hash it replaced or the
   * relay's `userOpHash`), on an `open` invoice too: with a final reason `error` is `payment_failed` (reverted,
   * cancelled…) or `payment_mismatch` (a wrong amount or recipient…: it may have moved money) and the buyer may pay
   * again; otherwise (not found, no receipt in time…) `error` is
   * `payment_unconfirmed` and `phase` `unconfirmed`. The same when the invoice goes back to `open` after `processing`.
   * On an `expired` or `cancelled` invoice it tells the page that the buyer's payment may still arrive: `false` again
   * once Quasar reports no payment of the invoice on its way, or at {@link CheckoutState.followingUntil}, when the store
   * stops following the invoice (`error` `payment_unconfirmed` then, or on a read without a payment on its way, while
   * {@link CheckoutState.invoicePaymentUnresolved} is `true`). Also `true` while Quasar decides about a transaction
   * another invoice handed over first (`error.reason` `tx_already_used`). Read-only: the store sets it.
   */
  readonly paymentOnTheWay: boolean;
  /**
   * Whether Quasar last reported a payment of the invoice on its way (`pendingPayments` above `0`), whoever handed it
   * over: another tab, the page before it was reloaded, a Solana Pay transfer Quasar found, this invoice's claim on a
   * transaction another invoice handed over first. While it is `true` on a payable invoice the phase is `confirming`,
   * not a payment; on an `expired` or `cancelled` invoice the payment may still arrive, and the store follows it as it
   * follows {@link CheckoutState.paymentOnTheWay}. `false` with a Quasar that does not report it, and once the store
   * stops following an expired or cancelled invoice. Read-only: the store sets it.
   */
  readonly invoicePaymentOnTheWay: boolean;
  /**
   * Until when the invoice waits for a payment Quasar learned of before `dueAt` (`dueAt` plus 30 minutes), while one is
   * on its way; `null` otherwise or with a Quasar that does not report it. The page can say from it, not from the
   * browser's clock, that the payment was sent in time. Read-only: the store sets it.
   */
  readonly paymentCountsUntil: string | null;
  /**
   * Whether Quasar last reported a payment of the invoice that may still arrive (`unresolvedPayments` above `0`, with
   * no time limit: also one stuck past the 25 minutes `pendingPayments` counts, and one whose tracker lost sight of it,
   * which Quasar reads again for 24 hours); with a Quasar that does not report it, `pendingPayments` above `0`. While it
   * is `true` the page never says that nothing was charged, and a reopened page that finds no payment on its way starts
   * in `unconfirmed` (or `expired` with `payment_unconfirmed`). Read-only: the store sets it.
   */
  readonly invoicePaymentUnresolved: boolean;
  /**
   * Whether the payment this store handed over counts as sent before `dueAt`, as Quasar says (one of its keys is in
   * `onTimeTxKeys`): `true` once Quasar lists it, `false` while Quasar lists the payments sent in time without it (one
   * handed over after `dueAt`, which Quasar counts as late), `null` before Quasar reported it, with a Quasar that does
   * not report it, or without a payment of this page. Use it, not the browser clock. Reset by the next hand-over.
   * Read-only: the store sets it.
   */
  readonly paymentSentInTime: boolean | null;
  /**
   * Until when this page follows an `expired` or `cancelled` invoice for a payment on its way (ISO 8601), `null` when it
   * does not (an invoice that can still be paid is followed with no limit). An expired invoice is followed until 35
   * minutes past the later of `dueAt` and the latest hand-over of this page (Quasar waits 30 minutes past `dueAt` at
   * most for a payment it learned of before it, and settles a later one in minutes); when the page found the payment on
   * its way instead (a reload, another tab), the time it found it counts as the hand-over; an hour after the store found
   * the invoice expired when it has no `dueAt`. A cancelled invoice is followed until 35 minutes after the later of when
   * the store found it cancelled and the latest hand-over. A later hand-over moves it on. Past it the page shows nothing
   * more without a reload, so say "this page follows the payment until {time}", never that it shows the outcome
   * whenever it comes; a reloaded page reads the outcome. Read-only: the store sets it.
   */
  readonly followingUntil: string | null;
  /** The payment's transaction, once Quasar has one. */
  txHash: string | null;
  /** Why the last action failed; cleared by the next one. */
  error: CheckoutError | null;
  /**
   * How far this machine's clock is ahead of Quasar's, in milliseconds, as measured on the last price locked here or found
   * by {@link CheckoutState.load}; `0` until then and within a few seconds. Countdowns subtract it: a wrong clock must not
   * end a price at once or keep an ended one live.
   */
  clockSkewMs: number;
  /** The receipt PDF of a paid invoice (a plain `GET`, for a link); `null` before. */
  receiptUrl: string | null;
  /**
   * The checkout's ERC-7677 paymaster URL when the quote can be paid without gas: `wallet_sendCalls` sends the sponsored
   * calls through it (`gasless.paymaster`), and the page's one-time account the call Quasar authorized
   * (`gasless.relay`, {@link CheckoutState.relayFromPage}); `null` otherwise.
   */
  paymasterUrl: string | null;
  /** The merchant's logo (PNG or JPEG, a plain `GET` for an `<img>`); `null` when the merchant has none. */
  logoUrl: string | null;
  /**
   * Reads the checkout (`GET`) and, while the invoice can change, follows it (server-sent events, else a read every
   * `pollMs`). An event that brings an outcome (underpaid, needs review, paid, refunded, expired, cancelled) updates
   * `checkout.invoice.amountPaid` at once and reads the checkout again for the rest (`review`, the refund, the invoice
   * that replaced it). A checkout whose invoice has a payment on its way (a reloaded or reopened page)
   * starts in `confirming`, not at the payment, and the store follows that payment as its own. One whose latest
   * payment Quasar could not confirm (its latest rejection is not `final`), or that has a payment that may still arrive
   * ({@link CheckoutState.invoicePaymentUnresolved}) with none on its way, starts in `unconfirmed` (`expired` stays
   * `expired`) with `error` `payment_unconfirmed`; one whose latest transaction does not pay the invoice starts with
   * `error` `payment_mismatch` (in `unconfirmed`, with no plain payment, when the rejection is not `final`). A latest
   * rejection that Quasar reads again (`not_found`, `timeout`, `replaced`) no longer counts once Quasar reports no
   * payment that may still arrive (`unresolvedPayments` `0`): Quasar resolved it. Hand-overs this tab kept
   * ({@link CheckoutState.submit}) that Quasar does not list yet are handed over again at once. It stops at a final
   * state, except `expired` and `cancelled` while {@link CheckoutState.paymentOnTheWay} or
   * {@link CheckoutState.invoicePaymentOnTheWay}: it keeps the event stream while Quasar keeps it open for that payment, and
   * otherwise closes it and reads the checkout every 20 seconds (or every `pollMs`, when longer), until the payment
   * ends the invoice (`paid`, `needs_review`), fails, Quasar reports no payment on its way,
   * {@link CheckoutState.followingUntil} comes, or `destroy` is called. A cancelled invoice with a payment that may still arrive
   * and none on its way opens with `error` `payment_unconfirmed`, like an expired one. It never expires the invoice by
   * the clock: past `dueAt`, a confirming payment stays `confirming` until Quasar reports the outcome. Sets `phase`
   * `error` when the link is wrong or retired.
   *
   * @returns Resolves when the checkout is read.
   */
  load: () => Promise<void>;
  /**
   * Chooses a payment method; a quote for another method is dropped.
   *
   * @param methodId - One of `checkout.methods`.
   * @param options - `keepError`: the page chose it, not the buyer, so what it says about a payment that left the wallet
   * stays.
   */
  selectMethod: (methodId: string, options?: { keepError?: boolean }) => void;
  /**
   * Sets the connected wallet; a quote locked to another wallet is dropped.
   *
   * @param payer - CAIP-10 account (`eip155:8453:0x…`, `solana:<genesis hash>:<address>`), or `null` for a Solana Pay
   *   QR payment from another device.
   */
  setPayer: (payer: string | null) => void;
  /** Forgets the last error: the buyer left what it was about. */
  clearError: () => void;
  /**
   * Ticks or clears the merchant's consent (`checkout.consent`): a required one must be ticked before
   * {@link CheckoutState.requestQuote}, which sends it with the quote.
   *
   * @param given - Whether the buyer ticked it.
   */
  setConsentGiven: (given: boolean) => void;
  /**
   * Forgets the locked quote and goes back to choosing a method ("Back to methods"), also for a Solana Pay QR quote
   * that no other action drops; from the quote of a rest it goes back to the `underpaid` outcome. Nothing changes once
   * the payment is on its way (`submitting`, `confirming`) or done. Quasar keeps the lock until it ends: a payment of the
   * old quote that still arrives is credited.
   */
  releaseQuote: () => void;
  /**
   * Screens the payer and locks the price (`POST quote`).
   *
   * @returns The quote, or `null` with `error` set (`phase` `blocked` when AML refuses the wallet, `buyer` when the
   *   details come first; `consent_required`, without a request, when a required consent is not ticked;
   *   `payer_proof_required`, without a request while {@link CheckoutState.payerProof} is `required`, and from Quasar
   *   for a wallet it wants confirmed first, `phase` back at `selectMethod`). On an underpaid invoice it prices the
   *   rest ({@link CheckoutQuote.amountDue}) at the rate of the first quote, with no consent asked again, and refuses
   *   with `409`, back at `underpaid`: `payer_mismatch` and {@link CheckoutError.originWallet} (the rest is paid from the
   *   wallet that paid first) or `rest_method_mismatch` (in the method that paid first).
   */
  requestQuote: () => Promise<CheckoutQuote | null>;
  /**
   * Confirms that the connected wallet pays this invoice: asks Quasar for the exact message
   * (`POST payer-proof/message`), has `sign` sign it with the wallet (a free signature that moves no funds), and sends
   * the signature (`POST payer-proof`), which Quasar checks (an ordinary wallet's by recovery, a smart wallet's through
   * its contract) and records for the invoice. Call it right after the wallet and the method are chosen, while
   * {@link CheckoutState.payerProof} is `required`, and before a transfer or a paymaster payment while it is
   * `unless_relayed`. A wallet confirms an invoice once: a wallet Quasar or this page already knows as confirmed asks
   * for no signature (also one Quasar answers `proven` for, confirmed from another tab), and a method that needs none
   * (`not_needed`) answers `true` at once. The page stays in its phase meanwhile ({@link CheckoutState.payerProof} is
   * `confirming` for the wallet being asked before the price, never for another one or an `unless_relayed` one). A new call replaces a confirmation under way, so a
   * prompt the buyer closed that never answers blocks nothing: call it again to try again. The replaced attempt's late
   * answer only records the wallet's proof (no `error`, no phase change). Side effect: a wallet prompt through `sign`.
   *
   * @param sign - Signs the message with the wallet ({@link PayerProofSigner}).
   * @returns Whether the wallet confirmed the invoice; {@link CheckoutState.payerProof} is then `confirmed`. `false`
   *   for a replaced attempt that did not confirm it (nothing changes), and with `error` set: `payer_required` (no wallet),
   *   `request_failed` (an `api` without the payer proof calls), `payer_proof_declined` (`sign` rejected: the buyer
   *   refused, or the wallet cannot sign messages), or Quasar's refusal (`payer_proof_invalid`, `payer_proof_unavailable`,
   *   `payer_chain_mismatch`, `origin_required`, `rate_limited`, `too_many_payers`, `invoice_not_payable`;
   *   `payer_not_expected` sets `phase` `blocked`, `invoice_expired` `expired`).
   */
  confirmPayer: (sign: PayerProofSigner) => Promise<boolean>;
  /**
   * The buyer closed the wallet's window of the confirmation: the request stays open in the wallet, and a signature it
   * gives later still counts, while a refusal it gives later changes nothing on the page, wherever the buyer went.
   */
  abandonConfirmation: () => void;
  /**
   * Sends the buyer details the checkout collects (`POST buyer`); the invoice document follows with them within a second
   * or two.
   *
   * @param buyer - The details, without `externalId`: your own ID of the buyer is set by your server only.
   * @param options - `company: true` for an invoice for a company: it needs a name, an address line and a country, and
   *   outside the United States and its territories a tax ID (an older Quasar asks for one there too).
   * @returns Whether they were taken.
   */
  setBuyer: (buyer: Omit<Buyer, 'externalId'>, options?: { company?: boolean }) => Promise<boolean>;
  /**
   * Changes the language of the page and of the documents still to be issued (`POST locale`).
   *
   * @param locale - The language.
   * @returns Whether it was saved.
   */
  setLocale: (locale: InvoiceLocale) => Promise<boolean>;
  /**
   * Hands Quasar the transaction the wallet sent (`POST submit`). For an EIP-5792 batch, pass the hash of its
   * transaction (from `wallet_getCallsStatus`), not the batch ID.
   *
   * The wallet has already sent the transaction, so a hand-over that gets no answer (the network, HTTP 408, 429 or
   * 5xx, `too_many_pending`, or a 4xx that names no code, which is of a proxy before Quasar) is not a failed payment: `txKey` keeps the transaction, `phase` is `unconfirmed` with
   * `error` `payment_unconfirmed` (`reason` `submit_retrying`), and the store hands it over again after 2, 4, 8, 16
   * and then every 30 seconds (Quasar records a transaction once per `txKey`), for up to an hour or until `destroy`;
   * after the hour `error.reason` is `submit_failed` (Quasar never recorded it: the buyer contacts the merchant with
   * the transaction hash if money left the wallet). Once Quasar has recorded it, the store follows it as below;
   * recorded while the invoice is already `paid`, `needs_review` or `refunded`, it leaves the phase as it is (Quasar
   * records it for the merchant) and the store reads the checkout once more; recorded while it is `expired` or
   * `cancelled`, the phase stays
   * and the store follows the payment until Quasar records it for review (or pays the expired invoice in its grace).
   *
   * Quasar answers `409 tx_already_used` when it tracks the transaction for another invoice whose page handed it over
   * first (EVM invoices share the merchant's address, so anyone who saw the hash may have done so). That is not a
   * refusal of the payment: Quasar records this invoice's claim and credits the transaction to the invoice whose quoted
   * wallet sent it. The store follows it as its payment, with `phase` `unconfirmed` (the outcome's on an expired or
   * cancelled invoice) and `error` `payment_unconfirmed` with `reason` `tx_already_used`, and offers no payment
   * ({@link CheckoutState.payAgain} does nothing) until Quasar decides. It is not handed over again. Any other refusal
   * (4xx) is not retried either.
   *
   * A refusal that says nothing of the transaction (`checkout_not_found`, `origin_not_allowed`, `payments_disabled`,
   * `sender_required`, `quote_required`) does not drop it: `phase` is `unconfirmed` with `error.reason` `submit_failed`,
   * no second payment is offered, and the next {@link CheckoutState.load} hands it over again.
   *
   * Until Quasar has recorded or refused it, the hand-over is kept in the browser's `localStorage`
   * ({@link CheckoutStoreOptions.handOverStorage}), so a page closed or reloaded meanwhile hands it over again on the
   * next {@link CheckoutState.load} of the same checkout, in any tab of the browser, for 30 days.
   *
   * @param params - `txKey`: transaction hash or Solana signature; `from`: the wallet that sent it (CAIP-10). Pass it
   *   whenever you know it: the price in force may have no payer any more, and Quasar then refuses a transaction that
   *   names none (`sender_required`); `connectorType`: the wallet connector, for the record; `methodId`: the method the transaction was sent
   *   with; `replaces`: the earlier `txKey` on this invoice that the wallet replaced (sped up or cancelled).
   * @returns Whether Quasar recorded it; `phase` is then `confirming` (`expired` or `cancelled` when the invoice expired
   *   or was cancelled meanwhile: Quasar still records the transaction, as a late payment to review) and
   *   {@link CheckoutState.paymentOnTheWay} `true`. `false` while the hand-over is retried, after a refusal, and for
   *   `tx_already_used` (followed all the same).
   */
  submit: (params: {
    txKey: string;
    from?: string;
    connectorType?: string;
    methodId?: string;
    replaces?: string;
  }) => Promise<boolean>;
  /**
   * Sends the payer's signature of `quote.gasless.relay.typedData` (`POST relay`): Quasar sends the transfer and the
   * merchant pays the gas.
   *
   * @param signature - The 65-byte EIP-712 signature.
   * @returns Whether it was relayed; `phase` is then `confirming` and {@link CheckoutState.paymentOnTheWay} `true`.
   *   `txKey` is the transfer's hash when Quasar returns it, `null` while the relay is still `sending`. With no answer,
   *   or a failure of Quasar's own (5xx), the transfer may have been sent: `phase` is `unconfirmed`. A refusal goes back
   *   to the payment.
   */
  relay: (signature: string) => Promise<boolean>;
  /**
   * Pays the quote without gas from the page's one-time account, and Quasar signs nothing for it: Quasar takes the
   * payer's signature of `quote.gasless.relay.typedData` (`POST relay/authorize`) and answers the one call to make;
   * `send` makes it from a one-time account the merchant's paymaster sponsors (through
   * {@link CheckoutState.paymasterUrl}) and answers the hash of its user operation, which the checkout then follows. Asked again before anything was sent,
   * Quasar answers the same call. An engine without the route (a 404 with no Payments code) relays the signature
   * itself ({@link CheckoutState.relay}).
   *
   * @param signature - The EIP-712 signature: 65 bytes from a wallet's own key, longer from a deployed smart wallet
   *   (ERC-1271).
   * @param send - Sends the call from a one-time account and resolves with the user operation's hash. It throws only when
   *   nothing was sent: with the answer to the send lost, it resolves with the hash of the operation it sent, or the
   *   page would offer a second payment while the first is on its way.
   * @returns Whether it was sent; `phase` is then `confirming`. When Quasar refuses the signature or gives no answer,
   *   `error` says so and the page is back at the payment: nothing was sent, and the same signature may be handed over
   *   again. An error of `send` is thrown, with the phase as it was.
   */
  relayFromPage: (signature: string, send: (authorized: RelayAuthorized) => Promise<string>) => Promise<boolean>;
  /**
   * Goes back to the payment from `unconfirmed`, once the buyer checked that the payment did not leave the wallet:
   * `awaitingPayment` while the locked quote is valid, `underpaid` for the rest of an underpaid invoice, otherwise
   * `selectMethod` (the expired quote is dropped); the outcome of an invoice that no longer takes a payment. Nothing
   * changes in another phase, nor while `error.reason` is `tx_already_used` or `settlement_failed`: that payment left
   * the wallet and may still pay the invoice.
   */
  payAgain: () => void;
  /** Stops following the invoice (closes the event stream or the reads). Call it when the page goes away. */
  destroy: () => void;
}

/** The part of the browser's `EventSource` the store uses. */
export interface EventSourceLike {
  /** `2` once closed for good. */
  readyState: number;
  /** Called on a failure; the browser reconnects unless `readyState` is `2`. */
  onerror: ((event: unknown) => void) | null;
  /** Listens to named events. */
  addEventListener: (type: string, listener: (event: { data: string }) => void) => void;
  /** Closes the stream. */
  close: () => void;
}

/** A constructor of {@link EventSourceLike}, such as the browser's `EventSource`. */
export type EventSourceConstructor = new (url: string) => EventSourceLike;

/** Options of {@link createCheckoutStore}. */
export interface CheckoutStoreOptions {
  /** The checkout token of the invoice (from its `checkoutToken` or the end of its `payUrl`). */
  token: string;
  /** The Quasar API. Defaults to Quasar Cloud (`BASE_API_URL`), also when it is empty. */
  baseUrl?: string;
  /** How often to read the invoice when there is no event stream, in milliseconds. Defaults to `5000`. */
  pollMs?: number;
  /**
   * The `EventSource` to follow the invoice with. Defaults to the global one; `null` reads the invoice every `pollMs`
   * instead.
   */
  EventSource?: EventSourceConstructor | null;
  /**
   * The calls to make instead of the HTTP ones of `token` and `baseUrl`, for tests and simulations (the TUWA docs
   * Playground). With your own calls, pass `EventSource: null` too, or the store opens `api.url('events')`.
   */
  api?: CheckoutApi;
  /**
   * Where the store keeps the hand-overs of transactions the wallet sent that Quasar has not recorded yet
   * ({@link CheckoutState.submit}), so that the next {@link CheckoutState.load} of the same checkout hands them over
   * again. Defaults to the browser's `localStorage` (every tab of the browser: the link opened again in a new tab still
   * hands over a transaction the closed one sent), or none with your own `api`; `null` keeps nothing. The entry is
   * `quasar-sdk:checkoutHandOvers:<hash>` ({@link checkoutHandOverKey}, a truncated SHA-256 digest of the token so
   * enumerating storage never reveals the raw checkout token): a JSON array of `{ txKey, from?, connectorType?, methodId?, at }` (the
   * transaction, the sending wallet, the wallet connector and the payment method as passed to `submit`, and when the
   * store first got it, in milliseconds since 1970), removed once Quasar has recorded or refused it. A hand-over kept for 30
   * days is dropped on the next `load` without being handed over. Failures of the storage are ignored.
   */
  handOverStorage?: CheckoutHandOverStorage | null;
  /**
   * How the payee of each quote is checked before the page shows its address ({@link CheckoutState.payeeCheck}): the
   * verifier of the payout record's signature (the chain adapters of `@tuwaio/nova-payments` give one) and the
   * merchant's own receiving addresses. The places of the address are checked even without them.
   */
  payee?: PayeeOptions;
}

/**
 * The part of the browser's `Storage` the checkout and refund stores keep their hand-overs in (by default
 * `localStorage`).
 */
export interface CheckoutHandOverStorage {
  /** Reads an entry; `null` when there is none. */
  getItem: (key: string) => string | null;
  /** Writes an entry. */
  setItem: (key: string, value: string) => void;
  /** Removes an entry. */
  removeItem: (key: string) => void;
}

/** The store {@link createCheckoutStore} returns: a vanilla Zustand store (use it with `useStore` of `zustand`). */
export type CheckoutStore = StoreApi<CheckoutState>;

/** A change of the state, the read-only fields too: the store sets them. */
type StateChange = { -readonly [Key in keyof CheckoutState]?: CheckoutState[Key] };

/** Invoice states after which the page has nothing to follow. */
const FINAL: ReadonlySet<string> = new Set(['paid', 'expired', 'cancelled', 'refunded', 'partially_refunded']);

/**
 * The state of a payment the merchant has yet to accept (`paid`) or return (`refunded`), in minutes or in days: the page
 * follows the invoice until then. It ended there, and went on saying that the seller checks a payment accepted long ago.
 */
const UNDER_REVIEW = 'needs_review';

/** Invoice states in which a payment has settled: it is no longer on its way. */
const SETTLED: ReadonlySet<string> = new Set(['paid', 'needs_review', 'refunded', 'partially_refunded']);

/** Invoice states in which a payment on its way may still fail. */
const UNSETTLED: ReadonlySet<string> = new Set(['open', 'processing', 'underpaid', 'expired', 'cancelled']);

/**
 * Invoice states that no longer take a payment, while a payment on its way still reaches the merchant: Quasar records
 * it for the merchant to review (`needs_review`), or pays an expired invoice with it within its grace (`paid`).
 */
const CLOSED: ReadonlySet<string> = new Set(['expired', 'cancelled']);

/** Invoice states in which the buyer may still pay. */
const PAYABLE: ReadonlySet<string> = new Set(['open', 'processing', 'underpaid']);

/** Phases in which the page offers to pay: a payment of the invoice on its way replaces them with `confirming`. */
const OFFERING: ReadonlySet<CheckoutPhase> = new Set([
  'loading',
  'selectMethod',
  'awaitingPayment',
  'underpaid',
  'unconfirmed',
]);

/** How long Quasar counts a tracked transaction as on its way after recording it (its tracking ceiling). */
const TRACKING_CEILING_MS = 25 * 60_000;

/** How long Quasar waits past `dueAt` for a payment it learned of before it, plus a margin for the last reads. */
const LATE_FOLLOW_MS = 35 * 60_000;

/**
 * How long the store follows a cancelled invoice for a payment on its way, from when it found the invoice cancelled:
 * Quasar counts a tracked transaction as on its way for 25 minutes, a later one settles in minutes.
 */
const CANCELLED_FOLLOW_MS = 35 * 60_000;

/** How long the store follows an expired invoice without a `dueAt` for a payment on its way. */
const LATE_FOLLOW_WITHOUT_DUE_MS = 60 * 60_000;

/** How often the store reads an expired invoice whose payment is on its way, or one under review, at least. */
const LATE_POLL_MS = 20_000;

/** How long after a stream closed for good the store tries one again. */
const STREAM_RETRY_MS = 3 * 60_000;

/** With no message for this long the stream is taken for dead: Quasar sends a `ping` every 15 seconds. */
const STREAM_SILENCE_MS = 45_000;

/** A skew up to this is the way of the answer, not the machine's clock. */
const CLOCK_SKEW_IGNORED_MS = 10_000;

/**
 * What Quasar's answer tells of this machine's clock.
 *
 * @param answeredAt - Quasar's time of the answer (ISO 8601); none from an engine that does not say it.
 * @returns How far this clock is ahead, `0` within the way of the answer, or `undefined` when the answer does not tell.
 */
const clockSkewOf = (answeredAt: string | null | undefined): number | undefined => {
  const skew = Date.now() - Date.parse(answeredAt ?? '');
  if (!Number.isFinite(skew)) return undefined;
  return Math.abs(skew) > CLOCK_SKEW_IGNORED_MS ? skew : 0;
};

/** Whether two expiries are of one price lock, however they are written. */
const samePriceLock = (left: string | null, right: string | null) =>
  left === right || Date.parse(left ?? '') === Date.parse(right ?? '');

/** Phases that wait for an answer, which end with it. */
const UNDER_WAY: ReadonlySet<CheckoutPhase> = new Set(['quoting', 'submitting']);

/**
 * Refusals that say the page asks the buyer by an old copy of the checkout, which is then read again. Of the buyer's
 * details, or of a price for want of them: the invoice has them or asks for them no longer, or it asks for more. Of a
 * payment method: the checkout no longer offers it, nor perhaps others that need the same network, so the buyer who is
 * sent to another one chooses among those it offers now.
 */
const ASKED_BY_AN_OLD_COPY: ReadonlySet<string> = new Set([
  'document_issued',
  'buyer_not_requested',
  'buyer_incomplete',
  'buyer_required',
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

/** Refusals that say nothing of the transaction: the link was replaced, the origin or Payments are off. It may have paid. */
const NOT_ABOUT_THE_TRANSACTION: ReadonlySet<string> = new Set([
  'checkout_not_found',
  'origin_not_allowed',
  'payments_disabled',
]);

/** Refusals of a hand-over for want of something beside its hash: the sending wallet, or a price of the invoice. */
const MORE_THAN_THE_HASH: ReadonlySet<string> = new Set(['sender_required', 'quote_required']);

/**
 * Rejection reasons of a transaction that succeeded on chain without paying the invoice: it may have moved money. Read
 * when Quasar lists the reason without `movedMoney` (it marks the same reasons).
 */
const MOVED_MONEY_REASONS: ReadonlySet<string> = new Set([
  'nonce_spent_unexplained',
  'no_matching_transfer',
  'reference_missing',
  'too_early',
  'tx_already_used',
  'payer_mismatch',
  'payer_unconfirmed',
  'already_paid',
  'quote_changed',
  'too_many_parts',
  'too_many_transfers',
  'below_minimum',
  'native_from_contract_unverifiable',
  'invoice_not_payable',
  'settlement_failed',
]);

/**
 * The rejection of a payment the network confirmed whose settlement keeps failing: the money is on the merchant's
 * address, Quasar settles it again daily (for 30 days, while it marks the rejection `rechecked`). Not "does not pay the
 * invoice", and never a second payment.
 */
const SETTLEMENT_FAILED = 'settlement_failed';
/**
 * A payment whose nonce went to a transaction Quasar could not find, a day after it learned of it: money may have left the
 * wallet in that one, so the page offers no second payment, and the buyer can name it.
 */
const NONCE_SPENT = 'nonce_spent_unexplained';

/**
 * The refusal of `/submit` for a transaction Quasar tracks for another invoice of the app (its hash was handed over
 * there first), and the `reason` of the store's error then: Quasar records this invoice's claim and credits the
 * transaction to the invoice the wallet that sent it confirmed.
 */
const TAKEN_ELSEWHERE = 'tx_already_used';
/** The reason of a transaction the invoice refused because it takes no more of them. */
const INVOICE_FULL = 'too_many_payments';
/** When a transaction refused for that is handed over again while the page stays open. */
const REFUSED_OFFERED_AGAIN_MS = [60_000, 5 * 60_000, 15 * 60_000];

/**
 * Rejection reasons of a payment whose tracker lost sight of it, which Quasar reads again for 24 hours: once Quasar
 * reports no payment that may still arrive, such a rejection was resolved (verified, or closed for good).
 */
const RE_READ_REASONS: ReadonlySet<string> = new Set(['timeout', 'not_found', 'replaced', 'nonce_spent']);

/** Prefix of the `localStorage` entry of the hand-overs Quasar has not recorded yet, keyed by a hash of the checkout token. */
const HAND_OVERS_KEY = 'quasar-sdk:checkoutHandOvers:';

const SHA256_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98,
  0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
  0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8,
  0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819,
  0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
  0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7,
  0xc67178f2,
];

/** Synchronous FIPS 180-4 SHA-256 over UTF-8 bytes so storage keys are derived before requests leave in any runtime. */
function sha256Hex(text: string): string {
  const bytes = new TextEncoder().encode(text);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;
  const w = new Int32Array(64);

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getInt32(offset + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const s0 = ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^ ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^ (w[i - 15] >>> 3);
      const s1 = ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^ ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
    }
    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;
    for (let i = 0; i < 64; i++) {
      const s1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + s1 + ch + SHA256_K[i] + w[i]) | 0;
      const s0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (s0 + maj) | 0;
      h = g;
      g = f;
      f = e;
      e = (d + t1) | 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) | 0;
    }
    h0 = (h0 + a) | 0;
    h1 = (h1 + b) | 0;
    h2 = (h2 + c) | 0;
    h3 = (h3 + d) | 0;
    h4 = (h4 + e) | 0;
    h5 = (h5 + f) | 0;
    h6 = (h6 + g) | 0;
    h7 = (h7 + h) | 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7].map((word) => (word >>> 0).toString(16).padStart(8, '0')).join('');
}

/**
 * Derives the `localStorage` key for a checkout's pending hand-overs from a truncated domain-separated SHA-256 hash of
 * the token so enumerating browser storage never exposes the raw checkout capability token.
 *
 * @param token - The checkout token.
 * @returns The deterministic storage key (`quasar-sdk:checkoutHandOvers:<32 hex chars>`).
 */
export function checkoutHandOverKey(token: string): string {
  return `${HAND_OVERS_KEY}${sha256Hex(`${HAND_OVERS_KEY}${token}`).slice(0, 32)}`;
}

/**
 * How long a hand-over stays kept for the next {@link CheckoutState.load}: Quasar records a transaction whenever it comes,
 * but the browser keeps nothing for good of a checkout never opened again.
 */
const HAND_OVER_KEPT_MS = 30 * 24 * 60 * 60_000;

/** A hand-over kept in the browser until Quasar has recorded or refused it ({@link CheckoutStoreOptions.handOverStorage}). */
interface KeptHandOver {
  txKey: string;
  from?: string;
  connectorType?: string;
  methodId?: string;
  replaces?: string;
  at: number;
}

/**
 * Rejection reasons of a transfer from a wallet that did not confirm the invoice. Quasar records such a transfer as an
 * unmatched transfer of its own (`unmatched`), which the merchant returns to the wallet that sent it, and the invoice
 * stays as it was; a rejection without `unmatched` promises no refund.
 */
const REFUND_ONLY_REASONS: ReadonlySet<string> = new Set(['payer_mismatch', 'payer_unconfirmed']);
/**
 * A Solana Pay transfer without the invoice's reference whose amount does not tie it to the invoice either: some wallets
 * drop the reference. With `unmatched` Quasar records it on this invoice for a refund to its sender, so the text must
 * not send the buyer to another invoice.
 */
const REFERENCE_MISSING = 'reference_missing';
/** A payment sent or charged under an earlier price of the invoice: an unmatched transfer, the invoice still open. */
const CHARGE_AFTER_REQUOTE = 'quote_changed';

/** Kinds of payer proof that count on every EVM network: the key behind the address signs for it everywhere. */
const ANY_NETWORK_PROOFS: ReadonlySet<string> = new Set(['eoa', 'authorization']);

/** A wallet's confirmation as the store matches it: Quasar's, or one this page got (`kind` unknown: its network only). */
type KnownProof = Pick<CheckoutPayerProof, 'payer' | 'chainId'> & { kind?: CheckoutPayerProof['kind'] };

/** A CAIP-10 account's network and address (an EVM address in lower case); `null` when it is none. */
function accountOf(account: string): { namespace: string; chainId: string; address: string } | null {
  const [namespace, reference, address, ...rest] = account.split(':');
  if (!namespace || !reference || !address || rest.length > 0) return null;
  return {
    namespace,
    chainId: `${namespace}:${reference}`,
    address: namespace === 'eip155' ? address.toLowerCase() : address,
  };
}

/**
 * Whether `payer` confirmed the invoice for a payment from its network: an ordinary wallet's confirmation (or a relay's
 * authorization) counts on every EVM network, a smart wallet's (or one of unknown kind) only on its own.
 */
/** Why the store says `payer_proof_declined`. */
const PROOF_DECLINED =
  'The wallet did not sign the confirmation. It is free and moves no funds: sign it to pay from this wallet, or choose another wallet or method.';

/** Refusals of one wallet, besides those of its confirmation: they say nothing about another wallet. */
const REFUSALS_OF_WALLET: ReadonlySet<string> = new Set([
  'payer_chain_mismatch',
  'too_many_payers',
  'native_from_contract',
  'payer_blocked',
  'payer_not_expected',
  'payer_is_recipient',
]);

/** Whether an error is about the wallet it was given to: another wallet starts clean. */
function isRefusalOfWallet(error: CheckoutError | null): boolean {
  const code: string | undefined = error?.code;
  return code !== undefined && (code.startsWith('payer_proof_') || REFUSALS_OF_WALLET.has(code));
}

function confirmedBy(proofs: readonly KnownProof[], payer: string): boolean {
  const wallet = accountOf(payer);
  if (!wallet) return false;
  return proofs.some((proof) => {
    const known = accountOf(proof.payer);
    if (!known || known.namespace !== wallet.namespace || known.address !== wallet.address) return false;
    return (proof.kind && ANY_NETWORK_PROOFS.has(proof.kind)) || proof.chainId === wallet.chainId;
  });
}

/** Pauses between the hand-overs of a transaction Quasar has not recorded yet, in milliseconds; the last repeats. */
const SUBMIT_RETRY_MS = [2_000, 4_000, 8_000, 16_000, 30_000];

/** How long the store retries handing over a transaction the wallet sent. */
const SUBMIT_RETRY_FOR_MS = 60 * 60_000;

/** Payments refusals that do not refuse the transaction: Quasar may record it on a later hand-over. */
const RETRYABLE_REFUSALS: ReadonlySet<string> = new Set(['too_many_pending']);

/** Whether `/submit` refused the transaction because Quasar tracks it for another invoice of the app. */
const tooManyPayments = (error: unknown) => error instanceof QuasarSDKError && error.code === 'too_many_payments';
const takenElsewhere = (error: unknown) => error instanceof QuasarSDKError && error.code === TAKEN_ELSEWHERE;

/** Whether a failed hand-over got no answer about the transaction (the network, a busy or failing server). */
function retryable(error: unknown): boolean {
  if (!(error instanceof QuasarSDKError)) return true;
  // Every refusal of Quasar names its code. A bare 404 or 403 is of a proxy before it, which answers by itself while the
  // engine restarts: taken for a refusal, it dropped the hash of a payment that had left the wallet
  if (!error.code || RETRYABLE_REFUSALS.has(error.code)) return true;
  const { status } = error;
  return status === undefined || status === 408 || status === 429 || status >= 500;
}

/**
 * Whether a failed request leaves open what the server did with it: it gave no answer, or failed by itself. A refusal,
 * a limit of requests among them, says that it did nothing.
 */
function leftOpen(error: unknown): boolean {
  const status = error instanceof QuasarSDKError ? error.status : undefined;
  return status === undefined || status === 408 || status >= 500;
}

/** A payment key as Quasar lists it: EVM hashes in lower case, Solana signatures as they are. */
const keyOf = (key: string) => (key.startsWith('0x') || key.startsWith('0X') ? key.toLowerCase() : key);

/** A failed payment as the store matches it: every key it may be known by, why it failed, whether it is final. */
interface Rejection {
  keys: string[];
  reason?: string;
  final: boolean;
  movedMoney?: boolean;
  rechecked?: boolean;
  unmatched?: boolean;
  otherInvoice?: string;
}

/** The failed payments a status lists; `null` when Quasar does not report them. */
function rejectionsOf(signals: Pick<CheckoutStatusEvent, 'rejectedTxKeys' | 'rejectedPayments'>): Rejection[] | null {
  if (signals.rejectedPayments) {
    return signals.rejectedPayments.map(
      ({
        txKey,
        original,
        userOpHash,
        reason,
        final,
        movedMoney,
        rechecked,
        unmatched,
        otherInvoice,
      }: CheckoutRejectedPayment) => ({
        keys: [txKey, original, userOpHash].filter((key): key is string => Boolean(key)).map(keyOf),
        reason,
        final,
        movedMoney: movedMoney === true || MOVED_MONEY_REASONS.has(reason),
        rechecked: rechecked === true,
        unmatched: unmatched === true,
        ...(typeof otherInvoice === 'string' ? { otherInvoice } : {}),
      }),
    );
  }
  // A Quasar before rejection reasons: every rejection ends the payment, as it did then
  return signals.rejectedTxKeys?.map((key) => ({ keys: [keyOf(key)], final: true })) ?? null;
}

/** What the check of a quote's payee reads: a quote equal in all of it gets the same verdict. */
const payeeKeyOf = (quote: CheckoutQuote) =>
  JSON.stringify([
    quote.payer ?? null,
    quote.amountToSend ?? null,
    quote.decimals ?? null,
    quote.symbol ?? null,
    quote.instructions,
    quote.gasless ?? null,
    quote.payee === undefined ? 'legacy' : quote.payee,
    // Include invoiceAddress so adding or changing a stealth-address proof always triggers re-verification
    quote.invoiceAddress === undefined ? 'legacy' : quote.invoiceAddress,
  ]);

/** Whether a locked quote can still be paid. */
const quoteValid = (quote: CheckoutQuote | null, now: number): quote is CheckoutQuote =>
  quote !== null && !(Date.parse(quote.expiresAt ?? '') <= now);

/**
 * The outcomes whose details an event does not carry: why a payment waits (`review`), the refund, the invoice that
 * replaced a cancelled one. The checkout is read again for them.
 */
const OUTCOMES: ReadonlySet<string> = new Set([...FINAL, UNDER_REVIEW, 'underpaid']);

/**
 * Where a page stays while an underpaid invoice stays as it was: paying its rest, whose quote is itself an event, or
 * following a rest on its way or one that may still arrive. Only more money arriving leaves them for the outcome.
 */
const KEEPS_REST: ReadonlySet<CheckoutPhase> = new Set([
  'quoting',
  'awaitingPayment',
  'submitting',
  'confirming',
  'unconfirmed',
]);

/** The phase an invoice state stands for, once a payment is under way or over. */
function phaseOfStatus(status: InvoiceStatus): CheckoutPhase {
  switch (status) {
    case 'processing':
      return 'confirming';
    case 'paid':
    case 'partially_refunded':
      return 'paid';
    case 'refunded':
    case 'underpaid':
    case 'needs_review':
    case 'expired':
      return status;
    case 'cancelled':
      return 'cancelled';
    default:
      return 'selectMethod';
  }
}

/** Where a freshly read checkout starts. */
function phaseOfView(view: CheckoutView, now: number): CheckoutPhase {
  if (view.invoice.status !== 'open') return phaseOfStatus(view.invoice.status);
  if (view.buyer.required) return 'buyer';
  const expiresAt = view.quote?.expiresAt ? Date.parse(view.quote.expiresAt) : Number.NaN;
  return view.quote && !(expiresAt <= now) ? 'awaitingPayment' : 'selectMethod';
}

/** The phase a refused action leaves, by the refusal's code. */
const PHASE_OF_REFUSAL: Record<string, CheckoutPhase> = {
  payer_blocked: 'blocked',
  payer_not_expected: 'blocked',
  buyer_required: 'buyer',
  invoice_expired: 'expired',
  invoice_processing: 'confirming',
  payment_on_its_way: 'confirming',
  payer_mismatch: 'underpaid',
  rest_method_mismatch: 'underpaid',
  // A new price refused because the invoice takes no more payments: the first step says whom to ask
  too_many_payments: 'selectMethod',
};

/** Refusals of a quote of a rest that do not lead back to the underpaid outcome. */
const LEAVES_REST: ReadonlySet<string> = new Set(['invoice_expired', 'invoice_processing', 'payment_on_its_way']);

/** How a payment the store follows, or the latest one of a reopened page, ended without paying the invoice. */
type Ending = {
  final: boolean;
  /** Every key of the transaction, when Quasar listed it. */
  keys?: string[];
  reason?: string;
  movedMoney?: boolean;
  rechecked?: boolean;
  unmatched?: boolean;
  otherInvoice?: string;
};

/**
 * The error of a payment that ended without paying the invoice, by how it ended: a transfer that may have moved money
 * is `payment_mismatch` whether Quasar calls it final or not (never "did not go through", never the re-check promise).
 * It names the transaction (`txKey`) when the network has it ({@link transactionOf}).
 */
function endedError(ended: Ending): CheckoutError {
  return { ...endedErrorOf(ended), ...transactionOf(ended) };
}

/** Reasons of a failed payment whose transaction is on the network to look at, besides those that may have moved money. */
const ON_CHAIN_REASONS: ReadonlySet<string> = new Set(['reverted']);

/**
 * The transaction of a payment that ended, for the error about it: only one the network has, so that a page can link
 * to it (a transaction that succeeded without paying the invoice, or one that reverted). A relay operation that never
 * became a transaction, a transaction that expired or was replaced are not there to look at.
 */
function transactionOf(ended: Ending): { txKey?: string } {
  const txKey = ended.keys?.[0];
  if (!txKey) return {};
  return ended.movedMoney || (ended.reason !== undefined && ON_CHAIN_REASONS.has(ended.reason)) ? { txKey } : {};
}

function endedErrorOf(ended: Ending): CheckoutError {
  const reason = ended.reason ? { reason: ended.reason } : {};
  // Confirmed on chain, not recorded yet: the merchant has the money, Quasar may still retry it
  if (ended.reason === SETTLEMENT_FAILED) return settlementFailedError(ended.rechecked);
  if (ended.reason === NONCE_SPENT) {
    return ended.otherInvoice ? unconfirmedError() : nonceSpentError(ended.keys?.[0]);
  }
  if (ended.reason === CHARGE_AFTER_REQUOTE) {
    return {
      code: 'payment_mismatch',
      message:
        'This payment was sent or charged under an earlier price of this invoice, so it does not pay it. The merchant returns it to the wallet that sent it, and the invoice can still be paid.',
      ...reason,
      unmatched: true,
    };
  }
  if (ended.reason === 'too_many_parts') {
    return {
      code: 'payment_mismatch',
      message:
        'This invoice has taken as many parts as it can, so this transfer does not pay it. The merchant returns it to the wallet that sent it; send the whole rest at once.',
      ...reason,
      unmatched: true,
    };
  }
  if (ended.reason && REFUND_ONLY_REASONS.has(ended.reason)) {
    // An unmatched transfer for a refund to its sender, the invoice still open: the confirmed wallet can pay it
    return {
      code: 'payment_mismatch',
      message: ended.unmatched
        ? 'This transaction came from a wallet that did not confirm this invoice, so it does not pay it. The merchant returns it to the wallet that sent it, and the invoice can still be paid from the wallet that confirmed it.'
        : 'This transaction came from a wallet that did not confirm this invoice, so it does not pay it. If money left your wallet, contact the merchant.',
      ...reason,
      ...(ended.unmatched ? { unmatched: true as const } : {}),
    };
  }
  if (ended.reason === REFERENCE_MISSING && ended.unmatched) {
    // Recorded here, not on another invoice: the wallet dropped the reference and the amount is not the quote's
    return {
      code: 'payment_mismatch',
      message:
        'This transfer arrived without the Solana Pay reference of this invoice, and its amount alone does not tie it to the invoice, so it does not pay it. The merchant returns it to the wallet that sent it, and the invoice can still be paid.',
      ...reason,
      unmatched: true,
    };
  }
  const other = ended.otherInvoice ? { otherInvoice: ended.otherInvoice } : {};
  if (ended.unmatched) {
    // An unmatched transfer at another invoice, refunded only: it pays neither invoice
    return {
      code: 'payment_mismatch',
      message:
        'This transaction is tied to another invoice of the merchant, which returns it to the wallet that sent it. It does not count for this invoice. If it was your payment for this invoice, contact the merchant.',
      ...reason,
      unmatched: true,
      ...other,
    };
  }
  if (ended.movedMoney) {
    return {
      ...other,
      code: 'payment_mismatch',
      message: 'This transaction does not pay the invoice. If money left your wallet, contact the merchant.',
      ...reason,
    };
  }
  if (!ended.final) return unconfirmedError(ended.reason, ended.rechecked);
  return { code: 'payment_failed', message: 'The payment did not go through. Try again.', ...reason };
}

/**
 * The error of a payment that may still have gone through: `rechecked` while Quasar still reads it again; a payment
 * rejected for a reason Quasar never reads again is for the merchant to look at.
 */
function unconfirmedError(reason?: string, rechecked = false): CheckoutError {
  const message = rechecked
    ? 'The payment is not confirmed yet; Quasar checks it again for up to 24 hours. Check your wallet before paying again.'
    : reason
      ? 'The payment could not be confirmed. If it left your wallet, contact the merchant with the transaction hash.'
      : 'The payment could not be confirmed. Check your wallet before paying again.';
  return {
    code: 'payment_unconfirmed',
    message,
    ...(reason ? { reason } : {}),
    ...(rechecked ? { rechecked: true as const } : {}),
  };
}

/** The error while the store hands over again a transaction Quasar has not recorded ({@link CheckoutState.submit}). */
const retryingError = (): CheckoutError => ({
  code: 'payment_unconfirmed',
  message:
    'The payment has not reached Quasar yet; this page keeps handing it over. Check your wallet before paying again.',
  reason: 'submit_retrying',
});

/** The error once the store gave up handing over a transaction the wallet sent. */
const invoiceFullError = (): CheckoutError => ({
  code: 'payment_unconfirmed',
  message:
    'This invoice takes no more payments, and Quasar does not follow this one. If it left your wallet, contact the merchant with the transaction hash.',
  reason: INVOICE_FULL,
});

const submitFailedError = (): CheckoutError => ({
  code: 'payment_unconfirmed',
  message:
    'Quasar has no record of this payment. If it left your wallet, contact the merchant with the transaction hash.',
  reason: 'submit_failed',
});

/**
 * The error of a payment the network confirmed that Quasar could not record yet (`settlement_failed`): the daily retry
 * only while Quasar says it retries (`rechecked`, for 30 days).
 */
const settlementFailedError = (rechecked = false): CheckoutError => ({
  code: 'payment_unconfirmed',
  message: rechecked
    ? 'The payment reached the network, but Quasar has not recorded it yet; it tries again daily for up to 30 days. Do not pay again; contact the merchant with the transaction hash.'
    : 'The payment reached the network, but Quasar could not record it. Do not pay again; contact the merchant with the transaction hash.',
  reason: SETTLEMENT_FAILED,
  ...(rechecked ? { rechecked: true as const } : {}),
});

/** The reason of coin that reached the invoice's own address inside a contract's call ({@link unverifiedArrivalError}). */
const PAYMENT_UNVERIFIED = 'payment_unverified';

/**
 * The error of coin that reached the invoice's own address inside a contract's call, which Quasar cannot confirm: the
 * merchant checks it and credits it. The page offers no payment and never says that nothing was charged.
 */
const unverifiedArrivalError = (): CheckoutError => ({
  code: 'payment_unconfirmed',
  message:
    'Money reached the address of this invoice, but Quasar cannot confirm it automatically: the merchant checks it and credits it. Do not pay again.',
  reason: PAYMENT_UNVERIFIED,
});

/** Whether coin reached the invoice's own address unverified ({@link CheckoutInvoice.unverifiedArrivals}). */
const unverifiedOf = (invoice: { unverifiedArrivals?: unknown[] }) => (invoice.unverifiedArrivals?.length ?? 0) > 0;

/** The error of a payment whose nonce went to a transaction Quasar could not find. */
const nonceSpentError = (txKey?: string): CheckoutError => ({
  code: 'payment_unconfirmed',
  ...(txKey ? { txKey } : {}),
  message:
    'The wallet used the number of this transaction for another one, which Quasar could not find, so money may have left the wallet. Do not pay again yet: name that transaction, or contact the merchant.',
  reason: NONCE_SPENT,
});

/** The error of a transaction another invoice handed over first ({@link CheckoutState.submit}). */
const takenElsewhereError = (): CheckoutError => ({
  code: 'payment_unconfirmed',
  message:
    'This transaction was handed over for another invoice first. Quasar credits it to the invoice that the wallet which sent it confirmed, and this page shows the result. Do not pay again meanwhile.',
  status: 409,
  reason: TAKEN_ELSEWHERE,
});

/**
 * Whether the error is about a payment that left the wallet and may still pay the invoice, or an invoice that takes no more of
 * them, for which the page never
 * goes back to the payment: a transaction another invoice handed over first, or one confirmed on chain whose
 * settlement keeps failing.
 */
const keepsPaymentShut = (error: CheckoutError | null) =>
  error?.code === 'payment_unconfirmed' &&
  (error.reason === TAKEN_ELSEWHERE ||
    error.reason === SETTLEMENT_FAILED ||
    error.reason === NONCE_SPENT ||
    error.reason === INVOICE_FULL ||
    error.reason === PAYMENT_UNVERIFIED);

/**
 * The rejection of a payment whose nonce went to a transaction nothing found, when Quasar still lists it: it lists none once
 * what spent the nonce is recorded. Read from the whole list and not from the newest: a transaction the buyer named by mistake
 * ends for good and says nothing of that nonce, and the money may still have left in what spent it.
 */
const openNonceSpent = <R extends { reason?: string | null; otherInvoice?: string }>(rejections: readonly R[]) =>
  // Of a transaction another invoice follows: this one can never learn what became of it, and a page shut for good helps nobody
  rejections.find((rejection) => rejection.reason === NONCE_SPENT && !rejection.otherInvoice) ?? null;

/** Whether the error is the store's word on a transaction another invoice handed over first. */
const isTakenElsewhere = (error: CheckoutError | null) =>
  error?.code === 'payment_unconfirmed' && error.reason === TAKEN_ELSEWHERE;

/** Whether Quasar reads again a payment of the invoice that may still arrive (it reports `unresolvedPayments`). */
const recheckedOf = (signals: Pick<CheckoutStatusEvent, 'unresolvedPayments'>) => (signals.unresolvedPayments ?? 0) > 0;

/**
 * Whether Quasar resolved a rejection it reads again since: a reason it re-reads, no longer `rechecked`, and
 * Quasar reports no payment of the invoice that may still arrive.
 */
const resolvedSince = (rejection: Rejection, signals: Pick<CheckoutStatusEvent, 'unresolvedPayments'>) =>
  !rejection.final &&
  !rejection.movedMoney &&
  !rejection.rechecked &&
  RE_READ_REASONS.has(rejection.reason ?? '') &&
  signals.unresolvedPayments === 0;

/** Whether Quasar reports a payment of the invoice that may still arrive (`pendingPayments` with an older Quasar). */
const unresolvedOf = (signals: Pick<CheckoutStatusEvent, 'pendingPayments' | 'unresolvedPayments'>) =>
  (signals.unresolvedPayments ?? signals.pendingPayments ?? 0) > 0;

/** A read of the checkout as a status event, for the reads that replace the event stream. */
const statusOfView = (view: CheckoutView): CheckoutStatusEvent => ({
  status: view.invoice.status,
  ledgerSeq: 0,
  txHash: null,
  amountPaid: view.invoice.amountPaid,
  quoteExpiresAt: view.quote?.expiresAt ?? null,
  pendingPayments: view.invoice.pendingPayments,
  rejectedTxKeys: view.invoice.rejectedTxKeys,
  rejectedPayments: view.invoice.rejectedPayments,
  paymentCountsUntil: view.invoice.paymentCountsUntil,
  unresolvedPayments: view.invoice.unresolvedPayments,
  onTimeTxKeys: view.invoice.onTimeTxKeys,
  // Polling reads must forward unverified arrivals so the buyer is warned not to pay twice
  unverifiedArrivals: view.invoice.unverifiedArrivals,
});

function errorOf(error: unknown): CheckoutError {
  if (error instanceof QuasarSDKError) {
    const { reason, originWallet } = error.details ?? {};
    return {
      // A proxy before Quasar counts the calls of a visitor too, and names no code: the page waits a minute all the same
      code: error.code ?? (error.status === 429 ? 'rate_limited' : 'request_failed'),
      message: error.message,
      status: error.status,
      issues: error.issues,
      ...(typeof reason === 'string' ? { reason } : {}),
      ...(typeof originWallet === 'string' ? { originWallet } : {}),
    };
  }
  return { code: 'request_failed', message: error instanceof Error ? error.message : String(error) };
}

/**
 * Creates the headless checkout of one invoice for the buyer's browser: a vanilla Zustand store with the invoice,
 * its methods, the locked quote and where the payment stands, and the actions that move it on. The wallet is the
 * app's: the store never sends a transaction, it returns `quote.instructions` (and `quote.gasless`) for Pulsar or the
 * wallet to execute, and takes the result with `submit` or `relay`. It needs no key: the checkout token opens this
 * invoice only. `@tuwaio/nova-payments` renders it.
 *
 * Side effects: requests to `<baseUrl>/v1/payments/checkout/<token>` (the page's origin must be one of the app's
 * domains, when it lists any; its `Origin` is the site the payer proof message names); a wallet prompt to sign a
 * message through the `sign` passed to {@link CheckoutState.confirmPayer}, never by itself; after `load`, an `EventSource` on its `events` route (or a `GET` every `pollMs`) until
 * the invoice reaches a final state or `destroy` is called (an invoice that expired or was cancelled while a payment
 * confirms is followed on, for a limited time, until that payment ends it as `paid` or `needs_review`), and a `GET` of the
 * checkout when an event brings an outcome. `needs_review` is not final: the store follows the invoice until the merchant
 * accepts or returns the payment. A hand-over Quasar has not recorded yet is kept in the browser's `localStorage`
 * under `quasar-sdk:checkoutHandOvers:<hash>` ({@link checkoutHandOverKey}, {@link CheckoutStoreOptions.handOverStorage})
 * until Quasar has recorded or refused it, for 30 days at most; nothing else is stored in the browser.
 *
 * @param options - The checkout token and optional overrides.
 * @returns The store; call `load()` first.
 *
 * @example
 * ```ts
 * import { checkQuotePayee, createCheckoutStore } from '@tuwaio/quasar-sdk/checkout';
 *
 * // `verify` checks the signature of the payout record: the chain adapters of `@tuwaio/nova-payments` have one
 * const checkout = createCheckoutStore({ token, payee: { verify } });
 * await checkout.getState().load();
 * checkout.getState().selectMethod(checkout.getState().checkout!.methods[0].id);
 * checkout.getState().setPayer(`eip155:8453:${address}`);
 * // An EVM payment the wallet sends and pays the gas of: the wallet confirms the invoice first, with a free signature
 * // (`unless_relayed`: only a payment through the gasless relay needs none)
 * if (['required', 'unless_relayed'].includes(checkout.getState().payerProof)) {
 *   await checkout.getState().confirmPayer((message) => walletClient.signMessage({ account: address, message }));
 * }
 * const quote = await checkout.getState().requestQuote();
 * // Pay only an address that passed the check of the payee ({@link checkQuotePayee}, {@link CheckoutState.payeeCheck})
 * if (quote && (await checkQuotePayee(quote, { verify })).status === 'verified') {
 *   const hash = await send(quote.instructions); // with the wallet
 *   await checkout.getState().submit({ txKey: hash, from: `eip155:8453:${address}` });
 * }
 * ```
 */
export function createCheckoutStore(options: CheckoutStoreOptions): CheckoutStore {
  const api = options.api ?? checkoutApi(options.token, options.baseUrl);
  const pollMs = options.pollMs ?? 5_000;
  const EventSourceClass =
    options.EventSource === undefined
      ? ((globalThis as { EventSource?: EventSourceConstructor }).EventSource ?? null)
      : options.EventSource;

  let source: EventSourceLike | null = null;
  let poll: ReturnType<typeof setInterval> | null = null;
  let silence: ReturnType<typeof setTimeout> | null = null;
  let streamRetry: ReturnType<typeof setTimeout> | null = null;
  let streamLost = false;
  let otherPriceSeen: string | null = null;
  let pollEvery = pollMs;
  let destroyed = false;
  /** The keys of the payment this page handed over: its `txKey`, a relay's `userOpHash` and hash. */
  let ownKeys: string[] = [];
  /**
   * Whether the store follows a payment of the invoice that it did not hand over (found on its way when the checkout
   * was read, or while the page offered to pay), as it follows its own.
   */
  let adopted = false;
  /** The keys of the failed payments Quasar listed last, and of the ones it had listed when the payment was taken. */
  let knownRejected: string[] = [];
  /** What Quasar last said arrived: an underpaid invoice stays underpaid when more does. */
  let lastPaid: string | null = null;
  let rejectedAtHandOver: ReadonlySet<string> = new Set();
  /** When the payment was handed over, and how many hand-overs so far (a read started before the last one is stale). */
  let handedOverAt = 0;
  let handOvers = 0;
  /** Following an expired invoice for a payment on its way: until when, and the timer that stops it then. */
  let lateUntil: number | null = null;
  let lateTimer: ReturnType<typeof setTimeout> | null = null;
  /** Whether the last `expired` event said a payment is on its way: Quasar then keeps the stream open. */
  let streamFollows = false;
  /**
   * The next hand-over of each transaction Quasar has not recorded yet, by `txKey` ({@link CheckoutState.submit}): a
   * payment made after it never stops it, the wallet sent both.
   */
  const submitRetries = new Map<string, ReturnType<typeof setTimeout>>();
  /** Whether Quasar last reported a payment of the invoice that it reads again (`unresolvedPayments` above `0`). */
  let quasarRechecks = false;
  /** The payment whose nonce nothing explains yet, as Quasar last listed it: the page stays shut, whatever else happens. */
  let nonceStillOpen: ReturnType<typeof openNonceSpent<Rejection>> = null;
  /** What keeps the page shut while {@link nonceStillOpen}: any other word on a hand-over would offer a payment. */
  const shutByNonce = () => ({ error: nonceStillOpen ? endedError(nonceStillOpen) : nonceSpentError() });
  /**
   * The number of the latest {@link CheckoutState.confirmPayer} attempt: a new call replaces the one under way (a
   * prompt the buyer closed may never answer), whose late answer only records the wallet's proof.
   */
  let proofAttempt = 0;
  /** Monotonic counters so stale async quote or load completions never overwrite newer state. */
  let quoteAttempt = 0;
  let loadAttempt = 0;
  /** The wallet the latest attempt asks to sign, while it is under way; `null` otherwise. */
  let signingPayer: string | null = null;
  /** The confirmations this page got ({@link CheckoutState.confirmPayer}), on top of Quasar's `payerProofs`. */
  const confirmedHere: KnownProof[] = [];
  /** The wallets Quasar refused a quote for until they confirm the invoice (`409 payer_proof_required`). */
  const proofDemanded = new Set<string>();
  // The browser's, not the tab's: a tab closed before Quasar answered took its `sessionStorage` along, and the link opened
  // again in a new tab offered to pay once more while Quasar never learned of the transfer
  const handOverStorage =
    options.handOverStorage !== undefined ? options.handOverStorage : options.api ? null : browserLocalStorage();
  const handOversKey = checkoutHandOverKey(options.token);
  const legacyHandOversKey = `${HAND_OVERS_KEY}${options.token}`;

  const parseHandOverEntries = (raw: string | null | undefined, now: number): KeptHandOver[] => {
    try {
      const kept: unknown = JSON.parse(raw ?? '[]');
      if (!Array.isArray(kept)) return [];
      return kept.filter(
        (entry): entry is KeptHandOver =>
          typeof entry === 'object' &&
          entry !== null &&
          typeof (entry as KeptHandOver).txKey === 'string' &&
          typeof (entry as KeptHandOver).at === 'number' &&
          now - (entry as KeptHandOver).at < HAND_OVER_KEPT_MS,
      );
    } catch {
      return [];
    }
  };

  /**
   * The hand-overs kept for the checkout, younger than {@link HAND_OVER_KEPT_MS}; none when the entry is missing,
   * unreadable or malformed. Migrates and removes any legacy raw-token key so the raw capability token does not linger.
   */
  const keptHandOvers = (): KeptHandOver[] => {
    try {
      const now = Date.now();
      const current = parseHandOverEntries(handOverStorage?.getItem(handOversKey), now);
      if (!handOverStorage || legacyHandOversKey === handOversKey) return current;
      const legacyRaw = handOverStorage.getItem(legacyHandOversKey);
      if (legacyRaw === null) return current;
      const legacy = parseHandOverEntries(legacyRaw, now);
      const merged = [...current];
      for (const entry of legacy) {
        if (!merged.some((item) => item.txKey.toLowerCase() === entry.txKey.toLowerCase())) merged.push(entry);
      }
      try {
        if (merged.length > 0) handOverStorage.setItem(handOversKey, JSON.stringify(merged));
        handOverStorage.removeItem(legacyHandOversKey);
      } catch {
        // Best-effort cleanup when storage is read-only or full
      }
      return merged;
    } catch {
      return [];
    }
  };
  const keepHandOvers = (entries: KeptHandOver[]) => {
    try {
      if (entries.length > 0) handOverStorage?.setItem(handOversKey, JSON.stringify(entries));
      else handOverStorage?.removeItem(handOversKey);
      if (legacyHandOversKey !== handOversKey) handOverStorage?.removeItem(legacyHandOversKey);
    } catch {
      // A full or blocked storage: the hand-over is retried while the page lives
    }
  };
  /** Keeps a hand-over until Quasar has recorded or refused it: the transaction, its sender and connector, when first kept. */
  const keepHandOver = (params: {
    txKey: string;
    from?: string;
    connectorType?: string;
    methodId?: string;
    replaces?: string;
  }) => {
    if (!handOverStorage) return;
    const kept = keptHandOvers();
    const before = kept.find(({ txKey }) => txKey === params.txKey);
    keepHandOvers([
      ...kept.filter(({ txKey }) => txKey !== params.txKey),
      {
        txKey: params.txKey,
        ...(params.from ? { from: params.from } : {}),
        ...(params.connectorType ? { connectorType: params.connectorType } : {}),
        ...(params.methodId ? { methodId: params.methodId } : {}),
        ...(params.replaces ? { replaces: params.replaces } : {}),
        at: before?.at ?? Date.now(),
      },
    ]);
  };
  const forgetHandOver = (key: string) => {
    if (!handOverStorage) return;
    const kept = keptHandOvers();
    if (kept.some(({ txKey }) => txKey === key)) keepHandOvers(kept.filter(({ txKey }) => txKey !== key));
  };

  /** What is known of who confirmed the invoice: Quasar's list, this page, and the quote (the relay's authorization, too). */
  const knownProofsOf = ({ quote, checkout }: CheckoutState): KnownProof[] => [
    ...(checkout?.payerProofs ?? []),
    ...confirmedHere,
    ...(quote?.payerProof?.proven === true && quote.payer !== null
      ? [
          {
            payer: quote.payer,
            chainId: accountOf(quote.payer)?.chainId ?? '',
            kind: quote.payerProof.kind ?? undefined,
          },
        ]
      : []),
  ];

  /** The wallets whose confirmation counts on the network of the chosen method, each once. */
  const confirmedWalletsOf = (state: CheckoutState): string[] => {
    const chainId = state.checkout?.methods.find(({ id }) => id === state.methodId)?.chainId;
    const here = chainId?.split(':')[0];
    if (!chainId) return [];
    const wallets = new Map<string, string>();
    for (const proof of knownProofsOf(state)) {
      const known = accountOf(proof.payer);
      if (!known || known.namespace !== here) continue;
      if (!((proof.kind && ANY_NETWORK_PROOFS.has(proof.kind)) || proof.chainId === chainId)) continue;
      if (!wallets.has(known.address)) wallets.set(known.address, proof.payer);
    }
    return [...wallets.values()];
  };

  /** Whether the connected wallet must confirm the invoice for the chosen method ({@link PayerProofStatus}). */
  const payerProofOf = (state: CheckoutState): PayerProofStatus => {
    const { payer } = state;
    const method = state.checkout?.methods.find(({ id }) => id === state.methodId);
    const demanded = payer !== null && proofDemanded.has(payer);
    // Quasar's `409 payer_proof_required` wins over a checkout read before the merchant changed the method
    const need = demanded ? 'before_quote' : (method?.payerProof ?? 'none');
    if (need === 'none' || !method) return 'not_needed';
    if (payer && confirmedBy(knownProofsOf(state), payer)) return 'confirmed';
    // Only the wallet the latest attempt asks to sign waits for it: another one confirms on its own
    // `unless_relayed` stays: the relay confirms the wallet, so a prompt that never answers blocks no new price
    if (payer !== null && payer === signingPayer && need === 'before_quote') return 'confirming';
    return need === 'before_quote' ? 'required' : 'unless_relayed';
  };

  const store = createStore<CheckoutState>()((set, get) => {
    /** Sets fields and the ones that follow from them: the URLs and whether the wallet must confirm the invoice. */
    const update = (partial: Partial<CheckoutState>) => {
      const next = { ...get(), ...partial };
      set({
        ...partial,
        receiptUrl: next.phase === 'paid' || next.phase === 'refunded' ? api.url('receipt') : null,
        // The paymaster serves the wallet of path B and the page's one-time account of path A
        paymasterUrl: next.quote?.gasless?.paymaster || next.quote?.gasless?.relay ? api.url('paymaster') : null,
        logoUrl: next.checkout?.merchant.logo ? api.url('logo') : null,
        payerProof: payerProofOf(next),
        confirmedWallets: confirmedWalletsOf(next),
      });
    };

    const fail = (error: unknown, fallback: CheckoutPhase) => {
      const refusal = errorOf(error);
      const status = get().invoiceStatus;
      // An invoice that no longer takes a payment keeps its outcome: an action refused once it was paid, or a relay
      // answered after it expired, says why and hides no receipt
      if (status && (SETTLED.has(status) || CLOSED.has(status))) {
        update({ error: refusal, ...(UNDER_WAY.has(get().phase) ? { phase: phaseOfStatus(status) } : {}) });
        return;
      }
      update({ error: refusal, phase: PHASE_OF_REFUSAL[refusal.code] ?? fallback });
    };

    /**
     * The checkout as Quasar gives it now, kept as the page's own, after a refusal that says the page asks the buyer by
     * an old copy of it ({@link ASKED_BY_AN_OLD_COPY}); `null` after any other, or while it cannot be read.
     */
    const askedNow = async (error: unknown) => {
      if (!ASKED_BY_AN_OLD_COPY.has(errorOf(error).code)) return null;
      const view = await api.view().catch(() => null);
      if (view) update({ checkout: view });
      return view;
    };

    const stopLate = () => {
      if (lateTimer) clearTimeout(lateTimer);
      lateTimer = null;
      lateUntil = null;
      streamFollows = false;
      if (get().followingUntil !== null) update({ followingUntil: null });
    };

    const stopWatching = () => {
      source?.close();
      source = null;
      if (poll) clearInterval(poll);
      poll = null;
      if (silence) clearTimeout(silence);
      silence = null;
      if (streamRetry) clearTimeout(streamRetry);
      streamRetry = null;
      stopLate();
    };

    /** The payment the store follows ended (settled or failed): the fields that say so. */
    const paymentEnded = (): Partial<CheckoutState> => {
      ownKeys = [];
      adopted = false;
      return { paymentOnTheWay: false };
    };

    /** Follows a payment of the invoice that this page did not hand over, from now. */
    const adopt = () => {
      adopted = true;
      handedOverAt = Date.now();
      rejectedAtHandOver = new Set(knownRejected);
    };

    /**
     * The rejection of the payment the store follows, if Quasar lists it: by one of its keys, or, when the store does
     * not know them (a relay answered `sending`, then rejected by its transfer's hash; a payment found on its way), a
     * rejection it had not listed when the store took the payment, once Quasar has no payment on its way.
     */
    const rejectionNow = (event: CheckoutStatusEvent, rejections: Rejection[] | null): Rejection | null => {
      if (!rejections) return null;
      const own = rejections.find(({ keys }) => keys.some((key) => ownKeys.includes(key)));
      if (own) return own;
      if (event.pendingPayments !== 0) return null;
      return rejections.find(({ keys }) => keys.some((key) => !rejectedAtHandOver.has(key))) ?? null;
    };

    /** The phase to pay again from: the locked quote while valid, the rest of an underpaid invoice, or the methods. */
    const retryPhase = (status: InvoiceStatus | null): Partial<CheckoutState> => {
      if (status === 'underpaid') return { phase: 'underpaid' };
      // An invoice that no longer takes a payment keeps its outcome
      if (status && !PAYABLE.has(status)) return { phase: phaseOfStatus(status) };
      return quoteValid(get().quote, Date.now())
        ? { phase: 'awaitingPayment' }
        : { phase: 'selectMethod', quote: null };
    };

    /**
     * Shows the details of the invoice as a read brought them. The buyer's quote stays as the actions left it; on an
     * underpaid invoice what is left, and the method that paid, are Quasar's.
     */
    const showRead = (view: CheckoutView) => {
      const rest = view.invoice.status === 'underpaid' && view.quote;
      update({ checkout: view, ...(rest ? { quote: rest, methodId: rest.methodId } : {}) });
    };

    /** Reads the checkout again for the details of an outcome; a failed read leaves the state the event set. */
    const refreshView = () =>
      api
        .view()
        .then((view) => {
          // The details only: the phase follows the events
          if (!destroyed) showRead(view);
        })
        .catch(() => {
          // The outcome stands; its details come with the next load
        });

    /**
     * Whether the store follows the invoice: not after a final state, except an expired or cancelled one with a payment
     * on its way.
     */
    const following = () => {
      const { invoiceStatus, paymentOnTheWay } = get();
      return !FINAL.has(invoiceStatus ?? '') || (CLOSED.has(invoiceStatus ?? '') && (paymentOnTheWay || adopted));
    };

    /** The link was replaced: nothing can be read or taken any more. A payment followed may still have paid. */
    const linkRetired = (error: unknown) => {
      const onItsWay = get().paymentOnTheWay || adopted;
      stopWatching();
      update(
        onItsWay
          ? { ...paymentEnded(), error: submitFailedError(), phase: 'unconfirmed' }
          : { error: errorOf(error), phase: 'error' },
      );
    };

    const startPolling = () => {
      if (poll || destroyed) return;
      // An expired invoice whose payment is on its way changes once at most, one under review waits for the merchant, and
      // an invoice nothing is on its way to whose stream ended waits for a stream again: read them calmly. Each read is the
      // whole checkout on the server
      const calm =
        lateUntil !== null ||
        get().invoiceStatus === UNDER_REVIEW ||
        (streamLost && !get().paymentOnTheWay && !adopted);
      pollEvery = calm ? Math.max(pollMs, LATE_POLL_MS) : pollMs;
      let reading = false;
      const timer = setInterval(() => {
        // A slow read is not joined by another: an older answer must not overwrite a newer one
        if (reading) return;
        reading = true;
        // A read that started before the last hand-over may not count the payment yet
        const startedAt = handOvers;
        void api
          .view()
          .then((view) => {
            if (destroyed || poll !== timer) return;
            showRead(view);
            onStatus(statusOfView(view), view, startedAt === handOvers);
            priceLockedElsewhere(view.quote);
          })
          .catch((error: unknown) => {
            if (poll !== timer) return;
            // A missed read is retried on the next tick; a link that is gone never answers again
            if (error instanceof QuasarSDKError && error.code === 'checkout_not_found') linkRetired(error);
          })
          .finally(() => {
            reading = false;
          });
      }, pollEvery);
      poll = timer;
    };

    /** Goes on with calm reads, where the store reads the invoice at its usual rate. */
    const slowDown = () => {
      if (!poll || pollEvery >= LATE_POLL_MS) return;
      clearInterval(poll);
      poll = null;
      startPolling();
    };

    /**
     * Quasar keeps one price per invoice, and another tab or device may have replaced the one this page shows. Paying the old
     * price would be judged against the new one: from another wallet the transfer ends unmatched, on another network unseen.
     * The same wallet and method simply see the new price.
     */
    const priceLockedElsewhere = (current: CheckoutQuote | null) => {
      const { phase, quote } = get();
      if (phase !== 'awaitingPayment' || !quote || !current) return;
      if (samePriceLock(current.expiresAt, quote.expiresAt)) return;
      if (current.payer === quote.payer && current.methodId === quote.methodId) update({ quote: current });
      else update({ quote: null, phase: 'selectMethod' });
    };

    /**
     * Follows an expired or cancelled invoice for the payment on its way, for a while
     * ({@link CheckoutState.followingUntil}): the reads slow down, and the store stops following an expired one 35
     * minutes past the later of `dueAt` and the latest hand-over (or when the store found the payment on its way):
     * Quasar waits 30 minutes at most for a payment it learned of before `dueAt`, a later one settles in minutes. An
     * hour after the expiry without `dueAt`; a cancelled one 35 minutes after the later of when the store found it
     * cancelled and the latest hand-over. `handedOver`: a hand-over of this page just now, which moves the end on.
     */
    const followLate = (status: string, handedOver = false) => {
      const dueAt = Date.parse(get().checkout?.invoice.dueAt ?? '');
      const until =
        status === 'cancelled'
          ? Math.max(Date.now(), handedOverAt) + CANCELLED_FOLLOW_MS
          : Number.isFinite(dueAt)
            ? // An underpaid invoice the merchant closed early is past nothing yet: its old due date says nothing
              Math.max(Math.min(dueAt, Date.now()), handedOverAt) + LATE_FOLLOW_MS
            : Date.now() + LATE_FOLLOW_WITHOUT_DUE_MS;
      // Set once; a hand-over of this page moves it on, never back
      if (lateUntil === null || (handedOver && until > lateUntil)) {
        lateUntil = until;
        if (lateTimer) clearTimeout(lateTimer);
        lateTimer = setTimeout(
          () => {
            lateTimer = null;
            if (destroyed) return;
            // The store stops following; a payment Quasar still reads again may arrive all the same
            update({
              ...paymentEnded(),
              invoicePaymentOnTheWay: false,
              ...(get().invoicePaymentUnresolved && !get().error
                ? { error: unconfirmedError(undefined, quasarRechecks) }
                : {}),
            });
            stopWatching();
          },
          Math.max(0, lateUntil - Date.now()),
        );
        update({ followingUntil: new Date(lateUntil).toISOString() });
      }
      slowDown();
    };

    /**
     * Applies a state of the invoice: from the event stream, or from `view`, a read of the checkout that already has
     * the details. `current` is `false` for a read that started before the last hand-over.
     */
    const onStatus = (event: CheckoutStatusEvent, view?: CheckoutView, current = true) => {
      if (destroyed) return;
      const { invoiceStatus: previous, phase, checkout, paymentOnTheWay } = get();
      // This page's transaction, which another invoice handed over first, waits for Quasar's decision
      const claimShown = isTakenElsewhere(get().error);
      const rejections = rejectionsOf(event);
      const listedBefore = new Set(knownRejected);
      if (rejections) knownRejected = rejections.flatMap(({ keys }) => keys);
      const partial: StateChange = { invoiceStatus: event.status, txHash: event.txHash ?? get().txHash };
      if (current && event.pendingPayments !== undefined) partial.invoicePaymentOnTheWay = event.pendingPayments > 0;
      if (current && event.paymentCountsUntil !== undefined) partial.paymentCountsUntil = event.paymentCountsUntil;
      if (current && (event.unresolvedPayments !== undefined || event.pendingPayments !== undefined)) {
        partial.invoicePaymentUnresolved = unresolvedOf(event);
      }
      if (current && event.unresolvedPayments !== undefined) quasarRechecks = recheckedOf(event);
      if (current && event.onTimeTxKeys && ownKeys.length > 0 && get().paymentSentInTime !== true) {
        // Quasar's word on this page's payment, never the page clock: listed once, it stays sent in time
        const onTime = new Set(event.onTimeTxKeys.map(keyOf));
        partial.paymentSentInTime = ownKeys.some((key) => onTime.has(key));
      }
      // What arrived is in the event: the underpaid and expired outcomes show it at once. So is what failed, for a page that
      // ends what it shows of a payment by it: the checkout read before knows of none
      if (!view && checkout) {
        const { amountPaid, rejectedPayments } = checkout.invoice;
        const told: Partial<CheckoutView['invoice']> = {
          ...(event.amountPaid !== undefined && event.amountPaid !== amountPaid && { amountPaid: event.amountPaid }),
          ...(event.rejectedPayments &&
            JSON.stringify(event.rejectedPayments) !== JSON.stringify(rejectedPayments ?? []) && {
              rejectedPayments: event.rejectedPayments,
            }),
        };
        if (Object.keys(told).length > 0) partial.checkout = { ...checkout, invoice: { ...checkout.invoice, ...told } };
      }
      const followed = paymentOnTheWay || adopted;
      const pending = event.pendingPayments ?? 0;
      const paidMoved = event.amountPaid !== undefined && event.amountPaid !== null && event.amountPaid !== lastPaid;
      if (paidMoved) lastPaid = event.amountPaid;
      // An underpaid invoice that stays as it was: its rest is being paid, on its way, or may still arrive
      const restStands = previous === 'underpaid' && event.status === 'underpaid' && !paidMoved;
      // How the payment the store follows ended, when it did without settling
      let ended: Ending | null = null;
      if (followed && current && UNSETTLED.has(event.status)) {
        ended = rejectionNow(event, rejections);
        // No longer on its way and not rejected on an invoice that stays as it was: Quasar stopped counting a stuck
        // transaction (it counts one for 25 minutes), or one the page found on its way. It may still have gone through
        if (
          !ended &&
          (event.status === 'open' || restStands) &&
          event.pendingPayments === 0 &&
          event.rejectedPayments &&
          (adopted || Date.now() - handedOverAt >= TRACKING_CEILING_MS) &&
          // Quasar still counts this invoice's claim on a transaction another invoice handed over first
          !(claimShown && (event.unresolvedPayments ?? 0) > 0)
        ) {
          ended = { final: false, rechecked: recheckedOf(event) };
        }
      }
      if (!ended && event.status === 'open' && previous === 'processing' && pending === 0) {
        // Back to open after processing: the transaction failed or was rejected. A Quasar that gives reasons says
        // whether for good; one that does not ends the payment, as it did
        ended = event.rejectedPayments
          ? (rejections?.find(({ keys }) => keys.some((key) => !listedBefore.has(key))) ?? {
              final: false,
              rechecked: recheckedOf(event),
            })
          : { final: true };
      }
      const nonceWasOpen = nonceStillOpen;
      if (rejections) nonceStillOpen = openNonceSpent(rejections);
      // Whatever became of another transaction, a final word or none: it says nothing of the money that may have left in what
      // spent this nonce. Only a read of the list saw this before, and a page left open went back to Pay
      if (ended && nonceStillOpen) ended = nonceStillOpen;
      if (ended?.final) {
        // The transaction can never pay the invoice (it may still have moved money: `payment_mismatch`): the buyer
        // may pay again while it is payable
        Object.assign(
          partial,
          paymentEnded(),
          { error: endedError(ended) },
          event.status === 'open' || event.status === 'processing' || event.status === 'underpaid'
            ? retryPhase(event.status)
            : { phase: phaseOfStatus(event.status) },
        );
      } else if (ended) {
        // It may still have gone through, or moved money without paying the invoice: the buyer checks the wallet
        // before paying again, with no plain second payment
        Object.assign(partial, paymentEnded(), {
          error: endedError(ended),
          phase: PAYABLE.has(event.status) ? 'unconfirmed' : phaseOfStatus(event.status),
        });
      } else if (event.status === 'open') {
        // The merchant said that the coin held for the invoice, or seen at its address, is no payment: it is paid as before
        const lifted =
          phase === UNDER_REVIEW ||
          (get().error?.reason === PAYMENT_UNVERIFIED &&
            event.unverifiedArrivals !== undefined &&
            !unverifiedOf(event));
        if (lifted) Object.assign(partial, { error: null }, retryPhase('open'));
        else if (phase === 'loading') partial.phase = 'selectMethod';
      } else if (
        !restStands ||
        !KEEPS_REST.has(phase) ||
        // A read says the rest can no longer be paid, with nothing of it on its way
        (phase === 'awaitingPayment' && view?.invoice.restPayable === false)
      ) {
        partial.phase = phaseOfStatus(event.status);
        // A first part arrived: that is the answer to what went wrong before, unless it moved money without counting
        const earlier = get().error;
        if (
          event.status === 'underpaid' &&
          previous !== 'underpaid' &&
          earlier &&
          earlier.code !== 'payment_mismatch' &&
          !nonceStillOpen
        ) {
          partial.error = null;
        }
      }
      if (followed && !ended) {
        const nothingOnItsWay = current && event.pendingPayments === 0;
        const settled =
          SETTLED.has(event.status) ||
          // It made the invoice underpaid, or topped up an underpaid one that stays short
          (event.status === 'underpaid' && !restStands) ||
          // A read of the expired or cancelled invoice: Quasar has no payment of it on its way any longer
          (CLOSED.has(event.status) && view !== undefined && nothingOnItsWay);
        if (settled) Object.assign(partial, paymentEnded());
        // Closed with nothing on its way, but a payment Quasar still reads again may arrive: never "nothing charged"
        if (
          settled &&
          CLOSED.has(event.status) &&
          (partial.invoicePaymentUnresolved ?? get().invoicePaymentUnresolved)
        ) {
          partial.error = unconfirmedError(undefined, quasarRechecks);
        }
      }
      if (current && pending > 0 && UNSETTLED.has(event.status)) {
        // A payment of the invoice is on its way that the store does not follow (another tab, a Solana Pay transfer
        // Quasar found): follow it, and offer no payment meanwhile
        if (!adopted && !(partial.paymentOnTheWay ?? paymentOnTheWay)) adopt();
        // The claim of this invoice counts as on its way: the page keeps saying why it waits
        const waitsForClaim = claimShown && partial.error === undefined;
        if (PAYABLE.has(event.status) && OFFERING.has(partial.phase ?? phase) && !waitsForClaim) {
          partial.phase = 'confirming';
        }
      }
      // The transaction now pays this invoice (or the invoice settled): the claim is decided
      if (
        claimShown &&
        partial.error === undefined &&
        (event.status === 'processing' || (event.status === 'underpaid' && !restStands) || SETTLED.has(event.status))
      ) {
        partial.error = null;
      }
      // Closed while the page offers a payment, or with a first part that takes it to the rest: no payment next to that nonce.
      // Not while a payment of this page is on its way: that one is followed, and may be the answer
      if (nonceStillOpen && PAYABLE.has(event.status) && OFFERING.has(partial.phase ?? phase)) {
        Object.assign(partial, shutByNonce(), { phase: 'unconfirmed' });
      } else if (nonceWasOpen && !nonceStillOpen && get().error?.reason === NONCE_SPENT && !partial.error) {
        // What spent it is on record: the page goes back to what the invoice takes
        Object.assign(partial, { error: null }, PAYABLE.has(event.status) ? retryPhase(event.status) : {});
      }
      // Coin reached the invoice's own address inside a contract's call, which Quasar cannot confirm: the merchant checks
      // it. The page offers no payment and never says that nothing was charged
      if (
        current &&
        unverifiedOf(event) &&
        (PAYABLE.has(event.status) || CLOSED.has(event.status)) &&
        !(partial.paymentOnTheWay ?? paymentOnTheWay)
      ) {
        Object.assign(partial, { error: unverifiedArrivalError(), phase: 'unconfirmed' });
      }
      update(partial);

      if (!following()) {
        stopWatching();
      } else if (event.status === UNDER_REVIEW) {
        // The window of an expired or cancelled invoice was for the payment that has now arrived
        stopLate();
        slowDown();
      } else if (CLOSED.has(event.status)) {
        // Expired or cancelled while a payment is on its way: it may still end it (paid in the grace, or under review)
        streamFollows = (event.pendingPayments ?? 0) > 0;
        followLate(event.status);
        if (source && event.pendingPayments === 0) {
          // Quasar ends this stream: read the invoice instead, until a read confirms that nothing is on its way
          source.close();
          source = null;
          startPolling();
        }
      }
      const newOutcome = event.status !== previous && (OUTCOMES.has(event.status) || previous === UNDER_REVIEW);
      if (!view && newOutcome) void refreshView();
      // The event carries the identity of the price Quasar keeps: another one is worth one read
      const shown = get().quote;
      if (
        !view &&
        get().phase === 'awaitingPayment' &&
        shown &&
        event.quoteExpiresAt &&
        event.quoteExpiresAt !== otherPriceSeen &&
        !samePriceLock(event.quoteExpiresAt, shown.expiresAt)
      ) {
        otherPriceSeen = event.quoteExpiresAt;
        void api
          .view()
          .then((read) => {
            if (!destroyed) priceLockedElsewhere(read.quote);
          })
          .catch(() => {
            // Seen again with the next read
          });
      }
    };

    const watch = () => {
      if (destroyed || source || poll || !following()) return;
      if (!EventSourceClass) return startPolling();
      const events = new EventSourceClass(api.url('events'));
      source = events;
      // A phone that changes networks loses the connection with no end the browser hears of: `error` never fires, and the
      // page would wait on a payment that settled. The keepalive shows that the stream still lives
      const heard = () => {
        if (silence) clearTimeout(silence);
        silence = setTimeout(() => {
          silence = null;
          if (source !== events || destroyed) return;
          events.close();
          source = null;
          void api
            .view()
            .then((view) => {
              if (destroyed) return;
              // With its details: the phase alone said "cancelled, nothing was charged" of an invoice the merchant corrected
              showRead(view);
              onStatus(statusOfView(view), view);
            })
            .catch(() => {
              // The stream opened again brings the state
            });
          watch();
        }, STREAM_SILENCE_MS);
      };
      heard();
      events.addEventListener('ping', heard);
      events.addEventListener('status', (message) => {
        heard();
        try {
          onStatus(JSON.parse(message.data) as CheckoutStatusEvent);
        } catch {
          // Not an event of this API: ignored
        }
      });
      events.onerror = () => {
        if (source !== events) return;
        // Closed for good (the browser gave up reconnecting), or ended on an invoice that Quasar does not follow (the
        // browser would reconnect every few seconds to a stream that ends at once): read it. An expired or cancelled one
        // says whether it does; on one under review some versions of Quasar end the stream
        const { invoiceStatus, paymentOnTheWay } = get();
        const onItsWay = paymentOnTheWay || adopted;
        const lost = events.readyState === 2 || invoiceStatus === UNDER_REVIEW;
        if (lost || (CLOSED.has(invoiceStatus ?? '') && onItsWay && !streamFollows)) {
          events.close();
          source = null;
          if (silence) clearTimeout(silence);
          silence = null;
          streamLost = lost;
          startPolling();
          // Streams end every few minutes, and one deploy would move every open page to reads for the rest of its life
          if (lost && !streamRetry) {
            streamRetry = setTimeout(() => {
              streamRetry = null;
              if (destroyed || !poll || lateUntil !== null) return;
              clearInterval(poll);
              poll = null;
              streamLost = false;
              watch();
            }, STREAM_RETRY_MS);
          }
        }
      };
    };

    /**
     * Takes a payment this page handed over: it is on its way until it settles or fails. `status` is the invoice's
     * state Quasar answered with: a payment taken for an invoice already settled (a retried hand-over, a late transfer)
     * is Quasar's to record, so the page stays on the outcome and reads the checkout once more for the signals. On an
     * expired or cancelled invoice the page keeps that outcome and follows the payment. `elsewhere`: Quasar tracks the
     * transaction for another invoice that handed it over first and records this invoice's claim on it; the page
     * follows it with an error that says so, and offers no payment while Quasar decides.
     */
    const handOver = (
      keys: (string | null | undefined)[],
      txKey: string | null,
      status?: string,
      elsewhere = false,
    ) => {
      // Either says it: the answer may be older than the event that settled the invoice
      if (SETTLED.has(status ?? '') || SETTLED.has(get().invoiceStatus ?? '')) {
        const { error, txKey: shown } = get();
        if (error?.reason?.startsWith('submit_') && shown && keys.includes(shown)) update({ error: null });
        void api
          .view()
          .then((view) => {
            if (destroyed) return;
            showRead(view);
            onStatus(statusOfView(view), view);
          })
          .catch(() => {
            // The outcome stands
          });
        return;
      }
      handOvers += 1;
      handedOverAt = Date.now();
      adopted = false;
      // Added to the keys of a payment still on its way (a retried hand-over taken while the buyer paid again)
      ownKeys = [...ownKeys, ...keys.filter((key): key is string => Boolean(key)).map(keyOf)];
      rejectedAtHandOver = new Set(knownRejected.map(keyOf));
      const { invoiceStatus } = get();
      const closed = invoiceStatus && CLOSED.has(invoiceStatus) ? invoiceStatus : null;
      update({
        txKey,
        paymentOnTheWay: true,
        paymentSentInTime: null,
        error: elsewhere ? takenElsewhereError() : null,
        phase: closed ? phaseOfStatus(closed) : elsewhere ? 'unconfirmed' : 'confirming',
      });
      if (closed) followLate(closed, true);
      if (poll && streamLost && lateUntil === null && pollEvery > pollMs) {
        // A payment is on its way now: the calm reads are over
        clearInterval(poll);
        poll = null;
        startPolling();
      }
      watch();
    };

    /**
     * Hands Quasar a transaction the wallet sent ({@link CheckoutState.submit}), and again while it gets no answer.
     * `before` is the phase a refusal goes back to.
     */
    const sendHandOver = async (
      params: { txKey: string; from?: string; connectorType?: string; methodId?: string; replaces?: string },
      before: CheckoutPhase,
    ): Promise<boolean> => {
      const body = {
        txKey: params.txKey,
        ...(params.from ? { from: params.from } : {}),
        ...(params.connectorType ? { connectorType: params.connectorType } : {}),
        ...(params.methodId ? { methodId: params.methodId } : {}),
        ...(params.replaces ? { replaces: params.replaces } : {}),
      };
      // Kept in the tab first: a page closed before Quasar answers hands it over on the next load
      keepHandOver(body);
      // An invoice already settled keeps its outcome on the page: Quasar records the transaction for the merchant
      const quiet = () => SETTLED.has(get().invoiceStatus ?? '');
      // An expired or cancelled one keeps it too, and follows the payment once Quasar records it
      const closed = () => CLOSED.has(get().invoiceStatus ?? '');
      // The invoice took all the transactions it follows, and the wallet has sent this one: it may have paid, so no second
      // payment. Quasar keeps its hash for the merchant, and the buyer contacts the merchant. Kept in the tab: Quasar does not
      // say so on the next load, where the page would otherwise offer the payment again
      const refusedForGood = (txKey: string) => {
        if (!quiet()) {
          update({ txKey, error: invoiceFullError(), ...(closed() ? {} : { phase: 'unconfirmed' as const }) });
        }
        offerAgain(0);
      };
      // Quasar keeps the hash of a transaction the chain shows paying the merchant, and one just sent is not on chain yet
      const offerAgain = (attempt: number) => {
        const pause = REFUSED_OFFERED_AGAIN_MS[attempt];
        if (pause === undefined || destroyed) return;
        const timer = setTimeout(() => {
          submitRetries.delete(body.txKey);
          if (destroyed) return;
          api.submit(body).then(
            (taken) => {
              if (destroyed) return;
              forgetHandOver(body.txKey);
              handOver([body.txKey], body.txKey, taken?.status);
            },
            () => offerAgain(attempt + 1),
          );
        }, pause);
        submitRetries.set(body.txKey, timer);
      };
      // A hash named on the unconfirmed page changes nothing there until Quasar has recorded it: the page says what it says about the
      // payment, and the form that named it stays to show a refusal
      const named = before === 'unconfirmed';
      /**
       * Whether Quasar refused the hand-over without a word about the transaction. A hash the buyer typed there is no sent
       * payment: refused for want of its sender, it is not kept.
       */
      const saysNothingOfIt = (error: unknown) => {
        const code = error instanceof QuasarSDKError ? (error.code ?? '') : '';
        return NOT_ABOUT_THE_TRANSACTION.has(code) || (!named && MORE_THAN_THE_HASH.has(code));
      };
      if (!quiet() && !closed() && !named) update({ phase: 'submitting', error: null });
      // The same transaction handed over again: this hand-over replaces its retries
      clearTimeout(submitRetries.get(body.txKey));
      submitRetries.delete(body.txKey);
      try {
        const taken = await api.submit(body);
        forgetHandOver(body.txKey);
        handOver([body.txKey], body.txKey, taken?.status);
        return true;
      } catch (error) {
        if (takenElsewhere(error)) {
          // Another invoice handed it over first: it may still pay this one, so no second payment
          forgetHandOver(body.txKey);
          handOver([body.txKey], body.txKey, undefined, true);
          return false;
        }
        if (tooManyPayments(error)) {
          refusedForGood(body.txKey);
          return false;
        }
        if (saysNothingOfIt(error)) {
          // Kept for the next load: it says nothing of the money that left the wallet, so no second payment
          if (!quiet()) {
            update({
              txKey: body.txKey,
              error: submitFailedError(),
              ...(closed() ? {} : { phase: 'unconfirmed' as const }),
            });
          }
          return false;
        }
        if (!retryable(error)) {
          forgetHandOver(body.txKey);
          if (named && !nonceStillOpen) return false;
          // A hash the buyer named was refused, which says nothing of the nonce. `NameTransaction` says it was refused
          if (nonceStillOpen && !quiet()) update({ ...shutByNonce(), ...(closed() ? {} : { phase: 'unconfirmed' }) });
          else if (!quiet()) fail(error, before === 'submitting' ? 'awaitingPayment' : before);
          return false;
        }
        // The wallet sent the transaction and Quasar has not recorded it: never offer to pay again meanwhile
        if (!quiet()) {
          update({
            txKey: body.txKey,
            ...(nonceStillOpen ? shutByNonce() : { error: retryingError() }),
            ...(closed() ? {} : { phase: 'unconfirmed' as const }),
          });
        }
        const retryUntil = Date.now() + SUBMIT_RETRY_FOR_MS;
        /** Whether the page still waits for this hand-over: the retry error of this transaction is shown. */
        const waiting = () =>
          (get().error?.reason === 'submit_retrying' || Boolean(nonceStillOpen)) && get().txKey === body.txKey;
        const retry = (attempt: number) => {
          const pause = SUBMIT_RETRY_MS[Math.min(attempt, SUBMIT_RETRY_MS.length - 1)];
          if (destroyed) return;
          if (Date.now() + pause > retryUntil) {
            // Given up: the page stops promising to keep trying. The hand-over stays kept for the next load
            if (waiting()) update(nonceStillOpen ? shutByNonce() : { error: submitFailedError() });
            return;
          }
          const timer = setTimeout(() => {
            submitRetries.delete(body.txKey);
            if (destroyed) return;
            api
              .submit(body)
              .then((taken) => {
                if (destroyed) return;
                forgetHandOver(body.txKey);
                handOver([body.txKey], body.txKey, taken?.status);
              })
              .catch((again: unknown) => {
                if (destroyed) return;
                if (retryable(again)) return retry(attempt + 1);
                if (saysNothingOfIt(again)) {
                  if (waiting()) update({ error: submitFailedError() });
                  return;
                }
                if (tooManyPayments(again)) {
                  // The page follows a newer payment by now: this one must not take its place
                  if (waiting()) refusedForGood(body.txKey);
                  else forgetHandOver(body.txKey);
                  return;
                }
                forgetHandOver(body.txKey);
                // Another invoice handed it over first: followed while the page still waits for this hand-over
                if (takenElsewhere(again)) {
                  if (waiting()) handOver([body.txKey], body.txKey, undefined, true);
                  return;
                }
                // Refused: say why where the page still waits for this hand-over (the buyer may pay again then)
                if (!waiting()) return;
                if (nonceStillOpen) {
                  update(shutByNonce());
                  return;
                }
                const refusal = errorOf(again);
                const phaseOfRefusal = PHASE_OF_REFUSAL[refusal.code];
                const now = get().phase;
                update({
                  error: refusal,
                  ...(phaseOfRefusal
                    ? { phase: phaseOfRefusal }
                    : now === 'unconfirmed'
                      ? retryPhase(get().invoiceStatus)
                      : {}),
                });
              });
          }, pause);
          submitRetries.set(body.txKey, timer);
        };
        retry(0);
        return false;
      }
    };

    /**
     * Hands over again, oldest first, the transactions kept for the checkout that Quasar has not recorded (the page
     * closed or reloaded before it answered, in this tab or another); the ones Quasar lists already (rejected, or among
     * the payments sent in time) are forgotten, and so are the ones kept too long ({@link HAND_OVER_KEPT_MS}).
     */
    const resendKept = (view: CheckoutView) => {
      const kept = keptHandOvers();
      // Rewritten without what was kept too long or cannot be read
      keepHandOvers(kept);
      if (kept.length === 0) return;
      const listed = new Set([...(view.invoice.rejectedTxKeys ?? []), ...(view.invoice.onTimeTxKeys ?? [])].map(keyOf));
      const unsent = kept.filter(({ txKey }) => !listed.has(keyOf(txKey))).sort((a, b) => a.at - b.at);
      for (const { txKey } of kept) if (listed.has(keyOf(txKey))) forgetHandOver(txKey);
      void (async () => {
        for (const entry of unsent) {
          if (destroyed) return;
          await sendHandOver(entry, get().phase);
        }
      })();
    };

    return {
      phase: 'loading',
      checkout: null,
      invoiceStatus: null,
      methodId: null,
      payer: null,
      consentGiven: false,
      payerProof: 'not_needed',
      confirmedWallets: [],
      quote: null,
      payeeCheck: null,
      locale: null,
      txKey: null,
      paymentOnTheWay: false,
      invoicePaymentOnTheWay: false,
      paymentCountsUntil: null,
      invoicePaymentUnresolved: false,
      paymentSentInTime: null,
      followingUntil: null,
      txHash: null,
      error: null,
      receiptUrl: null,
      clockSkewMs: 0,
      paymasterUrl: null,
      logoUrl: null,

      load: async () => {
        const attempt = ++loadAttempt;
        update({ phase: 'loading', error: null });
        try {
          const view = await api.view();
          // Drop stale or post-destroy reads before committing state or starting late tracking / polling
          if (destroyed || attempt !== loadAttempt) return;
          const { invoice } = view;
          const rejections = rejectionsOf(invoice);
          if (rejections) knownRejected = rejections.flatMap(({ keys }) => keys);
          lastPaid = invoice.amountPaid;
          let phase = phaseOfView(view, Date.now());
          let error: CheckoutError | null = null;
          // A payment of the invoice is on its way (the page was reloaded or reopened): follow it, offer no payment
          const onItsWay = (invoice.pendingPayments ?? 0) > 0 && UNSETTLED.has(invoice.status);
          if (onItsWay && !get().paymentOnTheWay) adopt();
          if (onItsWay && PAYABLE.has(invoice.status) && OFFERING.has(phase)) phase = 'confirming';
          const latest = rejections?.[0];
          const unresolved = unresolvedOf(invoice);
          const reopenable = invoice.status === 'open' || invoice.status === 'underpaid' || CLOSED.has(invoice.status);
          if (rejections) nonceStillOpen = openNonceSpent(rejections);
          if (!onItsWay && !get().paymentOnTheWay && reopenable) {
            // No plain payment while the latest one may still arrive or moved money without a final word
            let check = false;
            if (unverifiedOf(invoice)) {
              // Coin reached the invoice's own address inside a contract's call, which Quasar cannot confirm: the merchant
              // checks it. No payment, and never "nothing was charged", also on an expired invoice
              error = unverifiedArrivalError();
              check = true;
              if (CLOSED.has(invoice.status)) phase = 'unconfirmed';
            } else if (nonceStillOpen) {
              error = endedError(nonceStillOpen);
              check = true;
            } else if (latest && !latest.final && !resolvedSince(latest, invoice)) {
              // The latest payment may still have gone through: the buyer checks the wallet before paying again
              error = endedError(latest);
              // Past its first day, and the closing still reads it: "Quasar does not check this payment again" would be false
              if (RE_READ_REASONS.has(latest.reason ?? '') && !latest.rechecked && recheckedOf(invoice)) {
                error = { ...error, stillRead: true };
              }
              check = true;
            } else if (latest?.reason === 'unresolved_after_24h') {
              // Final for Quasar, which stopped reading it, and no word about the money: a payment sped up in the wallet has
              // another hash than the one followed. A plain Pay here would take the money twice
              error = endedError(latest);
              check = true;
            } else if (unresolved) {
              // A payment Quasar stopped counting as on its way, but may still arrive
              error = unconfirmedError(undefined, recheckedOf(invoice));
              check = true;
            } else if (latest?.movedMoney) {
              // The latest transaction does not pay the invoice, and may have moved money
              error = endedError(latest);
            }
            if (check && OFFERING.has(phase)) phase = 'unconfirmed';
          }
          if (invoice.unresolvedPayments !== undefined) quasarRechecks = recheckedOf(invoice);
          update({
            checkout: view,
            invoiceStatus: invoice.status,
            locale: invoice.locale,
            quote: view.quote,
            clockSkewMs: clockSkewOf(view.quote?.answeredAt) ?? get().clockSkewMs,
            methodId: view.quote?.methodId ?? get().methodId,
            payer: view.quote?.payer ?? get().payer,
            invoicePaymentOnTheWay: (invoice.pendingPayments ?? 0) > 0,
            invoicePaymentUnresolved: unresolved,
            paymentCountsUntil: invoice.paymentCountsUntil ?? null,
            phase,
            error,
          });
          if (adopted && CLOSED.has(invoice.status)) followLate(invoice.status);
          watch();
          resendKept(view);
        } catch (error) {
          if (destroyed || attempt !== loadAttempt) return;
          update({ phase: 'error', error: errorOf(error) });
        }
      },

      selectMethod: (methodId, options) => {
        const { quote, phase, error } = get();
        const drop = quote && quote.methodId !== methodId;
        update({
          methodId,
          error: options?.keepError ? error : null,
          ...(drop ? { quote: null, phase: phase === 'awaitingPayment' ? 'selectMethod' : phase } : {}),
        });
      },

      setPayer: (payer) => {
        const { quote, phase, invoiceStatus, checkout, error } = get();
        const drop = quote && quote.payer !== payer;
        // What the last wallet refused is not about this one
        const forget = payer !== get().payer && isRefusalOfWallet(error) ? { error: null } : {};
        // The rest of an underpaid invoice has no methods to go back to, and its outcome reads the amounts of the quote
        const rest = (invoiceStatus ?? checkout?.invoice.status) === 'underpaid';
        // Refused wallets are refused one by one: nothing else leaves `blocked`, whose screen would go on naming this
        // wallet under the refusal of the last one, and only a reload got out
        const unblocked =
          phase === 'blocked' && payer !== null && payer !== get().payer
            ? { phase: (rest ? 'underpaid' : 'selectMethod') as CheckoutPhase, quote: rest ? quote : null }
            : {};
        if (drop && rest) {
          update({ payer, ...forget, phase: phase === 'awaitingPayment' ? 'underpaid' : phase, ...unblocked });
          return;
        }
        update({
          payer,
          ...forget,
          ...(drop ? { quote: null, phase: phase === 'awaitingPayment' ? 'selectMethod' : phase } : {}),
          ...unblocked,
        });
      },

      clearError: () => update({ error: null }),

      setConsentGiven: (given) => update({ consentGiven: given, error: null }),

      releaseQuote: () => {
        const { phase, invoiceStatus, checkout } = get();
        if (phase !== 'awaitingPayment') return;
        // The rest of an underpaid invoice has no methods to go back to, and its outcome reads the amounts of the quote
        if ((invoiceStatus ?? checkout?.invoice.status) === 'underpaid') update({ error: null, phase: 'underpaid' });
        else update({ quote: null, error: null, phase: 'selectMethod' });
      },

      requestQuote: async () => {
        const { methodId, payer, phase, checkout, consentGiven, invoiceStatus } = get();
        if (!methodId) {
          update({ error: { code: 'method_required', message: 'Choose a payment method first' } });
          return null;
        }
        // The first payment of an underpaid invoice gave the consent
        const rest = (invoiceStatus ?? checkout?.invoice.status) === 'underpaid';
        if (checkout?.consent?.required && !consentGiven && !rest) {
          update({ error: { code: 'consent_required', message: 'Tick the consent of the checkout first' } });
          return null;
        }
        if (get().payerProof === 'required' || get().payerProof === 'confirming') {
          // The wallet confirms the invoice before the price: Quasar would refuse the quote
          update({
            error: {
              code: 'payer_proof_required',
              message: 'Confirm the paying wallet with a free signature first',
            },
          });
          return null;
        }
        const attempt = ++quoteAttempt;
        update({ phase: 'quoting', error: null });
        const settledMeanwhile = () => {
          const status = get().invoiceStatus;
          return status !== null && !PAYABLE.has(status);
        };
        // The page goes back to the invoice's outcome, which nothing else would bring back: a final invoice has no events
        const outcomeStands = () => {
          const status = get().invoiceStatus;
          if (status) update({ phase: phaseOfStatus(status), error: null });
          return null;
        };
        // The buyer changed wallets or the method meanwhile: the answer is about the last ones, whose page is gone. The page
        // goes back to the choice, as nothing else would take it out of 'quoting'
        const choiceChanged = () => {
          if (get().payer === payer && get().methodId === methodId) return false;
          if (get().phase === 'quoting') update({ phase: rest ? 'underpaid' : 'selectMethod' });
          return true;
        };
        try {
          const quote = await api.quote({
            methodId,
            ...(payer ? { payer } : {}),
            ...(checkout?.consent && consentGiven && !rest ? { consentGiven: true } : {}),
          });
          if (destroyed || attempt !== quoteAttempt) return null;
          // The invoice settled meanwhile: its outcome stands, and nothing follows it any more
          if (settledMeanwhile()) return outcomeStands();
          if (choiceChanged()) return null;
          // Only advance from 'quoting': concurrent SSE/poll or submission transitions (such as 'unconfirmed',
          // 'confirming', 'paid', or 'underpaid') must not be clobbered by a late quote response.
          if (get().phase !== 'quoting') return null;
          // An engine that does not say when it answered has just locked a first price. The rest of an underpaid invoice
          // keeps the time of its first price: its age is no skew, and would make every countdown that much longer
          const answeredAt = quote.answeredAt ?? (rest ? null : quote.lockedAt);
          update({
            quote,
            phase: get().invoicePaymentOnTheWay ? 'confirming' : 'awaitingPayment',
            clockSkewMs: clockSkewOf(answeredAt) ?? get().clockSkewMs,
          });
          return quote;
        } catch (error) {
          // A wallet Quasar wants confirmed first, although the checkout did not say so (read before the method changed)
          if (error instanceof QuasarSDKError && error.code === 'payer_proof_required' && payer) {
            proofDemanded.add(payer);
          }
          if (destroyed || attempt !== quoteAttempt) return null;
          if (settledMeanwhile()) return outcomeStands();
          if (choiceChanged()) return null;
          const refusal = errorOf(error);
          // Quasar follows a payment of the invoice this page did not hand over: so does the page, and it says how it ended
          if (refusal.code === 'payment_on_its_way') adopt();
          await askedNow(error);
          // The same questions again: the invoice may have settled, and the buyer chosen another way, during that read
          if (destroyed || attempt !== quoteAttempt) return null;
          if (settledMeanwhile()) return outcomeStands();
          if (choiceChanged()) return null;
          if (get().phase !== 'quoting') return null;
          // The rest has no methods to go back to, and its outcome says why, what the payment step has no text for
          if (rest && !LEAVES_REST.has(refusal.code)) update({ error: refusal, phase: 'underpaid' });
          else fail(error, phase === 'quoting' ? 'selectMethod' : phase);
          return null;
        }
      },

      confirmPayer: async (sign) => {
        const { payer } = get();
        if (!payer) {
          update({ error: { code: 'payer_required', message: 'Connect the paying wallet first' } });
          return false;
        }
        if (get().payerProof === 'confirmed' || get().payerProof === 'not_needed') {
          update({ error: null });
          return true;
        }
        const { payerProofMessage, payerProof } = api;
        if (!payerProofMessage || !payerProof) {
          update({
            error: {
              code: 'request_failed',
              message: 'The checkout calls cannot confirm a wallet (payerProofMessage)',
            },
          });
          return false;
        }
        // A new attempt replaces the one under way: its prompt may never answer (the buyer closed it)
        const attempt = ++proofAttempt;
        signingPayer = payer;
        update({ error: null });
        /** Ends the confirmation: `known` is what Quasar recorded, `failure` why it did not. */
        const end = (known: KnownProof | null, failure?: unknown) => {
          if (known) confirmedHere.push(known);
          const latest = attempt === proofAttempt;
          if (latest) signingPayer = null;
          if (destroyed) return;
          // A replaced attempt's late answer only records the proof: the page belongs to the latest one
          // So does a failure of a wallet confirmed meanwhile (an earlier prompt's late signature): nothing is wrong
          // And a failure of a wallet the buyer left: the page shows another one by now
          if (failure === undefined || !latest || get().payer !== payer || payerProofOf(get()) === 'confirmed')
            update({});
          else if (failure instanceof Error && failure.name === 'PayerProofDeclined') {
            update({ error: { code: 'payer_proof_declined', message: PROOF_DECLINED } });
          } else fail(failure, get().phase);
        };
        try {
          const request = await payerProofMessage({ payer });
          // Confirmed already (another tab): on its network at least
          if (request.proven) {
            end({ payer: request.payer, chainId: request.chainId });
            return true;
          }
          // Never open a wallet signature prompt after destroy, replacement, or switching away from this payer
          if (destroyed || attempt !== proofAttempt || get().payer !== payer) {
            end(null);
            return false;
          }
          let signature: string;
          try {
            signature = await sign(request.message, request);
          } catch (refusal) {
            const declined = new Error(refusal instanceof Error ? refusal.message : String(refusal));
            declined.name = 'PayerProofDeclined';
            throw declined;
          }
          const proof = await payerProof({ payer, message: request.message, signature });
          end(proof);
          return true;
        } catch (error) {
          end(null, error);
          return false;
        }
      },

      abandonConfirmation: () => {
        // The attempt under way is no longer the latest: its late signature still counts, its late refusal says nothing
        proofAttempt++;
        signingPayer = null;
        update({});
      },

      setBuyer: async (buyer, buyerOptions = {}) => {
        update({ error: null });
        try {
          const view = await api.buyer({ buyer, ...(buyerOptions.company ? { company: true } : {}) });
          update({ checkout: view, phase: phaseOfView(view, Date.now()) });
          return true;
        } catch (error) {
          // Quasar asks for the details no more: the answer to them was lost on its way, another page of the link sent
          // them, or the merchant turned the question off. Nothing the buyer could type would be taken: the page goes on
          const asked = await askedNow(error);
          if (asked && !asked.buyer.required) {
            update({ phase: phaseOfView(asked, Date.now()) });
            return true;
          }
          fail(error, get().phase);
          return false;
        }
      },

      setLocale: async (locale) => {
        const before = get().locale;
        // Only the language changes. The buyer often switches to read the very text that says "do not pay again", and
        // without its error the page would offer to pay
        update({ locale });
        try {
          await api.locale(locale);
          return true;
        } catch {
          update({ locale: before });
          return false;
        }
      },

      submit: (params) => sendHandOver(params, get().phase),

      relay: async (signature) => {
        const phase = get().phase;
        update({ phase: 'submitting', error: null });
        try {
          const relayed = await api.relay(signature);
          handOver([relayed.userOpHash, relayed.txHash], relayed.txHash ?? null);
          return true;
        } catch (error) {
          // Quasar may have sent the transfer before its answer was lost: the buyer checks before paying again
          fail(error, leftOpen(error) ? 'unconfirmed' : phase === 'submitting' ? 'awaitingPayment' : phase);
          return false;
        }
      },

      relayFromPage: async (signature, send) => {
        const phase = get().phase;
        update({ phase: 'submitting', error: null });
        let authorized: RelayAuthorized;
        try {
          authorized = await api.authorizeRelay(signature);
        } catch (error) {
          // An engine older than the route sends the relay itself. Only a route it does not have: a 404 that names
          // itself (`checkout_not_found`) is Quasar's answer, and the old route would hide it behind its own 404
          if (error instanceof QuasarSDKError && error.status === 404 && error.code === undefined) {
            update({ phase });
            return get().relay(signature);
          }
          // Quasar was only asked to allow the call: nothing left the page, whatever became of the answer, and asked again
          // Quasar answers the same call. So the page goes back to the payment, unless an event took it further meanwhile:
          // what that event said (the invoice is paid, coin reached its address) is why nothing is to be paid now
          if (get().phase === 'submitting') fail(error, phase === 'submitting' ? 'awaitingPayment' : phase);
          return false;
        }
        let userOpHash: string;
        try {
          userOpHash = await send(authorized);
        } catch (error) {
          // Never roll back a settled, closed, or concurrently transitioned phase if something moved out of 'submitting'
          const status = get().invoiceStatus;
          if (status && (SETTLED.has(status) || CLOSED.has(status))) {
            if (UNDER_WAY.has(get().phase)) update({ phase: phaseOfStatus(status) });
          } else if (get().phase === 'submitting') {
            // Nothing left the page: the buyer may try again, and Quasar answers the same call
            update({ phase: phase === 'submitting' ? 'awaitingPayment' : phase });
          }
          throw error;
        }
        handOver([userOpHash], null);
        return true;
      },

      payAgain: () => {
        // A payment that left the wallet and may still pay the invoice: the merchant or Quasar decides, not the buyer
        if (get().phase !== 'unconfirmed' || keepsPaymentShut(get().error) || nonceStillOpen) return;
        update({ error: null, ...retryPhase(get().invoiceStatus) });
      },

      destroy: () => {
        destroyed = true;
        for (const timer of submitRetries.values()) clearTimeout(timer);
        submitRetries.clear();
        stopWatching();
      },
    };
  });

  // Every new quote has its payee checked before the page may show its address: the check of an earlier quote that
  // ends late is dropped. A quote read again with the same content (the rest of an underpaid invoice comes anew with
  // every read of the invoice) keeps the verdict, so the page does not drop the price for a new check each time
  let checkedQuote: CheckoutQuote | null = null;
  let checkedKey: string | null = null;
  const checkPayee = (quote: CheckoutQuote | null) => {
    checkedQuote = quote;
    if (!quote) {
      checkedKey = null;
      if (store.getState().payeeCheck) store.setState({ payeeCheck: null });
      return;
    }
    const key = payeeKeyOf(quote);
    const previous = store.getState().payeeCheck;
    if (key === checkedKey && previous) {
      store.setState({ payeeCheck: { ...previous, quote } });
      return;
    }
    checkedKey = key;
    store.setState({ payeeCheck: { quote, status: 'checking' } });
    void checkQuotePayee(quote, options.payee).then(
      (result) => {
        if (destroyed || checkedKey !== key || !checkedQuote) return;
        store.setState({ payeeCheck: { quote: checkedQuote, ...result } });
      },
      () => {
        // Fail closed on unexpected verification errors so the checkout never stalls in 'checking' or leaks an
        // unhandled rejection.
        if (destroyed || checkedKey !== key || !checkedQuote) return;
        store.setState({ payeeCheck: { quote: checkedQuote, status: 'refused', reason: 'payee_unverified' } });
      },
    );
  };
  store.subscribe((state) => {
    if (state.quote !== checkedQuote) checkPayee(state.quote);
  });

  return store;
}
