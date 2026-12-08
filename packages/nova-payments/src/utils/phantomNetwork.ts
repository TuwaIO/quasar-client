/**
 * @file Where Phantom keeps an EVM network it did not switch to. Phantom answers a switch to a network turned off in
 * its Active networks and stays where it was, and shows a test network only in its Testnet Mode: the page can turn
 * neither on, the buyer can.
 */

import { toEvmChainId } from '@tuwaio/orbit-core';

import type { NovaPaymentsLabels } from '../i18n/types';
import type { CheckoutWallet } from './methods';

/**
 * The EVM networks Phantom has that the page names (`networkName`), main and test ones: Ethereum, Base, Polygon, BNB
 * Chain, HyperEVM, Robinhood Chain, Arc and their test networks (https://help.phantom.com/articles/41372840389651).
 * HyperEVM's test network (998) and the Arc network 5042 are left out: the page has no name for them. A network
 * Phantom does not have (Arbitrum, Optimism, Avalanche, Unichain, Linea…) cannot be turned on there, and the hint
 * would send the buyer looking for it.
 */
export const PHANTOM_EVM_CHAINS: ReadonlySet<number> = new Set([
  1, // Ethereum
  8453, // Base
  137, // Polygon
  56, // BNB Chain
  999, // HyperEVM
  4663, // Robinhood Chain
  11155111, // Sepolia
  84532, // Base Sepolia
  80002, // Polygon Amoy
  46630, // Robinhood Chain Testnet
  5042002, // Arc Testnet
]);

/** What the wallet did that the hint answers: a switch it did not make, or a request it got on another network. */
const NETWORK_PROBLEMS: ReadonlySet<string> = new Set(['switchFailed', 'wrongNetwork']);

/**
 * Where a buyer of Phantom turns the network of the payment on, under the refusal of a switch the wallet did not make
 * or of a request it got on another network, for a network Phantom has. Nothing for a switch the buyer declined, for
 * another wallet, or for a network Phantom does not have.
 *
 * @param chainId - CAIP-2 chain of the payment.
 * @param wallet - The connected wallet, or `null`.
 * @param problem - Why the wallet did not do what the page asked (`switchFailed`, `wrongNetwork`…), or `null`.
 * @param labels - The labels of the checkout.
 * @returns The hint, or `null`.
 * @internal
 */
export function phantomNetworkHint(
  chainId: string,
  wallet: CheckoutWallet | null,
  problem: string | null,
  labels: NovaPaymentsLabels,
): string | null {
  if (wallet?.family !== 'eip155' || wallet.walletId !== 'phantom') return null;
  if (!problem || !NETWORK_PROBLEMS.has(problem)) return null;
  const id = toEvmChainId(chainId);
  return id !== undefined && PHANTOM_EVM_CHAINS.has(id) ? labels.pay.evmHintPhantom : null;
}
