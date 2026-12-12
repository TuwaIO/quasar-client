import { describe, expect, it } from 'vitest';

import { CHECKOUT_LOCALES, defaultLabels, loadLabels } from '../i18n';
import type { CheckoutWallet } from './methods';
import { networkName } from './methods';
import { PHANTOM_EVM_CHAINS, phantomNetworkHint } from './phantomNetwork';

const BASE_SEPOLIA = 'eip155:84532';
const HINT =
  'In Phantom, turn the network on in Wallet Settings › Active Networks. For a test network, also turn on Wallet Settings › ' +
  'Developer Settings › Testnet Mode and enable the test network there.';

const wallet = (walletId: string, family: 'eip155' | 'solana' = 'eip155'): CheckoutWallet => ({
  address: '0x1111111111111111111111111111111111111111',
  chainId: family === 'eip155' ? 'eip155:11155111' : 'solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1',
  family,
  connectorType: `${family === 'eip155' ? 'evm' : 'solana'}:${walletId}`,
  walletId,
  name: walletId === 'phantom' ? 'Phantom' : 'MetaMask',
  connection: null,
});

// Phantom answers a switch to a network turned off in its Active networks and stays where it was: the page cannot
// turn the network on, the buyer can
describe('where Phantom keeps an EVM network it did not switch to', () => {
  it('tells a buyer of Phantom, which stayed on Sepolia, where to turn Base Sepolia on', () => {
    expect(phantomNetworkHint(BASE_SEPOLIA, wallet('phantom'), 'switchFailed', defaultLabels)).toBe(HINT);
    // The confirmation says the same of a wallet that was on another network than its signature
    expect(phantomNetworkHint(BASE_SEPOLIA, wallet('phantom'), 'wrongNetwork', defaultLabels)).toBe(HINT);
  });

  it('says nothing of a network Phantom does not have: there is nothing to turn on', () => {
    // Arbitrum, Optimism, Avalanche, Unichain, Linea, Arbitrum Sepolia
    for (const chainId of [
      'eip155:42161',
      'eip155:10',
      'eip155:43114',
      'eip155:130',
      'eip155:59144',
      'eip155:421614',
    ]) {
      expect(phantomNetworkHint(chainId, wallet('phantom'), 'switchFailed', defaultLabels)).toBeNull();
    }
  });

  it('says nothing when the buyer declined the switch, or when the wallet did not fail on the network', () => {
    for (const problem of ['switchDeclined', 'declined', 'failed', 'alreadyPending', null]) {
      expect(phantomNetworkHint(BASE_SEPOLIA, wallet('phantom'), problem, defaultLabels)).toBeNull();
    }
  });

  it('says nothing for another wallet, for Phantom on Solana, or without a wallet', () => {
    expect(phantomNetworkHint(BASE_SEPOLIA, wallet('metamask'), 'switchFailed', defaultLabels)).toBeNull();
    expect(phantomNetworkHint(BASE_SEPOLIA, wallet('phantom', 'solana'), 'switchFailed', defaultLabels)).toBeNull();
    expect(phantomNetworkHint(BASE_SEPOLIA, null, 'switchFailed', defaultLabels)).toBeNull();
  });

  it('knows the networks Phantom has that the page names, main and test ones', () => {
    expect([...PHANTOM_EVM_CHAINS].sort((a, b) => a - b)).toEqual([
      1, 56, 137, 999, 4663, 8453, 46630, 80002, 84532, 5042002, 11155111,
    ]);
    for (const id of PHANTOM_EVM_CHAINS) {
      expect(networkName(`eip155:${id}`)).not.toBe('Unknown');
      expect(phantomNetworkHint(`eip155:${id}`, wallet('phantom'), 'switchFailed', defaultLabels)).toBe(HINT);
    }
  });

  it('has the hint in every language of the checkout', async () => {
    for (const { code } of CHECKOUT_LOCALES) {
      const labels = await loadLabels(code);
      // The menus keep Phantom's English names: its help gives no other
      expect(labels.pay.evmHintPhantom, code).toMatch(/Wallet Settings › Active Networks/);
      expect(labels.pay.evmHintPhantom, code).toMatch(/Wallet Settings › Developer Settings › Testnet Mode/);
      expect(labels.pay.solanaHintPhantom, code).toMatch(/Wallet Settings › Developer Settings › Testnet Mode/);
    }
  });
});
