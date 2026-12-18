/**
 * @file A refund as the merchant's wallet sends it: the transfer Quasar asks for, in the shape of a payment.
 */

import { parseCaip19AssetId, toEvmChainId } from '@tuwaio/orbit-core';
import type { PaymentInstructions, RefundState } from '@tuwaio/quasar-sdk/checkout';

import { familyOf } from './methods';

/** What Quasar asks the merchant to send for a refund (`instructions` of the refund store). */
export type RefundInstructions = NonNullable<RefundState['instructions']>;

/**
 * Whose address a refund goes to, as far as the page knows: one the merchant named, the sender of the unmatched transfer
 * it returns, or the payer. The named one comes first: it stands in place of either. `null` for a refund asked for
 * elsewhere, by a colleague or through the API: an address may have been named there, and Quasar does not say.
 *
 * @param refund - The refund.
 * @param askedWith - What it was asked for with (`askedWith` of the refund store).
 * @returns Whose it is, or `null`.
 * @internal
 */
export function refundRecipient(
  refund: RefundState['refund'],
  askedWith: RefundState['askedWith'],
): 'named' | 'sender' | 'payer' | null {
  if (!askedWith) return null;
  if (askedWith.to !== undefined) return 'named';
  return refund?.unmatchedTransfer ? 'sender' : 'payer';
}

/**
 * The transfer of a refund as a payments adapter sends it (`sendTransfer`): the asset of the payment to the address the
 * refund goes to, on the chain of the payment. The token is the contract or mint of the CAIP-19 asset, `native` for the
 * coin of the chain.
 *
 * @param instructions - What Quasar asks to send.
 * @returns The transfer, or `null` without a recipient, with an unrecognized CAIP-19 asset, or on a chain no adapter pays on.
 */
export function refundTransfer(instructions: RefundInstructions): PaymentInstructions | null {
  if (!instructions.to) return null;
  const asset = parseCaip19AssetId(instructions.assetId);
  // Never default an unrecognized CAIP-19 asset to the chain's native coin: a token amount could be sent as native gas currency
  if (!asset) return null;
  const transfer = {
    to: instructions.to,
    token: asset.assetNamespace === 'slip44' ? 'native' : asset.assetReference,
    amount: instructions.amount,
    decimals: instructions.decimals,
    symbol: instructions.symbol,
  };
  const family = familyOf(instructions.chainId);
  // A refund needs no Solana Pay reference: Quasar takes its signature
  if (family === 'solana')
    return { family, chainId: instructions.chainId, ...transfer, reference: '', solanaPayUrl: '' };
  const chainId = family === 'eip155' ? toEvmChainId(instructions.chainId) : undefined;
  return chainId === undefined ? null : { family: 'eip155', chainId, ...transfer };
}
