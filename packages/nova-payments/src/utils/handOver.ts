/**
 * @file Handing a payment of a checkout over to the app's Pulsar store: Pulsar tracks it and keeps it in the history,
 * and Nova Transactions shows its toast.
 */

import type { Transaction, UpdatableTransactionFields } from '@tuwaio/pulsar-core';
import type { PaymentInstructions } from '@tuwaio/quasar-sdk/checkout';

import type { PaymentsAdapter } from '../adapters/types';
import { formatLabel, type NovaPaymentsLabels } from '../i18n';

/** A payment of the checkout: one the wallet sent, or one Quasar found and recorded. */
export interface SentPayment {
  /** The transaction hash (EVM) or signature (Solana). */
  txKey: string;
  /** What the wallet sent. */
  instructions: PaymentInstructions;
  /** The sender. */
  account: string;
  /** The connector of the wallet. */
  connectorType: string;
}

/**
 * The part of the app's Pulsar store (`createPulsarStore` of `@tuwaio/pulsar-core`) the checkout uses: pass
 * `injectExternalPendingTxs`, `updateTxParams`, `subscribeTxFinished` and `transactionsPool` of the store, as `pulsar`
 * of `NovaPaymentsProvider`.
 */
export interface PaymentsPulsar {
  /**
   * Adds pending transactions to the pool and tracks them.
   *
   * @param transactions - The pending transactions.
   * @returns Resolves when their trackers started.
   */
  injectExternalPendingTxs(transactions: Transaction[]): Promise<void>;
  /**
   * Writes what became of a transaction of the pool; one it does not hold, or one that ended, it leaves as it is. With it
   * the checkout ends the transactions of its payments by what Quasar knows of them, which Pulsar may not learn by itself:
   * while the nodes of the page do not answer, a toast would go on spinning beside "Payment received".
   *
   * @param txKey - The transaction.
   * @param fields - What became of it.
   */
  updateTxParams?(txKey: string, fields: UpdatableTransactionFields): unknown;
  /**
   * Subscribes to transactions that finished in Pulsar. When the wallet speeds up or cancels a payment and the
   * replacement transaction is mined on chain, the checkout hands the replacement hash over to Quasar automatically.
   *
   * @param listener - Called with each finished transaction.
   * @returns Unsubscribe function.
   */
  subscribeTxFinished?(listener: (tx: Transaction) => void): () => void;
  /**
   * Transactions currently tracked in the Pulsar pool, keyed by `txKey`. Checked when the checkout mounts so a mined
   * replacement found before the hook subscribed is still handed over.
   */
  transactionsPool?: Record<string, Transaction>;
}

/** Pulsar's limits for the texts of a transaction. */
const TITLE_MAX = 100;
const DESCRIPTION_MAX = 300;

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/** What {@link handOverPayment} needs. */
export interface HandOverParams {
  /** The adapter of the payment's chain family. */
  adapter: PaymentsAdapter | undefined;
  /** The app's Pulsar store, if any. */
  pulsar: PaymentsPulsar | undefined;
  /** The sent payment. */
  payment: SentPayment;
  /** The labels of the checkout language. */
  labels: NovaPaymentsLabels;
  /** The seller's name. */
  merchant: string;
  /** The invoice: its ID and number (`null` before its document is issued). */
  invoice: { id: string; number: string | null };
  /** The amount sent, with its symbol. */
  amount: string;
}

/**
 * Hands a sent payment over to the app's Pulsar store as a pending transaction: Pulsar tracks it and keeps it in the
 * history, and Nova Transactions shows its toast. Without a Pulsar store, or an adapter that describes its
 * transactions, nothing happens.
 *
 * Side effects: writes the transaction to the Pulsar store (persisted to `localStorage` by `createPulsarStore`) and
 * starts its tracker (network reads).
 *
 * @param params - See {@link HandOverParams}.
 * @returns Whether the payment was handed over.
 */
export async function handOverPayment({
  adapter,
  pulsar,
  payment,
  labels,
  merchant,
  invoice,
  amount,
}: HandOverParams): Promise<boolean> {
  if (!pulsar || !adapter?.pulsarTransaction) return false;
  const description = invoice.number
    ? formatLabel(labels.pay.txDescription, { amount, invoice: invoice.number })
    : amount;
  const title = (label: string) => clip(formatLabel(label, { merchant }), TITLE_MAX);
  const transaction = adapter.pulsarTransaction({
    ...payment,
    title: title(labels.pay.txTitle),
    description: clip(description, DESCRIPTION_MAX),
    payload: { quasarInvoice: invoice.id },
  });
  // The toast and the history name the transfer in each of its states (`[pending, success, error, replaced]`): it may
  // go through and pay nothing, which the page tells. "Success · Payment to TUWA" stood beside "Your payment could not
  // be confirmed" for a transfer from a wallet that had not confirmed the invoice
  await pulsar.injectExternalPendingTxs([
    {
      ...transaction,
      title: [
        title(labels.pay.txTitlePending),
        title(labels.pay.txTitle),
        title(labels.pay.txTitleFailed),
        title(labels.pay.txTitleReplaced),
      ],
    },
  ]);
  return true;
}
