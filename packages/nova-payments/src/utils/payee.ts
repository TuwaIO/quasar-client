/**
 * @file The payee of the quote the checkout shows: where the store's check of it stands, and the check of its payout
 * record's signature by the chain adapters. The checkout shows a quote's address and asks the wallet to pay only once
 * the store verified this very quote (`payee` of `createCheckoutStore` from `@tuwaio/quasar-sdk/checkout`).
 */

import {
  type CheckoutQuote,
  type InvoiceAddressVerifier,
  type PayeeCheck,
  type PayeeRefusal,
  type PayeeVerifier,
  withPayoutAddresses,
} from '@tuwaio/quasar-sdk/checkout';

import type { PaymentsAdapter } from '../adapters/types';
import { holdsInvoiceAddress } from './invoiceAddress';
import { familyOf } from './methods';
import { safeHttpUrl } from './safeHttpUrl';

/**
 * Where the check of the shown quote's payee stands: `checking` until the store checked this very quote (also while
 * it still holds the check of an earlier quote), then `verified` or `refused`.
 */
export type PayeeStatus = { status: 'checking' } | { status: 'verified' } | { status: 'refused'; reason: PayeeRefusal };

/**
 * Where the check of the quote's payee stands, from the checkout store's state.
 *
 * @param state - `quote` and `payeeCheck` of the checkout store.
 * @returns The status for this very quote: a check of another quote counts as `checking`.
 */
export function payeeStatus(state: { quote?: CheckoutQuote | null; payeeCheck?: PayeeCheck | null }): PayeeStatus {
  const check = state.payeeCheck;
  if (!state.quote || !check || check.quote !== state.quote || check.status === 'checking') {
    return { status: 'checking' };
  }
  return check.status === 'verified' ? { status: 'verified' } : { status: 'refused', reason: check.reason };
}

/**
 * Whether the store verified the payee of this very quote: the only state in which the checkout sends a payment.
 *
 * @param state - `quote` and `payeeCheck` of the checkout store.
 * @param quote - The quote about to be paid.
 * @returns `true` once the store's check of this quote found its payee verified.
 */
export function payeeVerified(state: { payeeCheck?: PayeeCheck | null }, quote: CheckoutQuote): boolean {
  return state.payeeCheck?.quote === quote && state.payeeCheck.status === 'verified';
}

/**
 * Checks the signature of a quote's payout record with the adapter of its chain family (`verifyPayoutRecord`): the
 * {@link PayeeVerifier} of a checkout over its adapters.
 *
 * Side effects: on EVM, a smart wallet's signature is put to its contract through the app's RPC.
 *
 * @param adapters - The checkout's payment adapters.
 * @param params - The record, its signature and the network (CAIP-2) of the quote.
 * @returns Whether the signature holds, or `null` when no adapter of the family checks signatures.
 */
export function verifyPayeeWith(
  adapters: readonly PaymentsAdapter[] | undefined,
  params: Parameters<PayeeVerifier>[0],
): Promise<boolean | null> {
  const family = familyOf(params.chainId);
  const verify = family ? adapters?.find((adapter) => adapter.family === family)?.verifyPayoutRecord : undefined;
  return verify ? verify(params) : Promise.resolve(null);
}

/**
 * Checks an invoice's own address (EVM, ERC-5564): the {@link InvoiceAddressVerifier} of a checkout over its adapters.
 * An EVM adapter that checks such addresses (`verifyInvoiceAddress`) is asked. Without one the page checks the address
 * itself: a page that shows QR codes only has no adapters, and such an address is the very one a QR code pays. Reads
 * nothing from the network.
 *
 * @param adapters - The checkout's payment adapters, if it has any.
 * @param params - The invoice's address, the address of the quote's instructions and the network (CAIP-2).
 * @returns Whether the address comes from the meta-address its payout wallet signed, or `null` on a network that is not
 *   EVM and has no such addresses (`checkQuotePayee` refuses the price with `payee_unverified`).
 */
export async function verifyInvoiceAddressWith(
  adapters: readonly PaymentsAdapter[] | undefined,
  params: Parameters<InvoiceAddressVerifier>[0],
): Promise<boolean | null> {
  if (familyOf(params.chainId) !== 'eip155') return null;
  const verify = adapters?.find((adapter) => adapter.family === 'eip155')?.verifyInvoiceAddress;
  return verify ? verify(params) : holdsInvoiceAddress(params.invoiceAddress, params.address);
}

/**
 * The payment page of the invoice the checkout shows. The app gives the link of its own invoice (`payUrl`), and the buyer may have
 * opened the one that replaced it: the same page, with that one's token in the place of the first.
 *
 * @param payUrl - The payment page of the app's invoice, if the app has it.
 * @param token - The checkout token of the app's invoice, a part of the path of the link.
 * @param shown - The checkout token of the invoice shown.
 * @returns The link of the invoice shown, or `null` when the token is not in the link: it would open the corrected invoice.
 * @internal
 */
export function payUrlOfInvoice(
  payUrl: string | null | undefined,
  token: string,
  shown: string,
): string | null | undefined {
  if (!payUrl || token === shown) return payUrl;
  try {
    const link = new URL(payUrl);
    const path = link.pathname.split('/');
    const at = path.lastIndexOf(encodeURIComponent(token));
    if (at === -1) return null;
    path[at] = encodeURIComponent(shown);
    link.pathname = path.join('/');
    return link.href;
  } catch {
    return null;
  }
}

/**
 * The payment page a phone opens (the QR code of an EVM method), with the merchant's pinned payout addresses: when the
 * checkout has pins, any existing `payout` fragment entry on the link is replaced so the checkout on the phone always
 * enforces the same addresses as this one.
 *
 * @param payUrl - The payment page of the invoice, if the app has it.
 * @param payoutAddresses - The merchant's pinned payout addresses of the checkout (`payoutAddresses`).
 * @returns The validated `http(s):` link to hand over, or `null` when `payUrl` uses a disallowed scheme or is malformed.
 */
export function handOffPayUrl(
  payUrl: string | null | undefined,
  payoutAddresses: readonly string[] | undefined,
): string | null | undefined {
  if (payUrl === null || payUrl === undefined) return payUrl;
  // Reject non-http(s) URLs (such as ethereum:, solana:, javascript:, data:) so a hand-off QR can never smuggle a
  // direct payment URI or script link that bypasses payoutAddresses pinning.
  const safe = safeHttpUrl(payUrl);
  if (!safe) return null;
  if (!payoutAddresses?.length) return safe;
  // Always replace any existing #payout= fragment parameter so an untrusted link cannot keep its own pins across hand-off
  return withPayoutAddresses(safe, payoutAddresses);
}
