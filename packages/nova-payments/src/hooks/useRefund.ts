import { isSameAddress } from '@tuwaio/orbit-core';
import type { RefundPreview } from '@tuwaio/quasar-sdk';
import type {
  AskedWallet,
  CheckoutError,
  PaymentInstructions,
  RefundPhase,
  RefundQuestion,
  RefundState,
  RefundStore,
  RefundSubmission,
  UnansweredRefundRequest,
} from '@tuwaio/quasar-sdk/checkout';
import { useEffect, useRef, useState } from 'react';
import { useStore } from 'zustand';

import type { NativeFee } from '../adapters/types';
import { formatLabel, type NovaPaymentsLabels } from '../i18n';
import { formatTokenAmount } from '../utils/format';
import { type CheckoutWallet, networkName, type PaymentFamily } from '../utils/methods';
import { inOneTab } from '../utils/oneTab';
import { instructionsChainId } from '../utils/pay';
import { refundRecipient, refundTransfer } from '../utils/refund';
import { OPEN_REQUEST_MS } from '../utils/settlesWithin';
import { isNamedByAdapter, type PaymentWalletErrorKind, walletErrorKind } from '../utils/walletErrors';
import { useAsyncValue, useRereadValue } from './useAsyncValue';
import { useConnectedWallet } from './useConnectedWallet';
import { useNovaPayments } from './useNovaPayments';
import { useWalletConnection } from './useWalletConnection';

/** What a refund asks for: the amount and mode `start` takes (`RefundParams` of `@tuwaio/quasar-sdk`). */
export type RefundRequest = Parameters<RefundState['start']>[1];

/**
 * Where a refund stands for the merchant: `amount` (what to refund), `requesting`, `connect` (a wallet of the
 * payment's network), `confirm`, `switching` and `wallet` (the wallet asks), `submitting`, `confirming` (the network
 * confirms it), `confirmed` or `failed`.
 */
export type RefundStep =
  | 'amount'
  | 'requesting'
  | 'connect'
  | 'confirm'
  | 'switching'
  | 'wallet'
  | 'submitting'
  | 'confirming'
  | 'confirmed'
  | 'failed';

/**
 * Why a refund was not sent: the wallet holds too little (`notEnough`), the merchant declined, the wallet cannot send
 * it or sent it on another network, it failed, Quasar does not know the payer (`noRecipient`), or Quasar did not answer when
 * the window looked again before asking the wallet (`unreachable`), the wallet is the one that paid and would only pay the
 * fee (`fromBuyer`), a request stays open in the wallet, as the merchant closed the wait for it, another tab of the
 * browser asked it, or it has one already (`stillInWallet`), or a wallet was asked and nobody knows what came of it, as
 * its tab is gone or it failed without a reason (`askedBefore`: the merchant looks there, and the next
 * {@link RefundFlow.send} asks it again).
 */
export type RefundProblem =
  | 'notEnough'
  | 'declined'
  | 'unsupported'
  | 'wrongNetwork'
  | 'failed'
  | 'noRecipient'
  | 'unreachable'
  | 'fromBuyer'
  | 'stillInWallet'
  | 'askedBefore';

/** What the refund window says about a wallet that did not send: it has one text for a network, one for the rest. */
function refundProblemOf(kind: PaymentWalletErrorKind): RefundProblem {
  if (kind === 'switchFailed') return 'wrongNetwork';
  if (kind === 'alreadyPending') return 'stillInWallet';
  if (kind === 'notAuthorized' || kind === 'sentUnconfirmed') return 'failed';
  return kind;
}

// What the toast of a sent refund says of its recipient; of one nobody told this page about, it says the amount alone
const SENT_TO = { named: 'txDescriptionNamed', sender: 'txDescriptionSender', payer: 'txDescription' } as const;

// The invoice a store was asked a refund for with `params`: once per store and invoice, whatever the window does
const askedWithParams = new WeakMap<RefundStore, string>();

// What is under way, per store and not per window: the window can be opened again while the wallet still has the request.
// A send, or the way back to what to refund: one of the two at a time
const underWay = new WeakMap<RefundStore, { settled: Promise<void>; back: boolean }>();
// How many windows of a store are on the page: an app may offer the refund in two places at once
const windowsOf = new WeakMap<RefundStore, number>();

// The unanswered requests to a wallet that the merchant was told of, each with the transfers Quasar found for it that they
// said were other payments. Kept with the store too, whatever the window does
const knownRequests = new WeakMap<RefundStore, Map<string, Set<string>>>();
const knownRequestsOf = (store: RefundStore) => {
  const known = knownRequests.get(store) ?? new Map<string, Set<string>>();
  knownRequests.set(store, known);
  return known;
};
/** Takes a request for one the merchant was told of. Returns the transfers of it that were other payments. */
const toldOf = (store: RefundStore, id: string) => {
  const known = knownRequestsOf(store);
  const others = known.get(id) ?? new Set<string>();
  known.set(id, others);
  return others;
};

/** What {@link useRefund} needs. */
export interface UseRefundParams {
  /** The refund store (`createRefundStore` of `@tuwaio/quasar-sdk/checkout`). */
  store: RefundStore;
  /** The paid invoice to refund. */
  invoiceId: string;
  /** Its number, for the transaction in Pulsar (the ID without one). */
  invoice?: string;
  /** The refund the app worked out: asked for at once, without the amount step. */
  params?: RefundRequest;
  /** Whether the window is open: when it opens again after a confirmed refund, it starts over for another one. */
  open?: boolean;
  /** The labels of the language. */
  labels: NovaPaymentsLabels;
  /** The language, for amounts. */
  locale: string;
  /**
   * Connects a wallet of the payment's chain family, for apps without Nova Connect (the `onConnectWallet` of
   * `NovaPaymentsProvider` otherwise). Inside `NovaConnectProvider` the refund opens its connect modal instead.
   *
   * @param family - The chain family of the payment.
   */
  onConnectWallet?: (family: PaymentFamily) => void;
}

/** What {@link useRefund} returns. */
export interface RefundFlow {
  /** Where the refund stands. */
  step: RefundStep;
  /** The refund store's phase. */
  phase: RefundPhase;
  /**
   * What a refund would send, before it is asked for: a requested refund keeps its amount until it is sent.
   *
   * @param request - What to refund.
   * @returns The preview; `null` when the store cannot show one; `refused` when Quasar would refuse it (`error` says why).
   */
  preview: (request: RefundRequest) => Promise<RefundPreview | 'refused' | null>;
  /** The refund, once asked for. */
  refund: RefundState['refund'];
  /** Why the last request to Quasar failed. */
  error: CheckoutError | null;
  /**
   * What Quasar asks before it prepares a refund of this invoice, or `null`: where it goes (`RefundQuestion` of
   * `@tuwaio/quasar-sdk/checkout`). Show it in place of the step that asked for the refund, and ask again with the
   * answer (`answerRefundQuestion`); it stays while Quasar refuses the answer for another reason, which `error` gives.
   */
  question: RefundQuestion | null;
  /** What the refund was asked for with, the answer to a question included; `null` for a refund asked for elsewhere. */
  askedWith: RefundState['askedWith'];
  /** What the wallet sends, or `null` before the refund is asked for or without a payer. */
  transfer: PaymentInstructions | null;
  /** The CAIP-2 chain of the payment. */
  chainId: string | null;
  /** The name of its network. */
  network: string;
  /** The amount to send with its symbol. */
  amount: string;
  /** The connected wallet, when it is of the payment's chain family. */
  wallet: CheckoutWallet | null;
  /** Whether the EVM wallet is on another network than the payment's: {@link RefundFlow.switchNetwork} first. */
  wrongNetwork: boolean;
  /** What the wallet holds of the asset: `undefined` while read, `null` when unknown. */
  balance: bigint | null | undefined;
  /** The estimated network fee. */
  fee: NativeFee | null | undefined;
  /** Why the refund was not sent, until the next try. */
  problem: RefundProblem | null;
  /** The transaction the wallet sent; while Quasar has not recorded it, {@link RefundFlow.send} hands it over again. */
  txKey: string | null;
  /**
   * The transaction the wallet sent for this refund and Quasar refused for good, until the window opens anew or another
   * one is sent. The money left the wallet, and Quasar shows the transaction nowhere: tell its hash, and never that nothing
   * was sent.
   */
  refusedTxKey: string | null;
  /**
   * A transfer Quasar found on the network for a request to a wallet that nobody saw answered, for this refund or another
   * one of its invoice; else `null`. The money has most likely left, so {@link RefundFlow.send} asks no wallet while it is
   * here: offer to record it ({@link RefundFlow.recordFound}), and to send the refund only once the merchant says that it
   * was another payment ({@link RefundFlow.dismissFound}).
   */
  foundTxKey: string | null;
  /** The wallet that sent {@link RefundFlow.foundTxKey}, which may not be the one connected now; `null` when unknown. */
  foundFrom: string | null;
  /**
   * Hands {@link RefundFlow.foundTxKey} to Quasar as the answer to that request, for the refund it was asked to send:
   * Quasar checks it on the network. No wallet is asked. `null` without such a transfer, or while Quasar does not say which
   * wallet it left: have the merchant record it by hand then.
   */
  recordFound: (() => Promise<void>) | null;
  /** Says that {@link RefundFlow.foundTxKey} is another payment: the next {@link RefundFlow.send} asks the wallet. */
  dismissFound: () => void;
  /**
   * Whether another request to a wallet, for this refund or another one of its invoice, is still unanswered while this
   * refund is on its way or confirmed: have the merchant refuse that one in the wallet, or the buyer may be paid twice. Not
   * one for a refund that Quasar says still waits: that is another part of the invoice.
   */
  otherRequest: boolean;
  /** The explorer link of a transaction of the refund, when the chain has one. */
  transactionUrl: (hash: string) => string | undefined;
  /** The explorer link of an address on the chain of the refund, when the chain has one. */
  addressUrl: (address: string) => string | undefined;
  /** Whether the page can connect a wallet. */
  canConnect: boolean;
  /** Whether the connect modal is open. */
  connecting: boolean;
  /**
   * Asks Quasar for the refund.
   *
   * @param params - Amount, mode and reason.
   */
  start: (params: RefundRequest) => Promise<void>;
  /** Leaves the question of Quasar unanswered: the step that asked for the refund shows again. */
  dropQuestion: () => void;
  /**
   * Takes the refund back and returns to what to refund (`withdraw` of the refund store): asked for, it keeps its amount
   * until then. `null` where that is not possible: the app gave its store no `withdraw`; the window did not ask what to
   * refund (`params`, the overpaid excess, a transfer tied to no invoice); the wallet sent it, still has its request, or
   * failed without saying why, so it may have sent it.
   */
  back: (() => Promise<void>) | null;
  /** Whether {@link RefundFlow.back} is under way, from the press on: nothing is sent meanwhile. */
  goingBack: boolean;
  /** Asks the merchant to connect a wallet of the payment's chain family. */
  connect: () => void;
  /** Asks the EVM wallet to switch to the payment's network; sends nothing. */
  switchNetwork: () => Promise<void>;
  /** Sends the refund from the wallet (switching its network first) and hands its transaction to Quasar. */
  send: () => Promise<void>;
  /**
   * Closes the wait for the wallet. Its request stays open there: a transaction it sends later is still handed to Quasar, a
   * refusal is not shown, and {@link RefundFlow.send} asks it nothing more meanwhile.
   */
  dismiss: () => void;
  /** Whether a send is under way, from the press on: the button shows it, and another press sends nothing. */
  sending: boolean;
}

/**
 * Refunds a payment from the merchant's connected wallet: asks Quasar for the refund through the store,
 * sends its transfer to the address it goes to with the payments adapter of the chain family (switching the wallet to the
 * payment's network first, and never prompting a wallet that holds too little), hands the transaction to Quasar and lets the
 * store follow it until Quasar confirms it and issues the credit note, where one comes. A transaction the wallet sent
 * is handed over again on the next {@link RefundFlow.send}, never sent twice. Before the wallet is asked Quasar is told of
 * the request, or the refund read again where the store has no call for that (`askWallet`), and nothing goes out when it no
 * longer waits or Quasar does not answer, or while the network shows a transfer that an earlier request sent. With the
 * app's Pulsar store
 * (`pulsar` of `NovaPaymentsProvider`) and an adapter that describes its transactions, the refund is also tracked by
 * Pulsar, and Nova Transactions shows its toast.
 *
 * Side effects: the store's calls; wallet prompts; balance and fee reads from the network; the Pulsar store; a Web Lock of
 * the refund while it is sent or taken back, so that no other tab of the browser asks a wallet for it meanwhile.
 *
 * @param params - See {@link UseRefundParams}.
 * @returns See {@link RefundFlow}.
 */
export function useRefund({
  store,
  invoiceId,
  invoice,
  params,
  open,
  labels,
  locale,
  onConnectWallet,
}: UseRefundParams): RefundFlow {
  const state = useStore(store);
  const { adapters, pulsar } = useNovaPayments();
  const connected = useConnectedWallet();
  const connection = useWalletConnection(onConnectWallet);
  const [status, setStatus] = useState<'idle' | 'switching' | 'wallet'>('idle');
  const [why, setWhy] = useState<{ problem: RefundProblem; account: string | undefined } | null>(null);
  const [refused, setRefused] = useState<{ refundId: string; txHash: string } | null>(null);
  const [, rerender] = useState(0);
  const busy = underWay.get(store);
  const sending = busy?.back === false;
  // Each wallet request gets a number; a dismissed one no longer changes the page
  const request = useRef(0);
  const wasOpen = useRef(open);

  const txKey = state.sentTransaction?.txHash ?? state.refund?.txHash ?? null;
  const transfer = state.instructions ? refundTransfer(state.instructions) : null;
  const family: PaymentFamily | null = transfer?.family ?? null;
  const chainId = transfer ? instructionsChainId(transfer) : (state.instructions?.chainId ?? null);
  const adapter = adapters?.find((item) => item.family === family);
  const wallet = connected && connected.family === family ? connected : null;
  const network = chainId ? networkName(chainId) : '';
  // Said of one wallet: "not enough on this address" must not stay when another connects
  const problem = why && why.account === wallet?.address ? why.problem : null;
  const setProblem = (next: RefundProblem | null) => setWhy(next ? { problem: next, account: wallet?.address } : null);
  const wrongNetwork = Boolean(wallet && family === 'eip155' && chainId && wallet.chainId !== chainId);
  const asked = state.instructions;
  const amount = asked ? `${formatTokenAmount(asked.amount, asked.decimals, locale)} ${asked.symbol}` : '';

  // Read again when the merchant comes back: "not enough" tells them to top up, and it must clear when they did
  const balance = useRereadValue(
    transfer && wallet && adapter ? `balance|${chainId}|${wallet.address}|${transfer.token}` : null,
    () => adapter!.getBalance({ chainId: chainId!, account: wallet!.address, token: transfer!.token }),
    state.refund?.id,
  );
  const fee = useAsyncValue(
    transfer && wallet && adapter?.estimateFee ? `fee|${chainId}|${wallet.address}|${transfer.token}` : null,
    () => adapter!.estimateFee!({ instructions: transfer!, account: wallet!.address }),
  );

  useEffect(() => {
    if (!params || askedWithParams.get(store) === invoiceId || store.getState().phase !== 'idle') return;
    askedWithParams.set(store, invoiceId);
    void store.getState().start(invoiceId, params);
  }, [params, store, invoiceId]);

  // Refunding a part leaves the rest to refund: opened again, the window starts over instead of showing the old result
  useEffect(() => {
    if (open && !wasOpen.current && !params && store.getState().phase === 'confirmed') store.getState().reset();
    if (open && !wasOpen.current) setRefused(null);
    wasOpen.current = open;
  }, [open, params, store]);

  // A refund can stay on its way for days: nobody reads it for a window that went away
  useEffect(() => {
    windowsOf.set(store, (windowsOf.get(store) ?? 0) + 1);
    store.getState().keepFollowing();
    return () => {
      const left = (windowsOf.get(store) ?? 1) - 1;
      windowsOf.set(store, left);
      if (left === 0) store.getState().stopFollowing();
    };
  }, [store]);

  // A window opened while a send or the way back is under way: it learns when that ends
  useEffect(() => {
    let mounted = true;
    void underWay.get(store)?.settled.then(() => {
      if (mounted) rerender((count) => count + 1);
    });
    return () => {
      mounted = false;
    };
  }, [store]);

  const handOver = async (
    sent: string,
    from: CheckoutWallet,
    sentTransfer: PaymentInstructions,
    targetRefund: RefundState['refund'],
    targetAskedWith: RefundState['askedWith'],
  ) => {
    if (!pulsar || !adapter?.pulsarTransaction || !targetRefund) return;
    const values = { invoice: invoice ?? invoiceId, amount };
    const recipient = refundRecipient(targetRefund, targetAskedWith);
    try {
      await pulsar.injectExternalPendingTxs([
        adapter.pulsarTransaction({
          txKey: sent,
          instructions: sentTransfer,
          account: from.address,
          connectorType: from.connectorType,
          title: formatLabel(labels.refund.txTitle, values),
          description: recipient ? formatLabel(labels.refund[SENT_TO[recipient]], values) : amount,
          payload: { quasarRefund: targetRefund.id },
        }),
      ]);
    } catch {
      // Tracking is a convenience: Quasar follows the refund either way
    }
  };

  const switchNetwork = async () => {
    setProblem(null);
    if (!wrongNetwork || !adapter?.switchChain) return;
    try {
      setStatus('switching');
      await adapter.switchChain(chainId!);
    } catch (error) {
      setProblem(refundProblemOf(walletErrorKind(error)));
    } finally {
      setStatus('idle');
    }
  };

  const unanswered = () => store.getState().unansweredRequests();
  /** The request whose transfer the network shows, until the merchant says what it was. */
  const foundRequest = () =>
    unanswered().find(({ id, txHash }) => txHash && !knownRequestsOf(store).get(id)?.has(txHash)) ?? null;

  /**
   * A call of the store made after a wait. The merchant may have left the page by then, as while the wallet asked them: the
   * call counts, and the refund is read on once a window is back.
   */
  const late = <Result>(call: Promise<Result>): Promise<Result> => {
    if (!windowsOf.get(store)) store.getState().stopFollowing();
    return call;
  };

  const submit = async (sent: RefundSubmission, refundId: string | undefined) => {
    const taken = await late(store.getState().submit(sent, refundId));
    const { refund, sentTransaction } = store.getState();
    // Forgotten by the store, as handing it over again cannot help
    if (!taken && !sentTransaction && refund && refund.id === refundId) setRefused({ refundId, txHash: sent.txHash });
  };

  const sendOnce = async () => {
    setProblem(null);
    setRefused(null);
    // Quasar did not record the transaction the wallet sent: hand it over again under the wallet that sent it, never send a
    // second one, even when no wallet is connected in this tab
    if (state.sentTransaction) return submit(state.sentTransaction, state.refund?.id);
    // Whoever calls this, a button or an app of its own: the money that left is not sent again
    if (foundRequest()) return setProblem('askedBefore');
    if (!transfer) return setProblem('noRecipient');
    if (!wallet || !adapter) return setProblem('unsupported');
    const needed = BigInt(transfer.amount) + (transfer.token === 'native' && fee ? fee.amount : 0n);
    if (typeof balance === 'bigint' && balance < needed) return setProblem('notEnough');
    if (family && transfer.to && isSameAddress(family, wallet.address, transfer.to)) return setProblem('fromBuyer');
    // Capture request generation and target refund before recheck so a dismiss() or store switch during recheck aborts
    // before prompting the wallet, and a late sendTransfer still submits to the refund it paid
    const id = ++request.current;
    const isCurrent = () => request.current === id;
    // Nothing waits in the wallet any more: neither its step stays on the window, nor the word that it still has a request
    const settle = () => (isCurrent() ? setStatus('idle') : setWhy(null));
    const targetRefund = store.getState().refund;
    const targetAskedWith = store.getState().askedWith;
    const targetRefundId = targetRefund?.id;
    // The window may have stood open while the refund was withdrawn or sent elsewhere: a wallet asked now would pay out money
    // nobody asks for any more. Nothing goes out unless Quasar says that the refund still waits. One that is told of the
    // request says so with its answer, once the wallet is on the right network
    const { askWallet } = store.getState();
    const notAsked = () => {
      const { phase, sentTransaction, error } = store.getState();
      // A refusal has words of its own, and an amount priced again shows on the page
      const said = error?.code === 'refund_repriced' || (askWallet && error && error.code !== 'request_failed');
      if (phase === 'awaitingTransfer' && !sentTransaction && !said) setProblem('unreachable');
    };
    if (!askWallet && !(await store.getState().recheck())) return isCurrent() ? notAsked() : settle();
    if (!isCurrent() || store.getState().refund?.id !== targetRefundId) return settle();
    // A wallet was asked by a tab that is gone, and its hash with it if the merchant confirmed it later, or it never answered
    // this one. Only they can see in the wallet what became of it: they are told once, and the next press sends the refund
    const known = knownRequestsOf(store);
    const lookFirst = (strange: UnansweredRefundRequest[]) => {
      for (const { id } of strange) toldOf(store, id);
      setProblem('askedBefore');
    };
    // Quasar tells of those it knows as it is asked, each with the transaction it finds for it on the network then: the
    // window says by itself only what this browser alone knows of
    const told = askWallet ? store.getState().refund?.askedInWallet : undefined;
    const strange = store
      .getState()
      .unansweredRequests()
      .filter(({ id }) => !known.has(id) && !told?.some((request) => request.id === id));
    if (strange.length > 0) return lookFirst(strange);
    let asked: AskedWallet | undefined;
    try {
      if (wrongNetwork && adapter.switchChain) {
        setStatus('switching');
        await adapter.switchChain(chainId!);
      }
      if (!isCurrent() || store.getState().refund?.id !== targetRefundId) return settle();
      if (askWallet) {
        // Quasar looks at the network at each press: what was another payment is not to stop the merchant again
        const others = unanswered().flatMap(({ id }) => [...(known.get(id) ?? [])]);
        const answer = await late(askWallet(wallet.address, [...known.keys()], others));
        if (!isCurrent()) {
          // Closed meanwhile: no wallet is asked, and nobody has to look into one for it
          if (answer && 'answered' in answer) answer.answered();
          return settle();
        }
        if (!answer || 'askedBefore' in answer) {
          settle();
          return answer ? lookFirst(answer.askedBefore) : notAsked();
        }
        asked = answer;
      } else asked = store.getState().walletAsked();
      setStatus('wallet');
      const hash = await adapter.sendTransfer({
        instructions: transfer,
        account: wallet.address,
        connection: wallet.connection,
      });
      settle();
      void handOver(hash, wallet, transfer, targetRefund, targetAskedWith);
      // The store keeps the hash from here on, and knows which request it answers
      await submit({ txHash: hash, from: wallet.address, requestId: asked.id }, targetRefundId);
    } catch (error) {
      settle();
      const kind = walletErrorKind(error);
      // A wallet that failed without a reason may have sent the refund all the same: the merchant looks there before the
      // next press asks it again
      const unexplained = kind === 'sentUnconfirmed' || (kind === 'failed' && !isNamedByAdapter(error));
      const unknown = unexplained ? asked : undefined;
      if (!unknown) asked?.answered();
      if (!isCurrent()) return;
      if (unknown) toldOf(store, unknown.id);
      setProblem(unknown ? 'askedBefore' : refundProblemOf(kind));
    }
  };

  const recordOnce = async () => {
    const request = foundRequest();
    if (!request?.txHash || !request.from) return;
    setProblem(null);
    setRefused(null);
    const shown = store.getState().refund?.id;
    const sent = { txHash: request.txHash, from: request.from, requestId: request.id };
    if (request.refundId === shown) return submit(sent, shown);
    // Sent for another refund of the invoice, which it pays, or this one if it was asked for in its place: Quasar says which
    const taken = await store.getState().submit(sent, request.refundId);
    const answers = await late(store.getState().recheck());
    const { refund, phase, error } = store.getState();
    if (taken || !shown || refund?.id !== shown || phase !== 'awaitingTransfer') return;
    if (answers || (error && error.code !== 'request_failed')) setRefused({ refundId: shown, txHash: request.txHash });
    else setProblem('unreachable');
  };

  const alone = async (run: () => Promise<unknown>, { back }: { back: boolean }) => {
    // A double click, or a press after the window was opened again or in another tab, must not ask the wallet for a second
    // transfer: the merchant could confirm both, and the buyer is refunded twice. Nor may the wallet be asked to send a
    // refund on its way back. A wallet that never answers stops holding it in the end
    if (underWay.has(store)) return;
    let finish!: () => void;
    const entry = { back, settled: new Promise<void>((resolve) => (finish = resolve)) };
    const end = () => {
      if (underWay.get(store) === entry) underWay.delete(store);
      finish();
      rerender((count) => count + 1);
    };
    const limit = setTimeout(end, OPEN_REQUEST_MS);
    underWay.set(store, entry);
    rerender((count) => count + 1);
    try {
      const refundId = store.getState().refund?.id;
      const ran = await inOneTab(`quasar-sdk:refund:${refundId}`, () => Promise.race([run(), entry.settled]));
      if (!ran) setProblem('stillInWallet');
    } finally {
      clearTimeout(limit);
      end();
    }
  };

  // The step with the amount asks for a refund of the invoice: neither the overpaid excess nor a transfer tied to no invoice
  // is asked for there. And a refund whose wallet may still send it is not taken back, whichever wallet is connected now
  const { withdraw } = state;
  const asksAmount = !params && !state.refund?.unmatchedTransfer && state.refund?.mode !== 'excess';
  const refundId = state.refund?.id;
  const refusedTxKey = refused && refused.refundId === refundId ? refused.txHash : null;
  const found = txKey ? null : foundRequest();
  const mayBeSent = () => unanswered().some((request) => request.refundId === refundId);
  const back =
    withdraw && state.phase === 'awaitingTransfer' && asksAmount && !txKey && !refusedTxKey && !sending && !mayBeSent()
      ? () =>
          alone(
            async () => {
              // Another tab may have asked its wallet since this window was drawn
              if (!(await withdraw()) && mayBeSent()) setProblem('askedBefore');
            },
            { back: true },
          )
      : null;

  const awaiting: RefundStep = status !== 'idle' ? status : wallet || state.sentTransaction ? 'confirm' : 'connect';
  const step: RefundStep =
    state.phase === 'idle'
      ? // A refund the page asked for by itself that was refused: the buyer's page says why, instead of waiting for ever
        params && !state.error && askedWithParams.get(store) !== invoiceId
        ? 'requesting'
        : 'amount'
      : state.phase === 'awaitingTransfer'
        ? awaiting
        : state.phase;

  return {
    step,
    phase: state.phase,
    refund: state.refund,
    error: state.error,
    // Of this invoice alone: an answer asks for the refund it was asked about
    question: state.question?.invoiceId === invoiceId ? state.question : null,
    askedWith: state.askedWith,
    transfer,
    chainId,
    network,
    amount,
    wallet,
    wrongNetwork,
    balance,
    fee,
    problem: problem ?? (state.instructions && !transfer ? 'noRecipient' : null),
    txKey,
    refusedTxKey,
    foundTxKey: found?.txHash ?? null,
    foundFrom: found?.from ?? null,
    recordFound: found?.from ? () => alone(recordOnce, { back: false }) : null,
    dismissFound: () => {
      const request = foundRequest();
      if (!request?.txHash) return;
      toldOf(store, request.id).add(request.txHash);
      setProblem(null);
      rerender((count) => count + 1);
    },
    otherRequest:
      (state.phase === 'confirming' || state.phase === 'confirmed') &&
      unanswered().some((request) => request.refundId === refundId || request.refundStatus !== 'requested'),
    transactionUrl: (hash) => (chainId ? adapter?.explorerUrl?.({ chainId, txKey: hash }) : undefined),
    addressUrl: (address) => (chainId ? adapter?.explorerAddressUrl?.({ chainId, address }) : undefined),
    canConnect: connection.canConnect,
    connecting: connection.connecting,
    preview: async (request) => {
      const shown = await store.getState().preview(invoiceId, request);
      if (shown) return shown;
      return store.getState().error ? 'refused' : null;
    },
    start: async (request) => {
      setProblem(null);
      await store.getState().start(invoiceId, request);
    },
    dropQuestion: () => store.getState().dropQuestion(),
    back,
    goingBack: busy?.back === true,
    connect: () => {
      if (family) connection.connect(family);
    },
    switchNetwork,
    send: () => alone(sendOnce, { back: false }),
    dismiss: () => {
      request.current++;
      setStatus('idle');
      setProblem('stillInWallet');
    },
    sending,
  };
}
