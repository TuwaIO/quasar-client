import { type Transaction, TransactionStatus } from '@tuwaio/pulsar-core';
import type { CheckoutState } from '@tuwaio/quasar-sdk/checkout';
import { useCallback, useEffect, useRef } from 'react';

import type { PaymentsAdapter } from '../adapters/types';
import type { NovaPaymentsLabels } from '../i18n';
import { endedPayments } from '../utils/endedPayments';
import { formatTokenAmount } from '../utils/format';
import { handOverPayment, type PaymentsPulsar, type SentPayment } from '../utils/handOver';
import type { PaymentFamily } from '../utils/methods';

/**
 * The part of the checkout store {@link usePaymentHandOver} reads: the invoice's state, its payment's hash, the price,
 * the checkout and, when Pulsar reports a mined replacement, the store's submit action.
 */
export type PaymentHandOverState = Pick<CheckoutState, 'invoiceStatus' | 'txHash' | 'quote' | 'checkout'> &
  Partial<Pick<CheckoutState, 'submit' | 'methodId'>>;

/** What {@link usePaymentHandOver} needs. */
export interface UsePaymentHandOverParams {
  /** The checkout store: read when a payment is handed over, and followed for the payments Quasar finds. */
  store: {
    getState: () => PaymentHandOverState;
    subscribe: (listener: (state: PaymentHandOverState, previous: PaymentHandOverState) => void) => () => void;
  };
  /**
   * The adapter of a chain family.
   *
   * @param family - The family.
   * @returns The adapter, if any.
   */
  adapterFor: (family: PaymentFamily) => PaymentsAdapter | undefined;
  /** The app's Pulsar store, if any. */
  pulsar: PaymentsPulsar | undefined;
  /** The labels of the checkout language. */
  labels: NovaPaymentsLabels;
  /** The checkout language (a BCP 47 tag). */
  locale: string;
}

/** States of an invoice that takes a payment: a hash Quasar records from one of them is a payment of the page's time. */
const TAKES_PAYMENT: ReadonlySet<CheckoutState['invoiceStatus']> = new Set<CheckoutState['invoiceStatus']>([
  'open',
  'processing',
  'underpaid',
]);

/** Replacement reasons Pulsar sets once a speed-up, replacement or wallet cancellation transaction is mined on chain. */
const SUBMITTABLE_REPLACEMENT_REASONS = new Set(['repriced', 'replaced', 'cancelled']);

/** Internal watcher connector labels that must never be forwarded to checkout `submit`. */
const WATCHER_CONNECTOR_TYPES = new Set(['watcher', 'invoice_address', 'solana_pay']);

/** The payments of a checkout store handed over, submitted replacements, and whether the wallet sent one from the page. */
const handedByStore = new WeakMap<object, { keys: Set<string>; replacements: Set<string>; sentHere: boolean }>();
const handedOf = (store: object) => {
  let handed = handedByStore.get(store);
  if (!handed) {
    handedByStore.set(store, (handed = { keys: new Set<string>(), replacements: new Set<string>(), sentHere: false }));
  }
  return handed;
};

/** The address of a CAIP-10 account, or the address itself. */
const addressOf = (account: string) => account.split(':').at(-1) ?? account;

/** Whether a checkout invoice already knows a transaction key (credited, rejected, or on-time). */
function invoiceKnowsTx(checkout: NonNullable<CheckoutState['checkout']>, normalizedTxKey: string): boolean {
  const { payments, rejectedPayments, rejectedTxKeys, onTimeTxKeys } = checkout.invoice;
  if (payments?.some((item) => item.txKey.toLowerCase() === normalizedTxKey)) return true;
  if (rejectedPayments?.some((item) => item.txKey.toLowerCase() === normalizedTxKey)) return true;
  if (rejectedTxKeys?.some((item) => item.toLowerCase() === normalizedTxKey)) return true;
  if (onTimeTxKeys?.some((item) => item.toLowerCase() === normalizedTxKey)) return true;
  return false;
}

/**
 * Hands the invoice's payments to the app's Pulsar store, where Nova Transactions shows their toasts. A payment the
 * wallet sends goes over at once, the checkout open or not: a payment handed over only when the checkout closed before
 * Quasar settled it showed no toast. A payment the page did not send (a QR code, a relayed signature, another tab) goes
 * over once Quasar records it, with its hash and the wallet that paid: only while the page watched the invoice take
 * it, never for an invoice paid before the page opened it, and not when this page sent a payment of its own (a new hash
 * is a speed-up, which Pulsar's tracker of that payment follows). Each payment goes over once. How a payment ended, as
 * Quasar knows it, ends its transaction in the store (`updateTxParams` of `pulsar`): Pulsar reads it through the
 * page's own nodes, which may not answer. When Pulsar reports a mined replacement transaction (speed-up or wallet
 * cancellation) for this invoice, its hash is handed over to Quasar with `replaces` linkage, deduplicated per store.
 *
 * Side effects: on hand-over, a pending transaction in the Pulsar store and its tracker; on its end, what became of it;
 * on a mined replacement, a `submit` call on the checkout store.
 *
 * @param params - See {@link UsePaymentHandOverParams}.
 * @returns The function to call with the payment the wallet sent.
 */
export function usePaymentHandOver({
  store,
  adapterFor,
  pulsar,
  labels,
  locale,
}: UsePaymentHandOverParams): (payment: SentPayment) => void {
  // The settings of the latest render: a payment Quasar finds is handed over from the store's listener
  const settings = useRef({ adapterFor, pulsar, labels, locale });
  useEffect(() => {
    settings.current = { adapterFor, pulsar, labels, locale };
  });
  const endSettled = useCallback(() => {
    const { checkout } = store.getState();
    const { pulsar: target } = settings.current;
    if (!checkout || !target?.updateTxParams) return;
    for (const { txKey, fields } of endedPayments(checkout.invoice)) target.updateTxParams(txKey, fields);
  }, [store]);
  const handOver = useCallback(
    (payment: SentPayment) => {
      const { checkout } = store.getState();
      const { adapterFor: adapterOf, pulsar: target, labels: texts, locale: language } = settings.current;
      const handed = handedOf(store);
      if (!checkout || !target || handed.keys.has(payment.txKey)) return;
      handed.keys.add(payment.txKey);
      const { amount, decimals, symbol } = payment.instructions;
      void handOverPayment({
        adapter: adapterOf(payment.instructions.family),
        pulsar: target,
        payment,
        labels: texts,
        merchant: checkout.merchant.name,
        invoice: { id: checkout.invoice.id, number: checkout.invoice.number },
        amount: `${formatTokenAmount(amount, decimals, language)} ${symbol}`,
      })
        // Quasar may have said how it ended before it was in the pool, as of a payment it found itself
        .then(endSettled)
        .catch(() => undefined);
    },
    [store, endSettled],
  );

  // What Quasar knows of the payments, of a page opened again too: those it kept pending may have ended meanwhile
  useEffect(() => {
    endSettled();
    return store.subscribe((state, previous) => {
      if (state.checkout !== previous.checkout) endSettled();
    });
  }, [store, endSettled]);

  // Mined replacements (speed-ups and wallet cancellations) detected by Pulsar are handed over to Quasar automatically
  useEffect(() => {
    if (!pulsar?.subscribeTxFinished && !pulsar?.transactionsPool) return;
    const submitReplacement = (tx: Transaction) => {
      const state = store.getState();
      const { checkout, submit } = state;
      if (!checkout || !submit) return;
      if (tx.pending || tx.status !== TransactionStatus.Replaced) return;
      const candidate = tx as Transaction & { replacedTxHash?: unknown; replacedReason?: unknown };
      if (
        typeof candidate.replacedReason !== 'string' ||
        !SUBMITTABLE_REPLACEMENT_REASONS.has(candidate.replacedReason)
      ) {
        return;
      }
      const replacedTxHash = typeof candidate.replacedTxHash === 'string' ? candidate.replacedTxHash.trim() : '';
      if (!replacedTxHash || replacedTxHash.toLowerCase() === tx.txKey.toLowerCase()) return;
      const payload = tx.payload as { quasarInvoice?: unknown } | undefined;
      if (payload?.quasarInvoice !== checkout.invoice.id) return;

      const normalized = replacedTxHash.toLowerCase();
      const handed = handedOf(store);
      if (handed.replacements.has(normalized)) return;
      if (invoiceKnowsTx(checkout, normalized)) {
        handed.replacements.add(normalized);
        return;
      }
      handed.replacements.add(normalized);

      const from = typeof tx.from === 'string' && tx.from ? tx.from : undefined;
      const rawConnector = typeof tx.connectorType === 'string' && tx.connectorType ? tx.connectorType : undefined;
      const connectorType =
        rawConnector && !WATCHER_CONNECTOR_TYPES.has(rawConnector.toLowerCase()) ? rawConnector : undefined;
      const methodId = state.quote?.methodId ?? state.methodId ?? undefined;
      void submit({
        txKey: replacedTxHash,
        ...(from ? { from } : {}),
        ...(connectorType ? { connectorType } : {}),
        ...(methodId ? { methodId } : {}),
        replaces: tx.txKey,
      });
    };

    const scanPool = () => {
      const pool = pulsar.transactionsPool;
      if (!pool) return;
      for (const tx of Object.values(pool)) submitReplacement(tx);
    };

    scanPool();
    const unsubStore = store.subscribe((state, previous) => {
      if (state.checkout && !previous.checkout) scanPool();
    });
    const unsubPulsar = pulsar.subscribeTxFinished?.(submitReplacement);
    return () => {
      unsubStore();
      unsubPulsar?.();
    };
  }, [store, pulsar]);

  useEffect(
    () =>
      store.subscribe((state, previous) => {
        const { txHash, quote, checkout } = state;
        if (!txHash || txHash === previous.txHash || !quote || !checkout) return;
        if (!TAKES_PAYMENT.has(previous.invoiceStatus) || handedOf(store).sentHere) return;
        const payer = checkout.invoice.originWallet ?? quote.payer;
        handOver({
          txKey: txHash,
          instructions: quote.instructions,
          account: payer ? addressOf(payer) : '',
          connectorType: '',
        });
      }),
    [store, handOver],
  );

  return useCallback(
    (payment: SentPayment) => {
      handedOf(store).sentHere = true;
      handOver(payment);
    },
    [store, handOver],
  );
}
