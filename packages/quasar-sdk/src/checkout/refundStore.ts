/**
 * @file The headless refund store: a merchant refunds a payment from a connected wallet in the browser.
 */

import { createStore, type StoreApi } from 'zustand/vanilla';

import { QuasarSDKError } from '../core/errors';
import type { Refund, RefundParams, RefundPreview, RefundStart, SubmitRefundParams } from '../modules/payments/types';
import { browserLocalStorage } from './browserStorage';
import type { CheckoutError, CheckoutHandOverStorage } from './store';

/**
 * Where a refund stands: `idle`; `requesting` (Quasar prices it); `awaitingTransfer` (send `instructions` from the
 * merchant's wallet, then {@link RefundState.submit}); `submitting`; `confirming` (Quasar follows the transaction);
 * `confirmed` (its credit note issued, where one comes: none for a refund of the overpaid excess alone, of a transfer
 * tied to no invoice or on an invoice a correction replaced) or `failed` (it ended with nothing refunded:
 * `refund.status` is `failed`, or `withdrawn` for a refund taken back).
 */
export type RefundPhase =
  'idle' | 'requesting' | 'awaitingTransfer' | 'submitting' | 'confirming' | 'confirmed' | 'failed';

/** A refund transaction the wallet sent, kept until Quasar has recorded it (or refused it for good). */
export interface SentRefundTransaction {
  /** The transaction (hash or Solana signature). */
  txHash: string;
  /** The wallet that sent it, which may not be the one connected now. */
  from: string;
}

/** A request to a wallet to send a refund that nobody saw answered ({@link RefundState.unansweredRequests}). */
export interface UnansweredRefundRequest {
  /** The request, as {@link RefundState.walletAsked} named it. */
  id: string;
  /** The refund it was asked to send. */
  refundId: string;
  /** A transaction Quasar found on the network that may be its answer: the refund left then, and asking again pays twice. */
  txHash?: string;
  /**
   * The wallet that sent it, where Quasar says so: hand the transaction over with it ({@link RefundState.submit}). It is
   * never kept in the browser.
   */
  from?: string;
  /**
   * How that refund stands, where Quasar says it. One of another refund that still waits (`requested`) is in its place: the
   * merchant refunds the invoice in parts.
   */
  refundStatus?: Refund['status'];
}

/** A request to a wallet to send a refund, as Quasar tells of it while nobody saw it answered ({@link RefundWithRequests}). */
export interface RefundAskedInWallet {
  /** The request, as the page that made it named it. */
  id: string;
  /** When the wallet was asked (ISO 8601). */
  at: string;
  /** Who asked it. */
  actor: string;
}

/**
 * A refund with the requests to a wallet to send it, for the calls that tell of them: those of the Quasar dashboard. The
 * merchant API answers a `Refund` without them.
 */
export interface RefundWithRequests extends Refund {
  /**
   * The requests nobody saw answered, the oldest first: the wallet may have sent the refund, or may still send it. A
   * refund that is sent already has one too, while another request for it is open.
   */
  askedInWallet?: RefundAskedInWallet[];
}

/** A refund transaction for {@link RefundState.submit}, with the request to the wallet it answers. */
export interface RefundSubmission extends SubmitRefundParams {
  /**
   * The request ({@link AskedWallet.id}): another one of the refund stays open then. Without it every request to send this
   * refund counts as answered. Quasar is told it only where it was told of the request.
   */
  requestId?: string;
}

/** What {@link RefundStoreOptions.askWallet} tells Quasar before a wallet is asked to send a refund. */
export interface RefundWalletRequest {
  /** The request. The same ID again is the same request, said once more because the answer to it was lost. */
  id: string;
  /** The requests nobody saw answered that the merchant knows of: Quasar refuses this one because of any other. */
  seen: string[];
  /**
   * The transactions Quasar found for such requests that the merchant says were other payments. Left out where there are
   * none. Quasar refuses this request again because of any other it finds, also for one of `seen`.
   */
  dismissed?: string[];
  /** What the wallet is asked to send, in base units (`amount` of the instructions). */
  amount: string;
  /** The wallet. */
  from: string;
}

/** A request to a wallet that may be made now ({@link RefundState.askWallet}). */
export interface AskedWallet {
  /** The request: hand it to {@link RefundState.submit} with the transaction. */
  id: string;
  /** What to call once the wallet refused, with nothing sent. An error that does not say so is no answer. */
  answered: () => void;
}

/** An address a payment came from, one of several ({@link RefundQuestion.senders}). */
export interface RefundPayer {
  /** The address, on the network of the payment. */
  address: string;
  /**
   * What it sent, in base units of the asset of the payment (`symbol` and `decimals` of the question). Left out where
   * Quasar does not know what this address alone sent.
   */
  amount?: string;
  /**
   * A contract, such as a pool, a router or an exchange, that did not confirm the invoice as its payer: a refund sent
   * back to it may be lost. Show it, and do not offer it: a buyer who pays with a smart wallet gives its address.
   */
  contract?: true;
}

/**
 * What Quasar asks before it prepares a refund (`refund_destination_required`): where the refund goes. It prepares none
 * to a contract on its own, nor to one of several addresses a payment came from, nor to an address that a FinCEN
 * special measure or the app's own list names. Ask for the refund again with the merchant's answer
 * ({@link answerRefundQuestion}): another address, or, where there are `reasons`, the same one all the same.
 */
export interface RefundQuestion {
  /** The invoice of the refund. */
  invoiceId: string;
  /** What the refund was asked for with: the answer goes with the same. */
  params: RefundParams;
  /**
   * Why Quasar asks: `sender_is_contract` (the payment came from a contract, such as a pool, a router or an exchange,
   * and a refund sent back to it may be lost: the merchant asks the buyer for an address), `several_senders` (the
   * payment came from several addresses, `senders`, and Quasar cannot tell which of them is the buyer's: the merchant
   * asks the buyer, and answers with one of them or another address), `special_measure` (TUWA attributes the address to
   * an institution under a FinCEN special measure) or `merchant_list` (the app's own list of addresses it takes no money
   * from holds the address). `unknown` is a reason this version of the package does not know: an address answers it.
   */
  reason: 'sender_is_contract' | 'several_senders' | 'special_measure' | 'merchant_list' | 'unknown';
  /** The contract that sent the payment, with `sender_is_contract`. */
  sender?: string;
  /** The addresses the payment came from, the first to pay first, with `several_senders`: at most as many as Quasar names. */
  senders?: RefundPayer[];
  /** How many addresses the payment came from in all, those Quasar does not name included, with `several_senders`. */
  accounts?: number;
  /** The symbol of the asset of the amounts of `senders`, where there are any. */
  symbol?: string;
  /** The decimals of that asset. */
  decimals?: number;
  /**
   * Whether the refund can only be of the whole payment (one on review, the overpaid excess), with `several_senders`:
   * then the merchant cannot send a refund to each address.
   */
  mustBeWhole?: true;
  /** The address the refund would go to, with the other two reasons. */
  destination?: string;
  /**
   * What the merchant confirms to have the refund go to `destination` all the same (`confirmReasons` of
   * {@link RefundParams}): `fincen:<measure>`, `merchant:listed`. Empty where only another address answers.
   */
  reasons: string[];
  /** The institutions the special measures name, each once. */
  institutions: string[];
  /** Since when the app's own list holds `destination`, where it does (ISO 8601), beside a special measure too. */
  listedAt?: string;
  /** Why Quasar asks, in the reader's language, when the app said it: a window prefers it to its own words. */
  text?: string;
}

/** The state and actions of {@link createRefundStore}. */
export interface RefundState {
  /** Where the refund stands. */
  phase: RefundPhase;
  /** The refund, once asked for. */
  refund: RefundWithRequests | null;
  /** What to send where: chain, asset, recipient (`to` of the refund) and amount in base units. */
  instructions: RefundStart['instructions'] | null;
  /** Why the last action failed; cleared by the next one. */
  error: CheckoutError | null;
  /**
   * What Quasar asks before it prepares the refund, when {@link RefundState.start} or {@link RefundState.preview} was
   * refused with `refund_destination_required` and its details; nothing was asked for then. It stays while an answer to
   * it (`to` or `confirmReasons`) is looked at or refused for another reason, such as an address of another network
   * (`error` says why), and ends once the refund is asked for, with a request that answers nothing, and with
   * {@link RefundState.dropQuestion}.
   */
  question: RefundQuestion | null;
  /**
   * What {@link RefundState.refund} was asked for with through {@link RefundState.start}, the merchant's answer to
   * {@link RefundState.question} included: the same refund asked for again after it failed needs the same answer, and a
   * page knows by it whose address `to` of the refund is. `null` while nobody told this store, as Quasar does not say it:
   * a refund that came back, or one continued with {@link RefundState.resume} without it.
   */
  askedWith: RefundParams | null;
  /**
   * The transaction the wallet sent for this refund that Quasar has not recorded yet. While it is set, never ask a
   * wallet again: hand it over with {@link RefundState.submit}, or the buyer is refunded twice.
   */
  sentTransaction: SentRefundTransaction | null;
  /**
   * What a refund would send, through the option `preview`: nothing is asked for.
   *
   * @param invoiceId - The paid invoice, or one that needs review.
   * @param params - Amount (everything left when omitted), mode and reason.
   * @returns The preview; `null` without the option, or when it failed (`error` says why).
   */
  preview: (invoiceId: string, params?: RefundParams) => Promise<RefundPreview | null>;
  /**
   * Asks for a refund of an invoice through `request`. When a transaction sent for an earlier refund of the invoice was
   * not handed over, that refund comes back instead (`sentTransaction`), or is followed when Quasar recorded it after all;
   * for one that ended meanwhile the transaction is handed over first. Nothing new is asked for while Quasar does not say
   * what became of it.
   *
   * @param invoiceId - The paid invoice, or one that needs review.
   * @param params - Amount (everything left when omitted), mode and reason.
   * @returns Whether it was asked for or came back; `phase` is then `awaitingTransfer` (`confirming` when taken).
   */
  start: (invoiceId: string, params?: RefundParams) => Promise<boolean>;
  /**
   * Continues a refund that waits for its transaction (asked for earlier, or through the API).
   *
   * @param refund - The refund, `requested`.
   * @param instructions - What to send, as `request` returned it.
   * @param askedWith - What it was asked for with, when the app knows: it asked for the refund itself. Left out, the store
   *   keeps what it knows of this refund, and has `null` for another one ({@link RefundState.askedWith}).
   */
  resume: (refund: Refund, instructions: RefundStart['instructions'], askedWith?: RefundParams) => void;
  /**
   * Reads the refund again before a wallet is asked to send it. A window can stay open while the refund is withdrawn or sent
   * elsewhere, and a wallet asked then would pay out money nobody asks for any more. What it finds shows in `phase`. A
   * transaction the wallet sent for another refund of the same invoice, and Quasar has not recorded, is handed over
   * first: it may have paid this one. One sent for this refund from another tab of the browser comes into
   * `sentTransaction`.
   *
   * Side effects: one `get`, and one `submit` for each such transaction; follows a refund it finds submitted.
   *
   * @returns Whether a wallet may send the refund now: `false` when Quasar does not answer (`error` says so), as it cannot be
   * known then, and while `sentTransaction` holds a transaction already sent for it.
   */
  recheck: () => Promise<boolean>;
  /**
   * Hands over the refund transaction through `submit`, then follows the refund through `get` until it is final. The
   * transaction stays in `sentTransaction`, and in {@link RefundStoreOptions.handOverStorage}, until Quasar has recorded
   * it or refused it for good: a refusal of 4xx, other than one that says nothing about it (401, 403, 408, 425, 429, and
   * one that names no code, which is of a proxy before Quasar). After such a refusal the refund is read: `phase` says what
   * became of it, and `error` why the transaction was refused while it still waits. The money left the wallet all the
   * same, and Quasar does not show that transaction: a page tells its hash before it offers to send another.
   *
   * Where the answer got lost, Quasar may have recorded the transaction all the same: `phase` stays `submitting` while the
   * refund is read a second later, and once more two seconds after that. Only then it is back at `awaitingTransfer`, with
   * what went wrong in `error`.
   *
   * @param params - The transaction, the merchant wallet it was sent from, and the request it answers (`requestId`:
   *   {@link RefundState.askWallet} or {@link RefundState.walletAsked}). Without it every request to send this refund
   *   counts as answered.
   * @param refundId - Optional target refund ID when submitting a transaction whose prompt outlived a store switch or reset.
   * @returns Whether it was taken; `phase` is then `confirming`.
   */
  submit: (params: RefundSubmission, refundId?: string) => Promise<boolean>;
  /**
   * Asks Quasar, right before a wallet, whether it may be asked to send the refund, and tells it that it is: whoever opens
   * the refund on another device then learns that a wallet was asked, and a transaction of which a closed tab took the
   * hash along is looked for. Nothing else needs to be read between the button and the wallet: the answer is the refund as
   * it is now. `null` without the option `askWallet`: only this browser knows of the request then
   * ({@link RefundState.recheck} and {@link RefundState.walletAsked}). So it is with a Quasar that does not take such
   * requests yet, of which this action takes care itself.
   *
   * Side effects: one `askWallet`; what {@link RefundState.recheck} does, for a transaction of the invoice that Quasar has
   * not recorded and for a Quasar without such requests; `localStorage` as {@link RefundState.walletAsked}.
   *
   * @param from - The wallet to ask.
   * @param seen - The requests nobody saw answered that the merchant was told of, or that this page made.
   * @param dismissed - The transactions Quasar found for such requests (`txHash`) that the merchant says were other
   *   payments.
   * @returns The request to make now; `askedBefore`, with the requests that are not in `seen`: have the merchant look into
   *   the wallet, then ask again with them in `seen`. One of `seen` is there again once Quasar found its transaction
   *   (`txHash`): have the merchant record that, or say that it was another payment and ask again with it in `dismissed`.
   *   Or `null` when no wallet may be asked: `phase` says what became of the refund, or `error` why. After an answer that
   *   was lost, ask again: it is the same request to Quasar.
   */
  askWallet:
    | ((
        from: string,
        seen?: readonly string[],
        dismissed?: readonly string[],
      ) => Promise<AskedWallet | { askedBefore: UnansweredRefundRequest[] } | null>)
    | null;
  /**
   * Says that a wallet is asked to send the refund, for an app that gives the store no `askWallet`: call it right before the
   * request. The request is kept until it is answered, Quasar has the transaction that answers it, or thirty days have
   * passed: a tab closed while its wallet asked takes along the hash the wallet gives later, and nobody else would know that
   * the refund may have left.
   *
   * Side effects: `localStorage` under `quasar-sdk:refundRequests` ({@link RefundStoreOptions.handOverStorage}): the IDs
   * of the request, the refund and the invoice, and when it was asked. An entry older than thirty days is removed the
   * next time a refund store is created or reads it.
   *
   * @returns The ID of the request, and what to call once the wallet answered it: with a transaction handed to
   *   {@link RefundState.submit}, or with a refusal that says that nothing was sent. An error that does not say so is no
   *   answer.
   */
  walletAsked: () => AskedWallet;
  /**
   * The requests to a wallet to send this refund, or another one of its invoice, that nobody saw answered: from every tab of
   * the browser, and from anywhere where Quasar tells of them ({@link RefundState.askWallet}). Before a wallet is asked with
   * one of another page here, have the merchant look into the wallet: it may have sent the refund, or have the request open
   * still. With one here after the refund was sent, have them refuse it there: the buyer would be paid twice.
   *
   * @returns The requests, the oldest first.
   */
  unansweredRequests: () => UnansweredRefundRequest[];
  /**
   * Takes the refund back through the option `withdraw`, so that another one can be asked for in its place: Quasar holds
   * its amount until it is sent or taken back. `null` without the option. Takes back nothing a wallet may have sent
   * ({@link RefundState.unansweredRequests}).
   *
   * Side effects: one `withdraw`, and one {@link RefundState.recheck} when Quasar refuses.
   *
   * @returns Whether it was taken back, here or by somebody else before; `phase` is then `idle`. `false` for a refund that
   *   does not wait for its transaction, whose transaction the wallet sent (`sentTransaction`) or whose request nobody saw
   *   answered, and when Quasar keeps it: `error` says why, or `phase` what became of it.
   */
  withdraw: (() => Promise<boolean>) | null;
  /**
   * Stops reading the refund and keeps everything else, for when the window goes away. The answer to a call that is on its
   * way still counts, and no reading begins with it unless the window is back by then: {@link RefundState.keepFollowing}
   * says so, and so does a later `start`, `preview`, `resume`, `recheck`, `askWallet`, `submit` or `withdraw`.
   */
  stopFollowing: () => void;
  /**
   * The window is back after {@link RefundState.stopFollowing}, whatever `phase` it shows: the refund is read again while it
   * is `confirming`, at once or as soon as the call that is on its way says so.
   */
  keepFollowing: () => void;
  /** Leaves what Quasar asks unanswered, and what the last try was refused with: nothing is asked for. */
  dropQuestion: () => void;
  /** Stops following and returns to `idle`. */
  reset: () => void;
}

/**
 * Options of {@link createRefundStore}: the calls, which the app runs on its server with the secret key. A call
 * refuses by throwing: the `QuasarSDKError` of the SDK, or from an app's own route an `Error` with the `code` of the
 * refusal, its `status`, its further fields as `details` (without them Quasar cannot ask anything:
 * {@link RefundState.question}) and optionally `text`, what to show in the reader's language. A Server Action cannot
 * pass such an error to the browser: wrap it in {@link refundAction}. Any other error reads as `request_failed`: Quasar
 * did not answer. Pass the params of `request` and `preview` on whole: the answer to a question is in them (`to`,
 * `confirmReasons`).
 */
export interface RefundStoreOptions {
  /** Asks for the refund, for example a Server Action that calls `quasar.payments.refund`. */
  request: (invoiceId: string, params: RefundParams) => Promise<RefundStart | RefusedRefundCall>;
  /** Shows what a refund would send, for example through `quasar.payments.previewRefund`. Optional. */
  preview?: (invoiceId: string, params: RefundParams) => Promise<RefundPreview | RefusedRefundCall>;
  /** Hands over its transaction, for example through `quasar.payments.submitRefund`. */
  submit: (refundId: string, params: RefundSubmission) => Promise<Refund | RefusedRefundCall>;
  /** Reads the refund, for example through `quasar.payments.getRefund`. */
  get: (refundId: string) => Promise<Refund | RefusedRefundCall>;
  /**
   * Tells Quasar that a wallet is about to be asked to send the refund, and returns the refund, or refuses because of
   * another request nobody saw answered (`refund_asked_before`). Optional, together with `walletAnswered`: without it only
   * this browser knows of such a request, and the same refund opened on another device does not warn of it. The merchant API
   * has no call for it yet: the Quasar dashboard gives its own.
   */
  askWallet?: (refundId: string, request: RefundWalletRequest) => Promise<Refund | RefusedRefundCall>;
  /** Tells Quasar that the wallet refused such a request, with nothing sent. Nothing waits for its answer. */
  walletAnswered?: (refundId: string, requestId: string) => Promise<unknown>;
  /**
   * Takes back a refund that waits for its transaction, for example through `quasar.payments.withdrawRefund`. Optional:
   * without it a refund asked for can only be sent, and a window offers no way back to its amount.
   */
  withdraw?: (refundId: string) => Promise<Refund | RefusedRefundCall>;
  /** How often to read a refund being confirmed, in milliseconds. Defaults to `5000`. */
  pollMs?: number;
  /**
   * Where a transaction the wallet sent is kept until Quasar has recorded or refused it, so that a page closed or reloaded meanwhile
   * hands it over instead of having the wallet send the refund again, and a request to the wallet until it is answered
   * ({@link RefundState.walletAsked}). One Quasar found on the network itself is not kept. Defaults to the browser's `localStorage` (every tab of the browser: the refund
   * window opened again in a new tab hands over a transaction the closed one sent); `null` keeps them in memory only.
   * Entries that are not such transactions or requests are skipped.
   */
  handOverStorage?: CheckoutHandOverStorage | null;
}

/** What {@link refundAction} returns for a call Quasar refused. */
export interface RefusedRefundCall {
  /** The refusal: its `code`, HTTP `status`, message and further fields (`details`). */
  refused: { code: string; message: string; status?: number; details?: Record<string, unknown> };
}

/**
 * Whether an error is one of the SDK, whichever copy of it: `@tuwaio/payments-sdk` carries a copy of this package, whose class
 * is another one than that of a client from `@tuwaio/quasar-sdk`.
 */
const isSdkError = (error: unknown): error is QuasarSDKError =>
  error instanceof Error && error.name === 'QuasarSDKError';

/**
 * Wraps a call of the refund store for a Server Action: React passes no fields of a thrown error to the browser, so without it
 * every refusal reads as "Quasar did not answer". The action returns the refusal, and the store takes it as thrown.
 *
 * @param call - The call, for example `quasar.payments.refund` bound to its client.
 * @returns The same call, which returns a refusal of Quasar instead of throwing it. Any other error is thrown as it was.
 *
 * @example
 * ```ts
 * 'use server';
 * export const refundInvoice = refundAction((invoiceId: string, params: RefundParams) =>
 *   quasar.payments.refund(invoiceId, params),
 * );
 * ```
 */
export function refundAction<Args extends unknown[], Result>(
  call: (...args: Args) => Promise<Result>,
): (...args: Args) => Promise<Result | RefusedRefundCall> {
  return async (...args) => {
    try {
      return await call(...args);
    } catch (error) {
      if (!isSdkError(error) || !error.code) throw error;
      const { code, message, status, details } = error;
      return { refused: { code, message, status, ...(details && { details }) } };
    }
  };
}

/** The store {@link createRefundStore} returns: a vanilla Zustand store. */
export type RefundStore = StoreApi<RefundState>;

/** The `localStorage` entry of the refund transactions Quasar has not recorded yet. */
const HAND_OVERS_KEY = 'quasar-sdk:refundHandOvers';

/** The `localStorage` entry of the requests to a wallet to send a refund that nobody saw answered. */
const REQUESTS_KEY = 'quasar-sdk:refundRequests';
/** How long one is kept that nobody ever answers, in milliseconds. */
const REQUEST_KEPT_MS = 30 * 24 * 60 * 60_000;

/**
 * Such a request as kept: nothing of the wallet, nor of what it sends. The cookie policies of the apps name what stands
 * here: a field more is a line more in each of them.
 */
interface KeptRefundRequest extends UnansweredRefundRequest {
  invoiceId: string;
  /** When the wallet was asked (epoch milliseconds). */
  at: number;
}

/** Whether what the storage holds is a request, asked no more than thirty days ago. */
const isKeptRequest = (entry: Partial<KeptRefundRequest> | null): entry is KeptRefundRequest =>
  Boolean(
    entry &&
    [entry.id, entry.refundId, entry.invoiceId].every((id) => typeof id === 'string') &&
    typeof entry.at === 'number' &&
    Date.now() - entry.at < REQUEST_KEPT_MS,
  );

/**
 * How the ID of a request begins that Quasar was told of; that of another begins with the time. Quasar tells of these to
 * every browser itself: this one keeps them only to name one with the transaction of a page that was closed or reloaded.
 */
const TOLD = 'ask';
const isTold = (id: string) => id.startsWith(TOLD);
const newRequestId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;

/** Keeps the requests in the storage, or removes the entry with the last of them. Throws where the storage does. */
function keepRequests(storage: CheckoutHandOverStorage | null, entries: KeptRefundRequest[]): void {
  if (entries.length > 0) storage?.setItem(REQUESTS_KEY, JSON.stringify(entries));
  else storage?.removeItem(REQUESTS_KEY);
}

/** The requests kept in the storage. One older than thirty days, and what is no request, goes from it as it is read. */
function readKeptRequests(storage: CheckoutHandOverStorage | null): KeptRefundRequest[] {
  let requests: KeptRefundRequest[] = [];
  try {
    const text = storage?.getItem(REQUESTS_KEY) ?? null;
    if (text === null) return requests;
    let kept: unknown = null;
    try {
      kept = JSON.parse(text);
    } catch {
      // No list at all: it goes too
    }
    requests = Array.isArray(kept) ? kept.filter(isKeptRequest) : [];
    if (!Array.isArray(kept) || requests.length < kept.length) keepRequests(storage, requests);
  } catch {
    // A blocked or full storage: what was read of it counts
  }
  return requests;
}

/** How long a submitted refund is read every `pollMs`. */
const FOLLOW_CALMLY_AFTER_MS = 5 * 60_000;
/** How often it is read after that, in milliseconds. */
const CALM_READ_MS = 30_000;

/** A sent transaction as kept, with what it takes to show its refund again after a reload. */
interface KeptRefundTransaction extends SentRefundTransaction {
  refundId: string;
  invoiceId: string;
  instructions: RefundStart['instructions'];
}

/** Reads valid refund hand-overs from storage; malformed or unreadable entries are skipped. */
function readKeptRefundTransactions(storage: CheckoutHandOverStorage | null): KeptRefundTransaction[] {
  try {
    const kept: unknown = JSON.parse(storage?.getItem(HAND_OVERS_KEY) ?? '[]');
    if (!Array.isArray(kept)) return [];
    return kept.filter(
      (entry): entry is KeptRefundTransaction =>
        typeof entry === 'object' &&
        entry !== null &&
        typeof (entry as KeptRefundTransaction).refundId === 'string' &&
        typeof (entry as KeptRefundTransaction).invoiceId === 'string' &&
        typeof (entry as KeptRefundTransaction).txHash === 'string' &&
        typeof (entry as KeptRefundTransaction).from === 'string' &&
        typeof (entry as KeptRefundTransaction).instructions === 'object' &&
        (entry as KeptRefundTransaction).instructions !== null,
    );
  } catch {
    return [];
  }
}

/**
 * Returns a refund transaction already sent from this browser that Quasar has not recorded yet, if one is kept under
 * `quasar-sdk:refundHandOvers` for `refundId`.
 *
 * Side effects: reads `localStorage` (or the supplied storage) under `quasar-sdk:refundHandOvers`.
 *
 * @param refundId - The refund ID to look up.
 * @param storage - Storage to read from; defaults to the browser's `localStorage`, or `null` to read nothing.
 * @returns The saved transaction (`txHash` and `from`), or `null` when none is kept for this refund.
 */
export function keptRefundHandOver(
  refundId: string,
  storage: CheckoutHandOverStorage | null = browserLocalStorage(),
): SentRefundTransaction | null {
  const entry = readKeptRefundTransactions(storage).find((item) => item.refundId === refundId);
  return entry ? { txHash: entry.txHash, from: entry.from } : null;
}

/** Statuses that say nothing about the transaction: the session, a limit or a wait. It may still be taken. */
const NOT_ABOUT_THE_TRANSACTION = new Set([401, 403, 408, 425, 429]);

/**
 * Refusal codes where the sent transaction may already have landed or remain open, and that of a dashboard that does not
 * know the action: never drop it.
 */
const KEEP_SENT_TRANSACTION_CODES: ReadonlySet<string> = new Set([
  'refund_may_have_landed',
  'refund_operation_open',
  'not_found',
]);

/** The code {@link errorOf} gives an error that names none. */
const NO_CODE = 'request_failed';

/**
 * Whether Quasar itself refused: its refusals name a code. A bare 404 is of a proxy before it, which answers by itself
 * while the engine restarts; taken for a refusal, it dropped the hash of a refund that had left the wallet.
 */
const isRefusal = ({ status, code }: CheckoutError) =>
  status !== undefined && status >= 400 && status < 500 && code !== NO_CODE;

/** Whether Quasar refused a transaction for good, so that handing it over again cannot help. */
const refusedForGood = (error: CheckoutError) =>
  isRefusal(error) && !NOT_ABOUT_THE_TRANSACTION.has(error.status ?? 0) && !KEEP_SENT_TRANSACTION_CODES.has(error.code);

/** When a refund is read after an answer that got lost: a second later, and two seconds after that read. */
const LOST_ANSWER_READS_MS = [1_000, 2_000];

/**
 * How long each of those reads may take. A connection that went silent answers nothing until the app gives up on it, and
 * the merchant would wait all that time for the button that hands the transaction over again.
 */
const LOST_ANSWER_READ_LIMIT_MS = 5_000;

/** Whether Quasar said that it has no such refund: a 404 with another code speaks of something else. */
const saysGone = (error: CheckoutError) => error.status === 404 && error.code === 'refund_not_found';

/**
 * Whether a call is one this Quasar does not know yet: an engine answers a path it lacks with a 404 that names no code, and
 * a dashboard an action that is not on its list with a code of its own.
 */
const saysUnknownCall = (error: CheckoutError) =>
  error.status === 404 && (error.code === NO_CODE || error.code === 'not_found');

/**
 * The phase of a refund that ended. One taken back (`withdrawn`) has the phase of a failed one, and `refund.status` tells
 * them apart: a phase of its own would be one that the windows built on this store do not draw.
 */
const phaseOfEnded = (status: 'confirmed' | 'failed' | 'withdrawn'): RefundPhase =>
  status === 'confirmed' ? 'confirmed' : 'failed';

/** Whether two hashes are of one transaction: those of EVM networks read the same in either case, a Solana signature not. */
const isSameHash = (one: string | null, other: string) =>
  one === other || (other.startsWith('0x') && one?.toLowerCase() === other.toLowerCase());

/** Whether a refund was taken back: an engine without that status says that it failed because of it. */
const isTakenBack = (refund: Refund | null) =>
  refund?.status === 'withdrawn' || (refund?.status === 'failed' && refund.failureReason === 'withdrawn');

/** The answer of a call, or the refusal {@link refundAction} returned, thrown as the store takes refusals. */
function answerOf<Result>(answer: Result | RefusedRefundCall): Result {
  if (answer && typeof answer === 'object' && 'refused' in answer) {
    throw Object.assign(new Error(answer.refused.message), answer.refused);
  }
  return answer as Result;
}

/** The further fields of a refusal, as the error of the SDK, a Server Action or an app's own route carries them. */
function detailsOf(error: unknown): Record<string, unknown> {
  const details = (error as { details?: unknown } | null | undefined)?.details;
  return typeof details === 'object' && details !== null ? (details as Record<string, unknown>) : {};
}

function errorOf(error: unknown): CheckoutError {
  const { invoice } = detailsOf(error);
  const otherInvoice = typeof invoice === 'string' && { otherInvoice: invoice };
  if (isSdkError(error)) {
    return {
      code: error.code ?? NO_CODE,
      message: error.message,
      status: error.status,
      issues: error.issues,
      ...otherInvoice,
    };
  }
  const told = error as Partial<Pick<CheckoutError, 'code' | 'status' | 'text'>> | null | undefined;
  return {
    code: typeof told?.code === 'string' ? told.code : NO_CODE,
    message: error instanceof Error ? error.message : String(error),
    ...(typeof told?.status === 'number' && { status: told.status }),
    ...(typeof told?.text === 'string' && { text: told.text }),
    ...otherInvoice,
  };
}

/** The refund a refusal shows as it is now, where it does. */
const refundOf = (error: unknown): RefundWithRequests | null => {
  const { refund } = detailsOf(error) as { refund?: RefundWithRequests };
  return typeof refund?.id === 'string' && typeof refund.status === 'string' ? refund : null;
};

const isText = (value: unknown): value is string => typeof value === 'string' && value !== '';
/** The requests `refund_asked_before` names; what cannot be read is left out. */
const namedRequestsOf = (error: unknown): UnansweredRefundRequest[] => {
  const { requests } = detailsOf(error);
  return (Array.isArray(requests) ? requests : []).flatMap((entry: Partial<UnansweredRefundRequest> | null) => {
    const { id, refundId, txHash, from, refundStatus } = entry ?? {};
    if (!isText(id) || !isText(refundId)) return [];
    return [
      {
        id,
        refundId,
        ...(isText(txHash) && { txHash, ...(isText(from) && { from }) }),
        ...(isText(refundStatus) && { refundStatus }),
      },
    ];
  });
};

/** The refusals of a request to a wallet that say that the page no longer shows the refund as it is. */
const SAYS_READ_AGAIN: ReadonlySet<string> = new Set(['refund_not_waiting', 'refund_repriced']);
const textsOf = (value: unknown): string[] => (Array.isArray(value) ? value.filter(isText) : []);

/** The reasons of {@link RefundQuestion} this package has words for. */
const KNOWN_REASONS: ReadonlySet<unknown> = new Set<RefundQuestion['reason']>([
  'sender_is_contract',
  'several_senders',
  'special_measure',
  'merchant_list',
]);

/** Who paid, as a refusal with the reason `several_senders` names them; what cannot be read is left out. */
function payersOf(
  details: Record<string, unknown>,
): Pick<RefundQuestion, 'senders' | 'accounts' | 'symbol' | 'decimals' | 'mustBeWhole'> {
  const { accounts, symbol, decimals, mustBeWhole } = details;
  // An amount is read with its asset, or not at all
  const asset =
    isText(symbol) && Number.isInteger(decimals) && Number(decimals) >= 0
      ? { symbol, decimals: Number(decimals) }
      : null;
  const senders = (Array.isArray(details.senders) ? details.senders : []).flatMap(
    (entry: { address?: unknown; amount?: unknown; contract?: unknown } | null): RefundPayer[] => {
      const { address, amount, contract } = entry ?? {};
      if (!isText(address)) return [];
      return [
        {
          address,
          ...(asset && isText(amount) && /^\d+$/.test(amount) && { amount }),
          ...(contract === true && { contract }),
        },
      ];
    },
  );
  const counted = Number.isInteger(accounts) ? Number(accounts) : 0;
  return {
    senders,
    accounts: Math.max(counted, senders.length),
    ...asset,
    ...(mustBeWhole === true && { mustBeWhole }),
  };
}

/** What a refusal asks the merchant, or `null` when it asks nothing, or does not say why. */
function questionOf(error: unknown, invoiceId: string, params: RefundParams): RefundQuestion | null {
  const { code, text } = errorOf(error);
  if (code !== 'refund_destination_required') return null;
  const details = detailsOf(error);
  const { reason, sender, destination, reasons, measures, listedAt } = details;
  if (!isText(reason)) return null;
  // Another address answers whatever Quasar asks. What a reason of a later Quasar has to confirm, nobody could say here
  if (!KNOWN_REASONS.has(reason)) {
    return { invoiceId, params, reason: 'unknown', reasons: [], institutions: [], ...(text !== undefined && { text }) };
  }
  // One measure names one institution; two measures may name the same one
  const institutions = (Array.isArray(measures) ? measures : []).map(
    (entry: { measure?: { institution?: unknown } } | null) => entry?.measure?.institution,
  );
  return {
    invoiceId,
    params,
    reason: reason as RefundQuestion['reason'],
    ...(reason === 'several_senders' && payersOf(details)),
    ...(isText(sender) && { sender }),
    ...(isText(destination) && { destination }),
    reasons: textsOf(reasons),
    institutions: [...new Set(textsOf(institutions))],
    ...(isText(listedAt) && !Number.isNaN(Date.parse(listedAt)) && { listedAt }),
    ...(text !== undefined && { text }),
  };
}

/**
 * What asks for the refund again with the merchant's answer to {@link RefundState.question}: to another address, which
 * Quasar screens afresh, so nothing confirmed of an earlier one goes with it; or to the same address past every reason
 * Quasar named, which needs a question with `reasons`.
 *
 * @param question - What Quasar asks.
 * @param to - Another address of the network of the payment; left out, the refund to the same one is confirmed.
 * @returns The params for {@link RefundState.start} or {@link RefundState.preview}.
 *
 * @example
 * ```ts
 * const { question, start } = refunds.getState();
 * if (question) await start(question.invoiceId, answerRefundQuestion(question, addressOfTheBuyer));
 * ```
 */
export function answerRefundQuestion(question: RefundQuestion, to?: string): RefundParams {
  if (to === undefined) return { ...question.params, confirmReasons: question.reasons };
  const params = { ...question.params, to };
  delete params.confirmReasons;
  return params;
}

/**
 * Creates the headless refund of a payment from the merchant's connected wallet: ask for the refund, answering where it
 * goes when Quasar asks that first ({@link RefundState.question}), send its
 * `instructions` with the wallet (Pulsar or the wallet itself; the store sends nothing on-chain), hand over the
 * transaction, then follow the refund until Quasar confirms it and issues the credit note, where one comes
 * ({@link RefundPhase}). A refund asked for and not sent yet can be taken back, with the option `withdraw`. The secret key
 * never reaches the browser: the store calls `request`, `submit` and `get`, which the app runs on its server (Server
 * Actions or its own routes calling `quasar.payments`).
 *
 * Side effects: the calls the app supplies; `get` up to twice after a transaction whose answer got lost; while
 * `confirming`, `get` every `pollMs` for five minutes and every 30 seconds after that, until the refund is final, `reset` or `stopFollowing` is called, or a read answers 401, 403 or Quasar's own 404; `localStorage` under `quasar-sdk:refundHandOvers` for a sent transaction Quasar has not recorded, and under `quasar-sdk:refundRequests` for a request nobody saw answered
 * ({@link RefundStoreOptions.handOverStorage}).
 *
 * @param options - The calls and the poll interval.
 * @returns The store.
 *
 * @example
 * ```ts
 * import { createRefundStore } from '@tuwaio/quasar-sdk/checkout';
 *
 * // refundInvoice, submitRefund and getRefund are Server Actions calling quasar.payments
 * const refunds = createRefundStore({ request: refundInvoice, submit: submitRefund, get: getRefund });
 * await refunds.getState().start(invoiceId, { reason: 'Order cancelled' });
 * // Send refunds.getState().instructions with the wallet, then:
 * await refunds.getState().submit({ txHash, from: address });
 * ```
 */
export function createRefundStore(options: RefundStoreOptions): RefundStore {
  const pollMs = options.pollMs ?? 5_000;
  const { askWallet, withdraw } = options;
  let poll: ReturnType<typeof setTimeout> | null = null;
  /** Generation counter so a superseded `start()` call never commits over a newer `start()`, `resume()`, or `reset()`. */
  let startAttempt = 0;
  // The browser's, not the tab's: a tab closed before Quasar answered took its `sessionStorage` along, and the refund window
  // opened again in a new tab asked the wallet to send the refund a second time
  const storage = options.handOverStorage !== undefined ? options.handOverStorage : browserLocalStorage();

  const stop = () => {
    if (poll) clearTimeout(poll);
    poll = null;
  };
  /** Whether the window went away: nobody is left to see what is read, so the answer to a call on its way begins no reading. */
  let away = false;

  /** The kept transactions; entries that are not one (the browser keeps them across tabs and sessions) are skipped. */
  const keptTransactions = (): KeptRefundTransaction[] => readKeptRefundTransactions(storage);
  const writeKept = (entries: KeptRefundTransaction[]) => {
    try {
      if (entries.length > 0) storage?.setItem(HAND_OVERS_KEY, JSON.stringify(entries));
      else storage?.removeItem(HAND_OVERS_KEY);
    } catch {
      // A full or blocked storage: the transaction is kept while the page lives
    }
  };
  const forgetTransaction = (refundId: string) =>
    writeKept(keptTransactions().filter((entry) => entry.refundId !== refundId));

  // The requests a full or blocked storage did not take, and all of them without one: kept while the page lives
  let unkeptRequests: KeptRefundRequest[] = [];
  const requests = () => [...readKeptRequests(storage), ...unkeptRequests];
  const writeRequests = (entries: KeptRefundRequest[]) => {
    unkeptRequests = entries;
    try {
      keepRequests(storage, entries);
      if (storage) unkeptRequests = [];
    } catch {
      // They stay in memory
    }
  };
  // One that nobody answers goes with the first store made after its thirty days, whether or not anything is refunded
  readKeptRequests(storage);
  const forgetRequests = (over: (entry: KeptRefundRequest) => boolean) => {
    const all = requests();
    const others = all.filter((entry) => !over(entry));
    if (others.length < all.length) writeRequests(others);
  };
  const keepRequest = (id: string, { id: refundId, invoiceId }: Refund) =>
    writeRequests([...requests(), { id, refundId, invoiceId, at: Date.now() }]);
  /** Of a refund Quasar tells every request nobody saw answered: one it named before and tells no more is over. */
  const heardOf = ({ id, askedInWallet }: RefundWithRequests) => {
    if (!askedInWallet) return;
    for (const named of namedByQuasar.values()) {
      if (named.refundId === id && !askedInWallet.some((open) => open.id === named.id)) namedByQuasar.delete(named.id);
    }
  };
  // The requests Quasar named as it refused one: of a refund it tells only its own, and these may be of another one of the
  // invoice, or made since the page read this one
  const namedByQuasar = new Map<string, UnansweredRefundRequest & { invoiceId: string }>();
  /** A transaction Quasar found on the network itself: it finds it again, so the browser keeps no copy. */
  const isFoundByQuasar = (txHash: string) =>
    [...namedByQuasar.values()].some((named) => named.txHash !== undefined && isSameHash(named.txHash, txHash));
  // A request Quasar did not answer: it may have written it down, so it is asked the same once more, and never as of
  // another one, of which it would warn the merchant who made it
  let unheard: { id: string; refundId: string; from: string; amount: string } | null = null;
  // Remember each refund's invoiceId and instructions across reset/switch so a late submit(params, targetRefundId)
  // after a wallet prompt outlives a store reset can still persist the hand-over before calling options.submit.
  const knownRefunds = new Map<string, { invoiceId: string; instructions: RefundStart['instructions'] }>();
  const rememberRefund = (refund: Refund, instructions: RefundStart['instructions'] | null) => {
    if (instructions) knownRefunds.set(refund.id, { invoiceId: refund.invoiceId, instructions });
  };
  const persistKept = (
    refundId: string,
    invoiceId: string,
    instructions: RefundStart['instructions'],
    sentTransaction: SentRefundTransaction,
  ) => {
    writeKept([
      ...keptTransactions().filter((entry) => entry.refundId !== refundId),
      { refundId, invoiceId, instructions, ...sentTransaction },
    ]);
  };

  /**
   * Hands a transaction to Quasar, with the request it answers where Quasar was told of that one. `kept` is a transaction
   * this browser kept as its wallet sent it: it answers the last request kept for the refund. Of any other without a
   * request, such as one the merchant typed in, nobody knows which it answers. `unanswered` is given what the call threw:
   * it returns the refund where Quasar has the transaction all the same, or throws.
   */
  const record = async (
    refundId: string,
    { txHash, from, requestId }: RefundSubmission,
    { kept, unanswered }: { kept: boolean; unanswered?: (error: unknown) => Promise<RefundWithRequests> },
  ): Promise<RefundWithRequests> => {
    const told = (entry: KeptRefundRequest) => kept && entry.refundId === refundId && isTold(entry.id);
    const answers = requestId ?? requests().filter(told).at(-1)?.id;
    const call = async (params: RefundSubmission) =>
      answerOf<RefundWithRequests>(await options.submit(refundId, params));
    const named = answers !== undefined && isTold(answers) ? { txHash, from, requestId: answers } : null;
    try {
      const handed = named
        ? call(named).catch((error: unknown) => {
            // A Quasar gone back to one without such requests refuses the whole call for the ID, and the hash of money
            // that left would be forgotten with the refusal
            if (errorOf(error).status !== 400) throw error;
            return call({ txHash, from });
          })
        : call({ txHash, from });
      const taken = await (unanswered ? handed.catch(unanswered) : handed);
      // Of the requests Quasar was told of it tells every browser itself. Of the others, one that a kept transaction
      // answered was over as this browser kept it, and a transaction typed in may have answered any of them
      const any = requestId === undefined && !kept;
      forgetRequests((entry) => entry.refundId === refundId && (any || isTold(entry.id)));
      // Its answer is on record now, also where Quasar tells of no requests with it
      if (requestId !== undefined) namedByQuasar.delete(requestId);
      heardOf(taken);
      return taken;
    } catch (error) {
      // The transaction is handed over no more, and nothing is left to name with it
      if (named && refusedForGood(errorOf(error))) forgetRequests((entry) => entry.id === named.requestId);
      throw error;
    }
  };

  /**
   * Hands over what the wallet sent for a refund that is not the one on the page, and forgets it once Quasar has recorded
   * or refused it for good.
   *
   * @returns Whether Quasar recorded it, and why it did not hear of it when it may be handed over again.
   */
  const handOver = async (
    refundId: string,
    sent: RefundSubmission,
    { kept }: { kept: boolean } = { kept: true },
  ): Promise<{ recorded: boolean; unheard: CheckoutError | null }> => {
    const forget = () => {
      forgetTransaction(refundId);
      knownRefunds.delete(refundId);
    };
    try {
      await record(refundId, { txHash: sent.txHash, from: sent.from, requestId: sent.requestId }, { kept });
      forget();
      return { recorded: true, unheard: null };
    } catch (error) {
      const refused = errorOf(error);
      if (!refusedForGood(refused)) return { recorded: false, unheard: refused };
      forget();
      return { recorded: false, unheard: null };
    }
  };
  /**
   * What the wallet sent for the other refunds of the invoice of this one, such as one taken back while its request
   * stayed open in the wallet, and Quasar has not recorded: the money left, and Quasar alone can say which it pays.
   */
  const keptForOthers = ({ id, invoiceId }: Refund) =>
    keptTransactions().filter((entry) => entry.invoiceId === invoiceId && entry.refundId !== id);

  return createStore<RefundState>()((set, get) => {
    /**
     * The question these params answer: it stays until Quasar has looked at the answer. Params with no answer ask anew.
     */
    const answered = (invoiceId: string, { to, confirmReasons }: RefundParams): RefundQuestion | null => {
      const { question } = get();
      const answers = to !== undefined || confirmReasons !== undefined;
      return answers && question?.invoiceId === invoiceId ? question : null;
    };
    /** Why Quasar refused a refund, with what it asks first when it does. */
    const refusal = (error: unknown, invoiceId: string, params: RefundParams) => {
      const question = questionOf(error, invoiceId, params);
      return { error: errorOf(error), ...(question && { question }) };
    };

    /** What the wallet sent for the refund on the page and Quasar has not recorded: another tab may be the one that knows. */
    const sentFor = (refundId: string) => get().sentTransaction ?? keptRefundHandOver(refundId, storage);

    const follow = (refundId: string) => {
      stop();
      // It goes on from here once the window is back
      if (away) return;
      const since = Date.now();
      const readNext = () => {
        // A refund with no result yet can stay for days: past the first minutes a later answer costs the page nothing
        const wait = Date.now() - since < FOLLOW_CALMLY_AFTER_MS ? pollMs : Math.max(pollMs, CALM_READ_MS);
        const timer: ReturnType<typeof setTimeout> = setTimeout(() => {
          void options
            .get(refundId)
            .then(answerOf<RefundWithRequests>)
            .then(
              (refund) => {
                if (poll !== timer || get().refund?.id !== refundId) return;
                heardOf(refund);
                if (refund.status === 'confirmed' || refund.status === 'failed' || refund.status === 'withdrawn') {
                  stop();
                  set({ refund, phase: phaseOfEnded(refund.status) });
                } else {
                  set({ refund });
                  readNext();
                }
              },
              (error: unknown) => {
                if (poll !== timer) return;
                // A session that ended or a refund that is gone: reading again cannot help
                const told = errorOf(error);
                if (told.status === 401 || told.status === 403 || (told.status === 404 && isRefusal(told))) stop();
                else readNext();
              },
            );
        }, wait);
        poll = timer;
      };
      readNext();
    };

    /**
     * The window is back, as `keepFollowing` says and as each call of the page shows: an app may open it again with that call
     * alone. The store itself reads a refund with `readAgain`, which says nothing of a window.
     */
    const windowIsBack = () => {
      away = false;
      const { phase, refund } = get();
      if (phase === 'confirming' && refund && !poll) follow(refund.id);
    };

    /**
     * Looks whether Quasar has a transaction whose answer got lost: the network failed on the way back, or a server broke
     * once it was written down. A refusal of Quasar is an answer, told at once. The search ends with a window that went
     * away, with a page that shows another refund, and with one that learned by itself what became of this one.
     *
     * @param error - What handing the transaction over threw.
     * @returns The refund, where Quasar has this transaction for it.
     * @throws The same error, where the page cannot tell that it has.
     */
    const foundRecorded = async (refundId: string, txHash: string, error: unknown): Promise<RefundWithRequests> => {
      const over = () => away || get().phase !== 'submitting' || get().refund?.id !== refundId;
      if (isRefusal(errorOf(error))) throw error;
      for (const wait of LOST_ANSWER_READS_MS) {
        if (over()) break;
        await new Promise((resolve) => setTimeout(resolve, wait));
        if (over()) break;
        let refund: RefundWithRequests | null = null;
        let limit: ReturnType<typeof setTimeout> | undefined;
        try {
          const tooLong = new Promise<null>((resolve) => {
            limit = setTimeout(() => resolve(null), LOST_ANSWER_READ_LIMIT_MS);
          });
          refund = await Promise.race([options.get(refundId).then(answerOf<RefundWithRequests>), tooLong]);
        } catch {
          // It says nothing either: the next one may, or the merchant hears why the transaction was not taken
        } finally {
          clearTimeout(limit);
        }
        if (!over() && refund && isSameHash(refund.txHash, txHash)) return refund;
      }
      throw error;
    };

    /** A request of this page Quasar was told of is over with nothing sent: the wallet refused it, or never got it. */
    const requestOver = (refundId: string, id: string) => {
      forgetRequests((entry) => entry.id === id);
      const { refund } = get();
      if (refund?.id === refundId && refund.askedInWallet?.some((open) => open.id === id)) {
        set({ refund: { ...refund, askedInWallet: refund.askedInWallet.filter((open) => open.id !== id) } });
      }
      // A word that gets lost costs one warning too many
      void options.walletAnswered?.(refundId, id).catch(() => undefined);
    };
    /**
     * Shows a refund as Quasar reads it now, before a wallet is asked to send it.
     *
     * @param asked - The refund as the page had it.
     * @param refund - As it is now.
     * @returns Whether a wallet may send it.
     */
    const take = (asked: Refund, refund: RefundWithRequests): boolean => {
      heardOf(refund);
      if (refund.status === 'requested') {
        // Another tab continued it and Quasar priced it again: the wallet would send the old amount. The page shows the
        // new one, and the next press sends it
        const instructions = get().instructions;
        // `cryptoAmount` is what has to arrive: a token that takes a fee on transfers is sent with that fee on top
        const toSend =
          refund.amountToSend ??
          (refund.cryptoAmount === asked.cryptoAmount ? instructions?.amount : refund.cryptoAmount);
        if (instructions && toSend && toSend !== instructions.amount && !get().sentTransaction) {
          const updatedInstructions = { ...instructions, amount: toSend };
          rememberRefund(refund, updatedInstructions);
          set({
            refund,
            instructions: updatedInstructions,
            error: { code: 'refund_repriced', message: 'Quasar priced this refund again: check the new amount' },
          });
          return false;
        }
        rememberRefund(refund, instructions);
        set({ refund, error: null });
        // A transaction already went out for it, which Quasar does not know yet: a wallet asked now sends a second one
        return !get().sentTransaction;
      }
      if (refund.status === 'submitted') {
        forgetTransaction(asked.id);
        forgetRequests((entry) => entry.refundId === asked.id);
        knownRefunds.delete(asked.id);
        set({ phase: 'confirming', refund, error: null, sentTransaction: null });
        follow(asked.id);
      } else if (refund.status === 'confirmed' || refund.status === 'failed' || refund.status === 'withdrawn') {
        forgetTransaction(asked.id);
        // One that ended without its transaction, as taken back on another page, says nothing of what a wallet
        // answered: its request may be open there still, and the refund asked for in its place has to know
        if (refund.status === 'confirmed') forgetRequests((entry) => entry.refundId === asked.id);
        knownRefunds.delete(asked.id);
        set({ phase: phaseOfEnded(refund.status), refund, error: null, sentTransaction: null });
      } else {
        // Preserve sentTransaction and avoid marking an unrecognized future status as terminal failure
        set({ refund });
      }
      return false;
    };

    /** {@link RefundState.recheck}, also as part of another call: the window may have gone away since that one was made. */
    const readAgain = async (): Promise<boolean> => {
      const asked = get().refund;
      if (!asked) return false;
      set({ sentTransaction: sentFor(asked.id) });
      try {
        // Money that left for another refund of the invoice may have paid this one: Quasar hears of it before it is read
        for (const kept of keptForOthers(asked)) {
          const { unheard } = await handOver(kept.refundId, kept);
          if (get().refund?.id !== asked.id) return false;
          if (unheard) {
            set({ error: unheard });
            return false;
          }
        }
        let refund = answerOf<RefundWithRequests>(await options.get(asked.id));
        if (get().refund?.id !== asked.id) return false;
        const sent = get().sentTransaction;
        if (sent && (refund.status === 'failed' || refund.status === 'withdrawn')) {
          // It ended, as in another tab, without the transaction the wallet sent for it: the money left, so Quasar hears
          // of it first, and what became of the refund is read again
          const { unheard } = await handOver(asked.id, sent);
          if (get().refund?.id !== asked.id) return false;
          if (unheard) {
            set({ error: unheard });
            return false;
          }
          set({ sentTransaction: null });
          refund = answerOf<RefundWithRequests>(await options.get(asked.id));
          if (get().refund?.id !== asked.id) return false;
        }
        return take(asked, refund);
      } catch (error) {
        // Ignore errors if the store reset or switched to another refund while options.get() was in flight.
        if (get().refund?.id !== asked.id) return false;
        set({ error: errorOf(error) });
        return false;
      }
    };

    return {
      phase: 'idle',
      refund: null,
      instructions: null,
      error: null,
      question: null,
      askedWith: null,
      sentTransaction: null,

      preview: async (invoiceId, params = {}) => {
        windowIsBack();
        // A refusal of an earlier try is over, whether or not this store can look first
        set({ error: null, question: answered(invoiceId, params) });
        if (!options.preview) return null;
        try {
          return answerOf<RefundPreview>(await options.preview(invoiceId, params));
        } catch (error) {
          set(refusal(error, invoiceId, params));
          return null;
        }
      },

      start: async (invoiceId, params = {}) => {
        windowIsBack();
        const attempt = ++startAttempt;
        stop();
        set({
          phase: 'requesting',
          error: null,
          question: answered(invoiceId, params),
          refund: null,
          askedWith: null,
          instructions: null,
          sentTransaction: null,
        });
        // A transaction went out for an earlier refund of this invoice and Quasar never recorded it. Quasar still keeps
        // that refund open and knows nothing of the transaction, so a new one would refund the buyer twice
        for (const kept of keptTransactions().filter((entry) => entry.invoiceId === invoiceId)) {
          try {
            const refund = answerOf<RefundWithRequests>(await options.get(kept.refundId));
            if (attempt !== startAttempt) return false;
            if (refund.status === 'requested') {
              const { txHash, from, instructions } = kept;
              rememberRefund(refund, instructions);
              set({
                phase: 'awaitingTransfer',
                question: null,
                refund,
                instructions,
                sentTransaction: { txHash, from },
              });
              return true;
            }
            if (refund.status === 'submitted') {
              forgetTransaction(kept.refundId);
              knownRefunds.delete(kept.refundId);
              set({ phase: 'confirming', question: null, refund });
              follow(refund.id);
              return true;
            }
            if (refund.status === 'failed' || refund.status === 'withdrawn') {
              // It ended without this transaction, as when it was taken back while its request stayed open in the wallet.
              // Quasar hears of the money that left first, and refuses another refund while this one may have paid
              const { unheard } = await handOver(kept.refundId, kept);
              if (attempt !== startAttempt) return false;
              if (unheard) {
                set({ phase: 'idle', error: unheard });
                return false;
              }
            } else if (refund.status === 'confirmed') {
              forgetTransaction(kept.refundId);
              knownRefunds.delete(kept.refundId);
            } else {
              // Unrecognized future status: preserve sentTransaction and kept storage instead of requesting a second
              // refund, matching recheck() so an in-flight refund is never duplicated.
              const { txHash, from, instructions } = kept;
              rememberRefund(refund, instructions);
              set({
                phase: 'awaitingTransfer',
                question: null,
                refund,
                instructions,
                sentTransaction: { txHash, from },
              });
              return true;
            }
          } catch (error) {
            if (attempt !== startAttempt) return false;
            const told = errorOf(error);
            if (!saysGone(told)) {
              set({ phase: 'idle', error: told });
              return false;
            }
            forgetTransaction(kept.refundId);
            knownRefunds.delete(kept.refundId);
          }
        }
        try {
          const { refund, instructions } = answerOf<RefundStart>(await options.request(invoiceId, params));
          if (attempt !== startAttempt) return false;
          rememberRefund(refund, instructions);
          set({ phase: 'awaitingTransfer', question: null, refund, askedWith: params, instructions });
          return true;
        } catch (error) {
          if (attempt !== startAttempt) return false;
          set({ phase: 'idle', ...refusal(error, invoiceId, params) });
          return false;
        }
      },

      resume: (refund, instructions, askedWith) => {
        windowIsBack();
        startAttempt++;
        stop();
        rememberRefund(refund, instructions);
        const kept = keptTransactions().find((entry) => entry.refundId === refund.id);
        const same = get().refund?.id === refund.id;
        const sentTransaction = kept ? { txHash: kept.txHash, from: kept.from } : same ? get().sentTransaction : null;
        set({
          phase: 'awaitingTransfer',
          refund,
          askedWith: askedWith ?? (same ? get().askedWith : null),
          instructions,
          error: null,
          question: null,
          sentTransaction,
        });
      },

      recheck: () => {
        windowIsBack();
        return readAgain();
      },

      askWallet: askWallet
        ? async (from, seen = [], dismissed = []) => {
            windowIsBack();
            const asked = get().refund;
            if (!asked || get().phase !== 'awaitingTransfer') return null;
            // A transaction of the invoice that Quasar has not recorded goes to it first, as before any wallet is asked
            const sent = sentFor(asked.id) !== null || keptForOthers(asked).length > 0;
            if (sent && !(await readAgain())) return null;
            const amount = get().instructions?.amount;
            const held = () => get().refund?.id === asked.id;
            if (!amount || !held()) return null;

            const again =
              unheard?.refundId === asked.id && unheard.from === from && unheard.amount === amount ? unheard : null;
            // One to another wallet or for another amount is not the same request, and no wallet saw that one: nobody has to
            // look for it, also when the word that it is over comes after the new one
            const unseen = unheard && !again ? unheard : null;
            if (unseen) requestOver(unseen.refundId, unseen.id);
            const lookedInto = [...seen, ...(unseen ? [unseen.id] : [])];
            unheard = null;
            let id = again?.id ?? `${TOLD}${newRequestId()}`;
            const others = dismissed.length > 0 && { dismissed: [...dismissed] };
            const say = async () =>
              answerOf<RefundWithRequests>(
                await askWallet(asked.id, { id, seen: lookedInto, ...others, amount, from }),
              );
            try {
              const refund = await say().catch((error: unknown) => {
                if (errorOf(error).code !== 'refund_request_used') throw error;
                // It has an answer, or was made of another wallet: the same request cannot be made with it again
                id = `${TOLD}${newRequestId()}`;
                return say();
              });
              // The page is at another refund by now, or knows of a transaction that went out: no wallet is asked
              if (!held() || !take(asked, refund)) {
                requestOver(asked.id, id);
                return null;
              }
              keepRequest(id, refund);
              return { id, answered: () => requestOver(asked.id, id) };
            } catch (error) {
              const told = errorOf(error);
              const unknownCall = saysUnknownCall(told);
              if (!isRefusal(told) && !unknownCall) {
                if (held()) unheard = { id, refundId: asked.id, from, amount };
                else requestOver(asked.id, id);
              }
              if (!held()) return null;
              if (told.code === 'refund_asked_before') {
                // Said again at the next press
                unheard = again;
                const askedBefore = namedRequestsOf(error);
                const { invoiceId } = asked;
                for (const request of askedBefore) namedByQuasar.set(request.id, { ...request, invoiceId });
                if (askedBefore.length > 0) return { askedBefore };
              }
              if (unknownCall) {
                // As without the call: Quasar says nothing of the refund, and only this browser knows of the request. What
                // Quasar said of it as the page was opened, before it went back to a release without such requests, counts too
                const before = get().unansweredRequests();
                if (!(await readAgain()) || !held()) return null;
                const after = get().unansweredRequests();
                const gone = before.filter(({ id }) => !after.some((other) => other.id === id));
                const strange = [...gone, ...after].filter(({ id }) => !seen.includes(id));
                return strange.length > 0 ? { askedBefore: strange } : get().walletAsked();
              }
              const now = refundOf(error);
              // A refusal that shows the refund says by it what became of it, and a wallet may not be asked either way
              if (now) take(asked, now);
              else if (SAYS_READ_AGAIN.has(told.code)) await readAgain();
              else set({ error: told });
              // Refused, the request Quasar had written down unheard is of no use, and no wallet has it
              if (again && isRefusal(told) && told.code !== 'refund_asked_before') requestOver(asked.id, again.id);
              return null;
            }
          }
        : null,

      submit: async (params, targetRefundId) => {
        windowIsBack();
        const refund = get().refund;
        const sentTransaction = { txHash: params.txHash, from: params.from };
        const { requestId } = params;
        const keptFor = (refundId: string) => ({
          kept:
            keptRefundHandOver(refundId, storage)?.txHash === params.txHash ||
            get().sentTransaction?.txHash === params.txHash,
        });
        // The wallet answered it, whatever Quasar says of the transaction. One Quasar was told of stays with it until it
        // has the transaction: refused, the money still left, and the next one who sends the refund has to know
        if (requestId && !isTold(requestId)) forgetRequests((entry) => entry.id === requestId);
        if (targetRefundId !== undefined && refund?.id !== targetRefundId) {
          // The store reset or moved to another refund while the wallet prompt was open: persist the kept hand-over
          // before submitting so transient network/5xx/409 errors never lose the on-chain refund record.
          const target = knownRefunds.get(targetRefundId);
          const again = keptFor(targetRefundId);
          if (target && !isFoundByQuasar(params.txHash)) {
            persistKept(targetRefundId, target.invoiceId, target.instructions, sentTransaction);
          }
          const { recorded, unheard } = await handOver(targetRefundId, params, again);
          // Taken back before, that refund holds no transaction: this one pays the refund asked for in its place, or that
          // one is taken back too. The page shows which before anybody presses its button
          const shown = get();
          if (!unheard && shown.phase === 'awaitingTransfer' && shown.refund?.invoiceId === target?.invoiceId) {
            await readAgain();
          }
          return recorded;
        }
        if (!refund) {
          set({ error: { code: 'refund_required', message: 'Ask for the refund first' } });
          return false;
        }
        const refundId = refund.id;
        const again = keptFor(refundId);
        // Kept before the call: a tab closed on the way must not lose the only record of money that left the wallet
        const instructions = get().instructions;
        if (instructions) {
          rememberRefund(refund, instructions);
          if (!isFoundByQuasar(params.txHash)) persistKept(refundId, refund.invoiceId, instructions, sentTransaction);
        }
        set({ phase: 'submitting', error: null, sentTransaction });
        try {
          const submitted = await record(refundId, params, {
            ...again,
            unanswered: (error) => foundRecorded(refundId, params.txHash, error),
          });
          forgetTransaction(refundId);
          knownRefunds.delete(refundId);
          if (get().refund?.id === refundId) {
            set({ phase: 'confirming', refund: submitted, sentTransaction: null });
            follow(refundId);
          }
          return true;
        } catch (error) {
          const refused = errorOf(error);
          if (refusedForGood(refused)) {
            forgetTransaction(refundId);
            knownRefunds.delete(refundId);
            if (get().refund?.id === refundId) {
              set({ phase: 'awaitingTransfer', error: refused, sentTransaction: null });
              // Paid from elsewhere or taken back meanwhile, it takes no transaction: the page shows what became of it.
              // Of one taken back, Quasar may have the transaction after all
              await readAgain();
              const now = get();
              if (now.refund?.id !== refundId) return false;
              if (isSameHash(now.refund.txHash, params.txHash)) return true;
              if (now.phase === 'awaitingTransfer') set({ error: refused });
            }
          } else if (get().phase === 'submitting' && get().refund?.id === refundId) {
            set({ phase: 'awaitingTransfer', error: refused });
          } else if (get().refund?.id === refundId) {
            // The page read the refund itself meanwhile, as a window opened again does: what it learned stays
            return isSameHash(get().refund?.txHash ?? null, params.txHash);
          }
          return false;
        }
      },

      walletAsked: () => {
        const { refund } = get();
        const id = newRequestId();
        if (refund) keepRequest(id, refund);
        return { id, answered: () => forgetRequests((entry) => entry.id === id) };
      },

      unansweredRequests: () => {
        const { refund } = get();
        if (!refund) return [];
        const { askedInWallet, invoiceId } = refund;
        const all: UnansweredRefundRequest[] = [
          ...[...namedByQuasar.values()].filter((request) => request.invoiceId === invoiceId),
          ...(askedInWallet ?? []).map(({ id }) => ({ id, refundId: refund.id })),
          // One Quasar was told of counts while Quasar says so
          ...requests().filter((entry) => entry.invoiceId === invoiceId && !(askedInWallet && isTold(entry.id))),
        ];
        return all
          .filter(({ id }, place) => all.findIndex((other) => other.id === id) === place)
          .map(({ id, refundId, txHash, from, refundStatus }) => ({
            id,
            refundId,
            ...(txHash !== undefined && { txHash }),
            ...(from !== undefined && { from }),
            ...(refundStatus !== undefined && { refundStatus }),
          }));
      },

      withdraw: withdraw
        ? async () => {
            windowIsBack();
            const { phase, refund, unansweredRequests } = get();
            if (!refund || phase !== 'awaitingTransfer') return false;
            if (unansweredRequests().some(({ refundId }) => refundId === refund.id)) return false;
            const sentTransaction = sentFor(refund.id);
            set({ error: null, sentTransaction });
            if (sentTransaction) return false;
            // The store may move to another refund meanwhile: nothing of this one is its business then
            const held = () => get().refund?.id === refund.id;
            try {
              answerOf<RefundWithRequests>(await withdraw(refund.id));
            } catch (error) {
              const told = errorOf(error);
              // It may wait no more: sent from another tab, or taken back there, which is all that was wanted here
              if (held() && isRefusal(told)) await readAgain();
              if (!held()) return false;
              if (!isTakenBack(get().refund)) {
                if (get().phase === 'awaitingTransfer') set({ error: told });
                return false;
              }
            }
            if (held()) get().reset();
            return true;
          }
        : null,

      stopFollowing: () => {
        away = true;
        stop();
      },

      keepFollowing: windowIsBack,

      dropQuestion: () => set({ question: null, error: null }),

      reset: () => {
        startAttempt++;
        stop();
        set({
          phase: 'idle',
          refund: null,
          askedWith: null,
          instructions: null,
          error: null,
          question: null,
          sentTransaction: null,
        });
      },
    };
  });
}
