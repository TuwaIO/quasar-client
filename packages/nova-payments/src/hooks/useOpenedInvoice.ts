import type { CheckoutError, CheckoutStore } from '@tuwaio/quasar-sdk/checkout';
import { useCallback, useEffect, useState } from 'react';

import { isFinalPaymentFailure, isMovedMoneyFailure } from '../utils/checkout';
import type { CheckoutWallet } from '../utils/methods';
import { isWalletAskedBy, walletRequestOf } from './usePayment';

/** What is not over of an invoice that a corrected one replaced, on the page where the buyer opened the new one. */
export interface EarlierInvoice {
  /** Its number (`INV-2026-42`). */
  number: string;
  /** Whether the wallet still asks for its payment: the buyer has not answered there. */
  asked: boolean;
  /**
   * Whether it was paid, which pays nothing of the new one: `sent` once the wallet sent a payment, `perhaps` when a QR code of
   * it showed, which a phone may have paid; `null` when it was not, the payment failed or the seller returned it.
   */
  paid: 'sent' | 'perhaps' | null;
}

/** What the page knew of an invoice as the buyer opened the one that replaced it. @internal */
export interface LeftInvoice {
  /** Its checkout store. */
  store: CheckoutStore;
  /** Its number. */
  number: string;
  /** Whether a payment of it had left the wallet, or might have. */
  sent: boolean;
  /** Whether a QR code of it had shown. */
  qrShown: boolean;
  /** The error its page had: only a later one tells what became of the payment. */
  error: CheckoutError | null;
}

/** What {@link useOpenedInvoice} returns. @internal */
export interface OpenedInvoice {
  /** The checkout token of the invoice to show. */
  token: string;
  /**
   * Opens the invoice that replaced the one shown.
   *
   * @param next - Its checkout token.
   * @param leaving - The one shown until now.
   */
  open: (next: string, leaving: LeftInvoice) => void;
  /**
   * Notes that the wallet sent the payment of an invoice, also one the buyer has left.
   *
   * @param store - Its checkout store.
   */
  noteSent: (store: CheckoutStore) => void;
  /**
   * Whether the page still follows an invoice the buyer left (`keep` of `useCheckoutStore`).
   *
   * @param store - Its checkout store.
   * @returns `true` for one with something open as the buyer left it.
   */
  keeps: (store: CheckoutStore) => boolean;
  /**
   * Whether the wallet still asks for the payment of an invoice the buyer left. It shows that request before any other.
   *
   * @param wallet - The connected wallet.
   * @returns `true` until the buyer answers there.
   */
  isWalletAsked: (wallet: CheckoutWallet | null) => boolean;
  /** What is open of the invoices the buyer left, the first of them first. */
  earlierInvoices: EarlierInvoice[];
}

const NONE: readonly LeftInvoice[] = [];

/** What is still open of an invoice the buyer left; `null` when nothing is. */
function earlierInvoiceOf({ store, number, sent, qrShown, error }: LeftInvoice): EarlierInvoice | null {
  const state = store.getState();
  const request = walletRequestOf(store);
  const over =
    state.invoiceStatus === 'refunded' ||
    (state.error !== error && isFinalPaymentFailure(state.error) && !isMovedMoneyFailure(state.error));
  const asked = request === 'waiting';
  const paid = request === 'taken' || (sent && !over) ? 'sent' : qrShown && !over ? 'perhaps' : null;
  return asked || paid ? { number, asked, paid } : null;
}

/**
 * The invoice a checkout shows: that of its token, or the one that replaced it once the buyer opened that one, with what is not
 * over of the ones before. The wallet goes on asking for the payment of a corrected invoice, and a payment of it stays with it: the
 * page of the new one has to say so, or the buyer pays twice.
 *
 * Side effect: a subscription to the store of each invoice left with something open.
 *
 * @param token - The checkout token the page gives.
 * @returns See {@link OpenedInvoice}.
 * @internal
 */
export function useOpenedInvoice(token: string): OpenedInvoice {
  const [opened, setOpened] = useState({ from: token, token, left: NONE });
  // The page may also give the token of the one it saw opened. Any other is another purchase, with nothing of this one
  const current = opened.from === token || opened.token === token ? opened : null;
  const left = current?.left ?? NONE;
  const [, setChanges] = useState(0);
  useEffect(() => {
    const stops = left.map(({ store }) => store.subscribe(() => setChanges((changes) => changes + 1)));
    return () => stops.forEach((stop) => stop());
  }, [left]);
  const noteSent = useCallback(
    (store: CheckoutStore) =>
      setOpened((before) =>
        before.left.some((invoice) => invoice.store === store)
          ? {
              ...before,
              left: before.left.map((invoice) => (invoice.store === store ? { ...invoice, sent: true } : invoice)),
            }
          : before,
      ),
    [],
  );
  return {
    token: current?.token ?? token,
    open: (next, leaving) =>
      setOpened({ from: token, token: next, left: earlierInvoiceOf(leaving) ? [...left, leaving] : left }),
    noteSent,
    keeps: (store) => left.some((invoice) => invoice.store === store),
    isWalletAsked: (wallet) => left.some(({ store }) => isWalletAskedBy(store, wallet)),
    earlierInvoices: left.flatMap((invoice) => earlierInvoiceOf(invoice) ?? []),
  };
}
