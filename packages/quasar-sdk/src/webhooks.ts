/**
 * @file Verification of Quasar webhooks: the HMAC-SHA256 signature of the raw body and the time deliveries were sent;
 * and the types of their bodies.
 */

import type {
  ArrivalScreeningIncomplete,
  Invoice,
  InvoiceArrivalAddress,
  InvoicePayment,
  InvoiceSettlement,
  InvoiceUnverifiedArrival,
  PaymentScreeningIncomplete,
  PaymentsEnvironment,
  Refund,
} from './modules/payments/types';

/** The header that carries the signature of a webhook: the hex HMAC-SHA256 of the raw body, keyed with the secret. */
export const WEBHOOK_SIGNATURE_HEADER = 'x-quasar-signature';

/** `apiVersion` of payment webhook bodies. */
export const PAYMENT_WEBHOOK_VERSION = 'payments.v1';

/** Types of payment webhook events. */
export type PaymentWebhookEventType =
  | 'invoice.issued'
  | 'invoice.processing'
  | 'invoice.paid'
  | 'invoice.underpaid'
  | 'invoice.needs_review'
  | 'invoice.transfer_unmatched'
  | 'invoice.transfer_unmatched_voided'
  | 'invoice.payment_accepted'
  | 'invoice.expired'
  | 'invoice.cancelled'
  | 'invoice.refunded'
  | 'invoice.partially_refunded'
  | 'invoice.replaced'
  | 'refund.confirmed'
  | 'refund.failed'
  | 'refund.reverted'
  | 'payment.reverted'
  | 'payment.unverified';

/**
 * What a review is about (`data.review` of `invoice.needs_review`): an invoice paid in a way that waits for your
 * decision. The money is already in your wallet: the status does not mean that TUWA has it. `reason` (`late`, `aml`,
 * `quote_expired`, `unverified_arrival`), its transaction (`txHash`) and network (`chainId`) and whether it came late
 * (`late`). The wallets that sent the money are in `data.payments`, with every transfer credited to the invoice so far
 * (`senders`). Accept the payment with {@link PaymentsModule.acceptPayment} or refund it; a refund to a wallet AML blocks now is refused (`sender_blocked`), and while a sanctions list names a wallet that
 * sent it, it is neither accepted nor refunded (`sender_sanctioned`; with AML off, by the record of an earlier
 * screening of the app). `unverified_arrival`: coin reached the invoice's own address or your payout wallet inside a
 * contract call, which Quasar cannot confirm, and nothing tells who sent it; check it in a block explorer and accept it
 * (its transaction, when one names the address, is `txHash`). In an AML mode that screens, Quasar screens the
 * addresses that transaction shows instead (`transactionAddresses`), and while a sanctions list names one of them, the
 * coin is not accepted (`arrival_sanctioned`; with AML off, by the screening made when the coin was held). No refund
 * goes back through Quasar without a sender.
 */
export interface PaymentWebhookReview {
  /** Why the payment needs review; `null` when Quasar did not record why. */
  reason: 'late' | 'aml' | 'quote_expired' | 'unverified_arrival' | null;
  /** The transaction of the payment. */
  txHash: string | null;
  /** CAIP-2 chain of the transaction; Quasar versions before November 10, 2026 leave it out. */
  chainId?: string | null;
  /** It arrived after the invoice expired or was cancelled, or was handed over after `dueAt`. */
  late?: true;
  /**
   * `unverified_arrival`: the addresses its transaction shows (the address that sent the transaction, the one it was
   * sent to, the smart accounts of its user operations), each with its roles and what its screening found when the
   * coin was held. Absent when Quasar found no transaction of the coin.
   */
  transactionAddresses?: InvoiceArrivalAddress[];
  /**
   * `aml`: set when the payment came from more wallets than Quasar screens: the others were not screened, so check them
   * yourself (`senders` of `data.payments`) before you accept the payment. `unverified_arrival`: set when the transaction
   * holds user operations of more smart accounts than Quasar screens, so the coin is not accepted in an AML mode that
   * screens (`arrival_screening_incomplete`).
   */
  screeningIncomplete?: PaymentScreeningIncomplete | ArrivalScreeningIncomplete;
}

/**
 * A transfer that reached the invoice's address without being tied to it by proof (`data.unmatchedTransfer` of
 * `invoice.transfer_unmatched`): it paid nothing and the invoice stays as it was. It is a record of its own, which you
 * refund as a whole ({@link PaymentsModule.refundUnmatchedTransfer}): to the wallet that sent it, or to the address the
 * buyer gives you when a contract or several wallets sent it (`senders`). `reason` is `payer_mismatch` (another wallet
 * than the one the quote was for), `payer_unconfirmed` (the quoted wallet never confirmed the invoice),
 * `reference_missing` (a Solana Pay transfer without the invoice's reference whose amount does not tie it to the invoice
 * either), `already_paid`, `quote_changed` or `too_many_parts`.
 */
export interface PaymentWebhookUnmatchedTransfer {
  /** Not set: the transfer waits for its refund. */
  voided?: undefined;
  /** The unmatched transfer ({@link UnmatchedTransfer}). */
  id: string | null;
  /** Its transaction. */
  txHash: string | null;
  /** CAIP-2 chain of the transaction; Quasar versions before November 10, 2026 leave it out. */
  chainId?: string | null;
  /** What it carried, in base units of its token. */
  amount: string | null;
  /** The wallets that sent it. */
  senders: string[];
  /** Why it is tied to no invoice. */
  reason:
    | 'payer_mismatch'
    | 'payer_unconfirmed'
    | 'reference_missing'
    | 'already_paid'
    | 'quote_changed'
    | 'too_many_parts'
    | null;
  /** It arrived after the invoice expired or was cancelled. */
  late?: true;
  /**
   * Set when AML blocked a wallet that sent it: the reasons of the most serious of the screenings of the wallets that
   * sent the transfer, then each sanction of another of those wallets. Whether it can still go back through Quasar:
   * {@link UnmatchedTransfer.screeningBlocksRefund} and {@link UnmatchedTransfer.screeningSanctioned}.
   */
  screening?: { status: 'blocked'; reasons: unknown[] };
}

/**
 * An unmatched transfer Quasar voided (`data.unmatchedTransfer` of `invoice.transfer_unmatched_voided`): the same
 * transaction was proven to pay another invoice of yours since (`paidInvoice`), so there is nothing to refund.
 */
export interface PaymentWebhookUnmatchedTransferVoided {
  /** The unmatched transfer. */
  id: string | null;
  /** Always `true`. */
  voided: true;
  /** Its transaction. */
  txHash: string | null;
  /** CAIP-2 chain of the transaction; Quasar versions before November 10, 2026 leave it out. */
  chainId?: string | null;
  /** The invoice the transaction paid instead. */
  paidInvoice: string | null;
}

/**
 * A coin on review whose transaction showed an address on a sanctions list and that was left out when the merchant
 * accepted the rest (`data.excludedArrivals` of `invoice.payment_accepted`). It is not credited to the invoice, never
 * counted in `data.payments` or `invoice.settlement.amountPaid`, and not sent back through Quasar.
 */
export interface PaymentWebhookExcludedArrival {
  /** Ledger event ID of the arrival. */
  id: string;
  /** CAIP-2 chain of the coin. */
  chainId: string;
  /** The address it reached. */
  address: string;
  /** What reached it, in base units of the coin; `null` when Quasar could not read it. */
  amount: string | null;
  /** The block it arrived in. */
  blockNumber: string;
  /** Its transaction, when one names the address. */
  txHash: string | null;
  /** Always `true`: marks that this coin was not credited to the invoice. */
  notCredited: true;
}

/**
 * The body of a payment webhook (`payments.v1`). `id`, `type` and `createdAt` are those of the ledger event, so
 * deduplicate by `id`; `data.invoice` is the invoice when the delivery was sent, so a retry carries its current state.
 * Deliveries keep no order of their own: order the events of an invoice by `seq`.
 */
export interface PaymentWebhookEvent {
  /** Event ID: the same for every delivery and retry of the event. */
  id: string;
  /** Always `event`. */
  object: 'event';
  /** Always `payments.v1`. */
  apiVersion: typeof PAYMENT_WEBHOOK_VERSION;
  /** What happened. */
  type: PaymentWebhookEventType;
  /** When it happened (ISO 8601). */
  createdAt: string;
  /**
   * Its number in the ledger of its invoice: order the events of an invoice by it. Left out by Quasar versions before
   * November 2026.
   */
  seq?: number;
  /** When this delivery was sent; signed with the body, it lets {@link verifyWebhook} refuse old replays. */
  sentAt: string;
  /** Live or test. */
  environment: PaymentsEnvironment;
  /** What the event is about. */
  data: {
    /** The invoice now. */
    invoice?: Invoice;
    /** The payment, once the invoice has one. */
    settlement?: InvoiceSettlement;
    /**
     * Every transfer credited to the invoice so far, on `invoice.paid`, `invoice.underpaid`, `invoice.needs_review`
     * and `invoice.payment_accepted`: an invoice paid in parts has several. On `invoice.payment_accepted` and
     * `invoice.paid`, only accepted coins appear here (coins left out with `excludeArrivals` appear only in
     * `excludedArrivals`).
     */
    payments?: InvoicePayment[];
    /**
     * On `invoice.payment_accepted` when one or more coins on review with a standing sanctions finding were left out on
     * acceptance (`excludeArrivals`): each left-out coin, marked `notCredited: true`. Left-out coins are never counted
     * in `payments` or `invoice.settlement.amountPaid`.
     */
    excludedArrivals?: PaymentWebhookExcludedArrival[];
    /**
     * The refund of a refund event. One of mode `excess` sends back the overpaid excess alone: no
     * `invoice.refunded`, `invoice.partially_refunded` or credit note follows it. Closing a short refund without
     * sending the rest (`failureReason` `amount_short_closed`) never emits `refund.confirmed`; when it issues a credit
     * note and updates the invoice status, `invoice.partially_refunded` or `invoice.refunded` carries this refund with
     * `status` `failed`, `failureReason` `amount_short_closed`, `creditNoteNumber`, `deliveredCryptoAmount` and
     * `deliveredAmount`.
     */
    refund?: Refund;
    /**
     * Why AML holds the payment, on a review by AML: the reasons of the most serious of the screenings of the wallets
     * its transfer came from, then each sanction of another of those wallets.
     */
    aml?: { decision: 'block'; reasons: unknown[] };
    /** What `invoice.needs_review` is about. */
    review?: PaymentWebhookReview;
    /**
     * The transfer of `invoice.transfer_unmatched` and `invoice.transfer_unmatched_voided`. The refund of an unmatched
     * transfer names it in `refund.unmatchedTransfer`.
     */
    unmatchedTransfer?: PaymentWebhookUnmatchedTransfer | PaymentWebhookUnmatchedTransferVoided;
    /**
     * The transaction to check, in `payment.reverted`, `refund.reverted` (a confirmed refund the network dropped: the
     * refund stays, and Quasar takes no second refund for it; a refund of the invoice's payment keeps its credit note,
     * if it has one, and the invoice waits for review with `reviewReason` `refund_reverted`, while a refund of an
     * unmatched transfer, named in `refund.unmatchedTransfer`, has no credit note and marks no invoice) and
     * `payment.unverified`.
     */
    transaction?: { txHash: string | null; chainId: string | null };
    /**
     * The coin of `payment.unverified`, as the invoice lists it among its `unverifiedArrivals`: the address it reached
     * (the invoice's own or your payout wallet), the amount in base units (`null` when Quasar could not tell), the
     * block, the transaction that names the address (`null` for coin Quasar found by the balance of the address),
     * `dust` on coin under 1% of what the quote asked for, which does not change the invoice, and `otherAsset` on coin
     * of another asset or network than the quote asked for, which pays nothing, with that asset and what the quote
     * asked for when it was told (`quoted`). `transactionAddresses`
     * names the addresses that transaction shows, each with its roles and what its screening found. Absent when the
     * event names no coin and tells of a payment by `transaction` alone: a native coin a smart wallet sent inside its
     * own call, to check and record by hand, or a payment the network confirmed that Quasar could not check for a day
     * (`reason` `settlement_failed` in the `data` of its step in the invoice's ledger). Do not record the second by hand
     * yet, nor ask the buyer to pay again: Quasar tries again once a day until 30 days after it first saw the
     * transaction, and sends the events of the payment once it can.
     * Quasar versions before December 9, 2026 leave it out.
     */
    arrival?: InvoiceUnverifiedArrival;
    /**
     * Nothing proves that the money stayed: `invoice.expired` of an invoice whose payment was still on its way or lost
     * sight of, or whose network could not be read; `refund.failed` of a refund whose transaction may still land. Check
     * before selling the goods on or paying again.
     */
    mightHaveLanded?: true;
    /**
     * On `invoice.expired` and `invoice.cancelled` once you marked the coin the invoice waited for you on as not a
     * payment of it, which sends no webhook of its own: the invoice expired as its due date had passed, or is cancelled
     * again as it was before the coin came (a second `invoice.cancelled`, told from the first by this mark). An invoice
     * that is open again is told by no webhook.
     */
    notAPayment?: true;
    /**
     * On `invoice.expired` of an invoice that expired while its payment page could not start new payments (the node had
     * paused them): the buyer may have been unable to pay. Issue a new invoice if they still want to.
     */
    checkoutPaused?: true;
    /**
     * On `refund.confirmed` when the merchant confirmed the refund manually without on-chain verification by Quasar.
     * Omitted when Quasar verified the refund transaction on-chain.
     */
    byHand?: true;
  };
}

/** The body of a transaction webhook: a synced Pulsar transaction reached a final status. */
export interface TransactionWebhookEvent {
  /** Key of the Pulsar transaction. */
  txKey: string;
  /** Its on-chain hash, when it has one. */
  hash?: string;
  /** Final status: `Success`, `Failed` or `Replaced`. */
  status: string;
  /** The same as `status`; also sent in the `x-quasar-event` header. */
  action: string;
  /** The `type` of the Pulsar transaction. */
  txType?: string;
  /** Its chain: the EVM chain ID (`"1"`) or the Solana CAIP-2 chain ID. */
  chainId: string;
  /** Unix time in seconds when the webhook was created. */
  timestamp: number;
  /**
   * When this delivery attempt was sent (ISO 8601), signed with the body. Quasar engines released before Payments omit
   * it; {@link verifyWebhook} then checks `timestamp`.
   */
  sentAt?: string;
  /** The `payload` of the Pulsar transaction. */
  metadata?: unknown;
  /**
   * With `status` `Replaced`: the hash of the transaction that took its place. For a Safe transaction, the `safeTxHash`
   * of the one executed instead. Left out when Quasar could not find it (`replacedReason` `unknown`).
   */
  replacedTxHash?: string;
  /**
   * With `status` `Replaced`: what took its place. `repriced`: the same transaction with higher fees, so what it did
   * happened there; `cancelled`: a transfer of nothing to the sender, so it did not happen; `replaced`: any other
   * transaction; `unknown`: one Quasar could not find.
   */
  replacedReason?: 'repriced' | 'cancelled' | 'replaced' | 'unknown';
  /**
   * With `status` `Failed`: the network has not said that the transaction failed. Quasar stopped following it without an
   * answer, for example as the RPC provider of the app did not let the network be read, or no node showed it for a day.
   * It may have gone through, or still may: look it up in a block explorer before it is sent again. Left out of a
   * transaction that cannot have gone through, such as one that reverted or whose Solana blockhash expired, and by
   * older Quasar engines.
   */
  mightHaveLanded?: true;
  /**
   * The Payments invoice the transaction pays, or `null` for one that pays none. This field, `amlStatus` and
   * `amlRiskScore` are sent for a transaction that pays an invoice, or whose sender the app has screened.
   */
  appInvoiceId?: string | null;
  /**
   * What the AML check of the sender found: `passed`, `flagged`, `failed` (it could not be made), `pending`, or
   * `not_applicable` when the app screens nobody.
   */
  amlStatus?: 'not_applicable' | 'pending' | 'passed' | 'flagged' | 'failed' | null;
  /** `"100"` when the check flagged the sender, else `"0"`; `null` while there is no result. */
  amlRiskScore?: string | null;
}

/** A verified webhook body: a payment event or a transaction webhook. Tell them apart with {@link isPaymentWebhookEvent}. */
export type QuasarWebhook = PaymentWebhookEvent | TransactionWebhookEvent;

/** The `type` (and the `x-quasar-event` header) of the test event of an endpoint. */
export const WEBHOOK_TEST_EVENT = 'webhook.test';

/**
 * The test event an owner or admin of the organization sends to an endpoint from its page in the Quasar dashboard (Send
 * test event). It is signed and sent like a real event, with its own `sentAt`, so {@link verifyWebhook} checks it like
 * any delivery; it is free, tried once and never sent again. Answer it with 2xx and act on nothing: tell it apart with
 * {@link isWebhookTestEvent} before reading a body as a payment event or a transaction webhook.
 */
export interface WebhookTestEvent {
  /** The ID of the test event (`evt_test_…`). */
  id: string;
  object: 'event';
  type: typeof WEBHOOK_TEST_EVENT;
  /** When the test was sent from the dashboard (ISO 8601). */
  createdAt: string;
  /** When this delivery was sent (ISO 8601), signed with the body. */
  sentAt: string;
  /** The environment of the endpoint's app. */
  environment: 'live' | 'test';
  data: {
    /** The endpoint the test went to. */
    endpointId: string;
    /** Its app. */
    appId: string;
  };
}

/** Why {@link verifyWebhook} refused a delivery. */
export type QuasarWebhookErrorCode =
  'missing_secret' | 'missing_signature' | 'invalid_signature' | 'invalid_body' | 'invalid_options' | 'stale';

/** Error thrown by {@link verifyWebhook}: answer the delivery with 400 (or 401) and do not act on it. */
export class QuasarWebhookError extends Error {
  /** Why the delivery was refused. */
  public readonly code: QuasarWebhookErrorCode;

  /**
   * Creates the error.
   *
   * @param code - Why the delivery was refused.
   * @param message - What to log.
   */
  constructor(code: QuasarWebhookErrorCode, message: string) {
    super(message);
    this.name = 'QuasarWebhookError';
    this.code = code;
  }
}

/** What {@link verifyWebhook} takes. */
export interface VerifyWebhookParams {
  /** The request body exactly as received, before any parsing: a string or its bytes. */
  body: string | Uint8Array;
  /** The value of the `x-quasar-signature` header. */
  signature: string | null | undefined;
  /** The signing secret of the webhook endpoint. */
  secret: string;
  /**
   * How far the send time may be from now, in seconds: a finite number above 0, or `false` to turn the check off
   * (`0`, a negative number, `NaN` or `Infinity` throw `invalid_options`). Defaults to `300`. The send time is
   * `sentAt`; a transaction webhook of an engine that sends no `sentAt` is checked by its `timestamp`, the time it was
   * created, which its retries reuse, so a retry later than the tolerance is refused.
   */
  toleranceSeconds?: number | false;
  /** The current time, for tests. Defaults to now. */
  now?: Date;
}

const DEFAULT_TOLERANCE_SECONDS = 300;

/** The hex HMAC-SHA256 of the bytes, with Web Crypto (Node.js 20+, edge runtimes, browsers). */
async function hmacHex(secret: string, bytes: Uint8Array): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, bytes as BufferSource));
  return Array.from(mac, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Compares two strings in time that depends only on their length. */
function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return difference === 0;
}

/**
 * When a delivery was sent, in milliseconds (`NaN` when the body has no valid time), and the field it was read from:
 * `sentAt`, set on every attempt; a transaction webhook of an engine that sends no `sentAt` has only `timestamp`, in
 * seconds, set when the webhook was created and reused by its retries.
 */
function sendTime(event: QuasarWebhook | WebhookTestEvent): { field: 'sentAt' | 'timestamp'; time: number } {
  if (isPaymentWebhookEvent(event) || isWebhookTestEvent(event) || event.sentAt != null) {
    return { field: 'sentAt', time: typeof event.sentAt === 'string' ? Date.parse(event.sentAt) : NaN };
  }
  const { timestamp } = event;
  return {
    field: 'timestamp',
    time: typeof timestamp === 'number' && Number.isFinite(timestamp) ? timestamp * 1000 : NaN,
  };
}

/**
 * Whether a verified webhook is a payment event (`apiVersion: 'payments.v1'`) rather than a transaction webhook.
 *
 * @param event - A body returned by {@link verifyWebhook}.
 * @returns `true` for a payment event.
 */
export function isPaymentWebhookEvent(event: QuasarWebhook | WebhookTestEvent): event is PaymentWebhookEvent {
  return (event as PaymentWebhookEvent).apiVersion === PAYMENT_WEBHOOK_VERSION;
}

/**
 * Whether a verified webhook is the test event of the endpoint (Send test event in the Quasar dashboard), which a
 * receiver answers with 2xx and acts on nothing. Check it first: a test event is neither a payment event nor a
 * transaction webhook.
 *
 * @param event - A body returned by {@link verifyWebhook}.
 * @returns `true` for a test event.
 */
export function isWebhookTestEvent(event: unknown): event is WebhookTestEvent {
  return (
    typeof event === 'object' &&
    event !== null &&
    (event as { type?: unknown }).type === WEBHOOK_TEST_EVENT &&
    (event as { apiVersion?: unknown }).apiVersion === undefined
  );
}

/**
 * Verifies a Quasar webhook and returns its body. Checks the signature (`x-quasar-signature`, the hex HMAC-SHA256 of
 * the raw body keyed with the endpoint's signing secret) in constant time, parses the body and refuses a delivery
 * whose send time (`sentAt`, falling back to `timestamp` for older transaction webhooks) is further from now than
 * `toleranceSeconds` (a replay of an old delivery). Uses Web Crypto, so it runs in Node.js 20+, edge runtimes and
 * Workers. Payment events are delivered at least once: deduplicate them by `id`. A verified event says that Quasar sent
 * it, not that it is about your order: before you ship, compare the total, the currency and the environment with what
 * you saved of the invoice as you issued it, and see that no person issued it in the dashboard (`issuedBy`).
 *
 * @param params - The raw body, the signature header, the secret and the tolerance.
 * @returns The body: a {@link PaymentWebhookEvent} or a {@link TransactionWebhookEvent}, or the test event of the
 *   endpoint, a {@link WebhookTestEvent} (tell it with {@link isWebhookTestEvent}).
 * @throws {QuasarWebhookError} `missing_secret`, `missing_signature`, `invalid_signature`, `invalid_body` (not a
 *   JSON object), `invalid_options` (an invalid `toleranceSeconds`) or `stale` (an event outside the tolerance or
 *   missing its send time).
 *
 * @example
 * ```ts
 * import { isPaymentWebhookEvent, isWebhookTestEvent, verifyWebhook } from '@tuwaio/quasar-sdk';
 *
 * import { findOrder, shipOrder } from '@/lib/orders'; // your own code
 *
 * export async function POST(request: Request) {
 *   try {
 *     const event = await verifyWebhook({
 *       body: await request.text(),
 *       signature: request.headers.get('x-quasar-signature'),
 *       secret: process.env.QUASAR_WEBHOOK_SECRET ?? '',
 *     });
 *     // Send test event of the dashboard: answered, and nothing else
 *     if (isWebhookTestEvent(event)) return new Response(null, { status: 204 });
 *     if (isPaymentWebhookEvent(event) && event.type === 'invoice.paid') {
 *       const { invoice } = event.data;
 *       const order = await findOrder(invoice?.metadata?.orderId);
 *       // An order ID says nothing of the amount: another invoice can carry the same ID, with another amount
 *       if (
 *         order &&
 *         invoice?.total === order.total && // '49.00'
 *         invoice.currency === order.currency && // 'EUR'
 *         event.environment === order.environment && // 'live' or 'test'
 *         invoice.issuedBy !== 'dashboard' // your server issued it; missing when Quasar does not know
 *       ) {
 *         await shipOrder(order.id); // once: the same event can come again
 *       } else {
 *         console.warn('No order was shipped, look at the invoice', invoice?.number);
 *       }
 *     }
 *     return new Response(null, { status: 204 });
 *   } catch {
 *     return new Response(null, { status: 400 });
 *   }
 * }
 * ```
 */
export async function verifyWebhook(params: VerifyWebhookParams): Promise<QuasarWebhook | WebhookTestEvent> {
  const { body, signature, secret, toleranceSeconds = DEFAULT_TOLERANCE_SECONDS, now = new Date() } = params;
  if (
    toleranceSeconds !== false &&
    (typeof toleranceSeconds !== 'number' || !Number.isFinite(toleranceSeconds) || toleranceSeconds <= 0)
  ) {
    throw new QuasarWebhookError('invalid_options', 'toleranceSeconds must be a finite number above 0, or false');
  }
  // An invalid Date yields NaN in Math.abs(NaN - time) > limit (false), which would silently bypass replay checks
  if (toleranceSeconds !== false && (!(now instanceof Date) || !Number.isFinite(now.getTime()))) {
    throw new QuasarWebhookError('invalid_options', 'now must be a valid Date');
  }
  if (!secret) throw new QuasarWebhookError('missing_secret', 'No signing secret to verify the webhook with');
  if (!signature)
    throw new QuasarWebhookError('missing_signature', `The ${WEBHOOK_SIGNATURE_HEADER} header is missing`);

  const bytes = typeof body === 'string' ? new TextEncoder().encode(body) : body;
  const expected = await hmacHex(secret, bytes);
  if (!sameText(signature.trim().toLowerCase(), expected)) {
    throw new QuasarWebhookError('invalid_signature', 'The signature does not match the body');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(typeof body === 'string' ? body : new TextDecoder().decode(body));
  } catch {
    throw new QuasarWebhookError('invalid_body', 'The body is not JSON');
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new QuasarWebhookError('invalid_body', 'The body is not a webhook');
  }

  const event = parsed as QuasarWebhook | WebhookTestEvent;
  if (toleranceSeconds !== false) {
    const { field, time } = sendTime(event);
    if (Number.isNaN(time)) throw new QuasarWebhookError('stale', `The event carries no valid send time (${field})`);
    if (Math.abs(now.getTime() - time) > toleranceSeconds * 1000) {
      throw new QuasarWebhookError(
        'stale',
        `The event was sent outside the ${toleranceSeconds} s tolerance (${field})`,
      );
    }
  }
  return event;
}
