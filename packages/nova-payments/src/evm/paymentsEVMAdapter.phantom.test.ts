/**
 * @file A network switch the wallet answers and does not make, through the real wagmi and its injected connector.
 * Phantom with the network of the invoice turned off in its Active networks says that it moved there (`chainChanged`),
 * answers the switch and moves back at once, and wagmi's switch takes the first word: the confirmation was signed on
 * the network the wallet stayed on. The fake wallet below answers as Phantom did in two logs of a checkout on Base
 * Sepolia, and the tests replay both as they were: Base turned off, then turned on. A wallet that says it moved and
 * stays, one that never answers the switch and one not connected to the network end the same way: the page asks
 * nothing more of a wallet on another network than the invoice's.
 */
import type { PayerProofMessage, PayerProofSigner } from '@tuwaio/quasar-sdk/checkout';
import { connect, createConfig, http, injected } from '@wagmi/core';
import type { Address, Hex } from 'viem';
import { baseSepolia, sepolia } from 'viem/chains';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { PaymentsAdapter } from '../adapters/types';
import type { CheckoutWallet } from '../utils/methods';

vi.mock('react', async () => ({
  ...(await vi.importActual<object>('react')),
  ...(await import('../testing/hookHarness')).hooks,
}));

const { render, unmount } = await import('../testing/hookHarness');
const { usePayerProof } = await import('../hooks/usePayerProof');
const { usePayment } = await import('../hooks/usePayment');
const { defaultLabels, formatLabel } = await import('../i18n');
const { networkName } = await import('../utils/methods');
const { payerProofErrorText } = await import('../utils/payerProof');
const { problemText } = await import('../utils/problemText');
const { walletErrorKind } = await import('../utils/walletErrors');
const { paymentsEVMAdapter } = await import('./paymentsEVMAdapter');

const ACCOUNT = '0x1111111111111111111111111111111111111111' as Address;
const MERCHANT = '0x2222222222222222222222222222222222222222';
const TOKEN = '0x3333333333333333333333333333333333333333';
const SIGNATURE = `0x${'ab'.repeat(65)}`;
const SEPOLIA = 'eip155:11155111';
const BASE_SEPOLIA = 'eip155:84532';

/**
 * What Phantom answered and emitted while a checkout on Base Sepolia had it confirm the wallet, Base turned off in its
 * Active networks: it said it moved to Base Sepolia, moved back to Sepolia, and the confirmation was signed there.
 */
const BASE_OFF = [
  ['eth_chainId', 'ok', '0xaa36a7'],
  ['chainChanged', '0x14a34'],
  ['wallet_switchEthereumChain', 'ok', null],
  ['chainChanged', '0xaa36a7'],
  ['eth_chainId', 'ok', '0xaa36a7'],
  ['personal_sign', 'ok', 'signature, 132 chars'],
];

/** The same confirmation with Base turned on. */
const BASE_ON = [
  ['eth_chainId', 'ok', '0x14a34'],
  ['wallet_switchEthereumChain', 'ok', null],
  ['eth_chainId', 'ok', '0x14a34'],
  ['personal_sign', 'ok', 'signature, 132 chars'],
];

/** The requests of the payment step that send money or sign for it. */
const PAYING = new Set(['eth_sendTransaction', 'eth_signTypedData_v4', 'wallet_sendCalls']);

/**
 * How the fake wallet answers a switch: `on` moves; `off` says that it moved and moves back at once (the network
 * turned off in Phantom's Active networks); `silent` says that it moved and stays; `hung` never answers; `{ code }`
 * answers with that error.
 */
type Switching = 'on' | 'off' | 'silent' | 'hung' | { code: number };

/** Phantom's EVM provider as the logs show it, and what it answered and emitted, in order. */
function phantom(start: Hex, switching: Switching) {
  let chain = start;
  const log: unknown[][] = [];
  const listeners = new Map<string, Set<(value: unknown) => void>>();
  const emit = (next: Hex) => {
    log.push(['chainChanged', next]);
    for (const listener of listeners.get('chainChanged') ?? []) listener(next);
  };
  const provider = {
    on(event: string, listener: (value: unknown) => void) {
      listeners.set(event, (listeners.get(event) ?? new Set()).add(listener));
    },
    removeListener(event: string, listener: (value: unknown) => void) {
      listeners.get(event)?.delete(listener);
    },
    async request({ method, params }: { method: string; params?: unknown[] }): Promise<unknown> {
      switch (method) {
        case 'eth_requestAccounts':
        case 'eth_accounts':
          return [ACCOUNT];
        case 'eth_chainId':
          log.push(['eth_chainId', 'ok', chain]);
          return chain;
        case 'wallet_switchEthereumChain': {
          if (switching === 'hung') return new Promise(() => undefined);
          if (typeof switching === 'object') {
            log.push(['wallet_switchEthereumChain', 'error', switching.code]);
            throw Object.assign(new Error('The wallet is not connected to the network'), { code: switching.code });
          }
          const from = chain;
          const to = (params?.[0] as { chainId: Hex }).chainId;
          if (to !== from) {
            if (switching === 'on') chain = to;
            emit(to);
          }
          log.push(['wallet_switchEthereumChain', 'ok', null]);
          if (switching === 'off' && to !== from) queueMicrotask(() => emit(from));
          return null;
        }
        case 'personal_sign':
          log.push(['personal_sign', 'ok', `signature, ${SIGNATURE.length} chars`]);
          return SIGNATURE;
        default:
          // Nothing else is answered here: a request that gets this far stays in the log
          log.push([method, 'asked']);
          throw new Error(`Unexpected request ${method}`);
      }
    },
  };
  return { provider, log };
}

/**
 * The log without a read of the network that repeats the entry right before it: the page reads the network more often
 * than the logs show, and a read changes nothing in the wallet.
 */
const collapsed = (log: unknown[][]) =>
  log.filter((entry, i) => !(entry[0] === 'eth_chainId' && JSON.stringify(entry) === JSON.stringify(log[i - 1])));

/** The adapter of a wagmi config with Phantom connected through the injected connector, on the network it starts on. */
async function connected(start: Hex, switching: Switching) {
  const wallet = phantom(start, switching);
  const config = createConfig({
    chains: [sepolia, baseSepolia],
    connectors: [
      injected({
        shimDisconnect: false,
        target: { id: 'phantom', name: 'Phantom', provider: wallet.provider as never },
      }),
    ],
    transports: { [sepolia.id]: http('http://node.test/sepolia'), [baseSepolia.id]: http('http://node.test/base') },
    multiInjectedProviderDiscovery: false,
    storage: null,
  });
  await connect(config, { connector: config.connectors[0] });
  return { adapter: paymentsEVMAdapter(config), log: wallet.log };
}

/** Phantom as the page sees it: on Sepolia, where the buyer connected it. */
const PHANTOM: CheckoutWallet = {
  address: ACCOUNT,
  chainId: SEPOLIA,
  family: 'eip155',
  connectorType: 'evm:phantom',
  walletId: 'phantom',
  name: 'Phantom',
  connection: null,
};

const values = { wallet: 'Phantom', network: networkName(BASE_SEPOLIA), merchant: 'Shop' };

/** The step that confirms the paying wallet of an invoice on Base Sepolia, as the page runs it. */
function confirmation(adapter: PaymentsAdapter) {
  const request: PayerProofMessage = {
    object: 'payer_proof_message',
    payer: `${BASE_SEPOLIA}:${ACCOUNT}`,
    proven: false,
    message: 'shop.example wants you to sign in with your Ethereum account:…',
    domain: 'shop.example',
    chainId: BASE_SEPOLIA,
    nonce: 'abc',
    issuedAt: '2026-10-29T00:00:00.000Z',
    expiresAt: null,
  };
  // The SDK asks for the message, has the wallet sign it and records the signature
  const confirmPayer = async (sign: PayerProofSigner) => {
    try {
      await sign(request.message, request);
      return true;
    } catch {
      return false;
    }
  };
  const state = { error: null, payer: request.payer, confirmPayer, requestQuote: async () => null };
  const store = { getState: () => ({ ...state, abandonConfirmation: () => undefined }) } as never;
  const props: Parameters<typeof usePayerProof>[0] = { adapter, store, wallet: PHANTOM, chainId: BASE_SEPOLIA };
  return () => render(usePayerProof, props) as ReturnType<typeof usePayerProof>;
}

/** What the payment step pays: USDC or the coin on Base Sepolia. */
const instructions = (token: string) =>
  ({
    family: 'eip155',
    chainId: baseSepolia.id,
    to: MERCHANT,
    token,
    amount: '1000',
    decimals: 6,
    symbol: 'USDC',
  }) as const;

beforeEach(() => {
  // The injected connector finds its wallet only in a browser
  vi.stubGlobal('window', {});
  // A switch asks no node: a request to one fails
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      throw new Error('No node in these tests');
    }),
  );
});

afterEach(() => {
  unmount();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the confirmation of the wallet after a switch the wallet answered', () => {
  it('asks Phantom with Base turned off for no signature on Sepolia, and says to switch it', async () => {
    const { adapter, log } = await connected('0xaa36a7', 'off');
    const step = confirmation(adapter);
    await expect(step().confirm({ quote: true })).resolves.toBe(false);
    // The log up to the signature, which is no longer asked for
    expect(collapsed(log)).toEqual(BASE_OFF.slice(0, 5));
    expect(step().problem).toBe('switchFailed');
    expect(payerProofErrorText(null, step().problem, defaultLabels, values)).toBe(
      formatLabel(defaultLabels.payerProof.wrongNetwork, values),
    );
  });

  it('has Phantom with Base turned on sign as before', async () => {
    const { adapter, log } = await connected('0x14a34', 'on');
    const step = confirmation(adapter);
    await expect(step().confirm({ quote: true })).resolves.toBe(true);
    expect(collapsed(log)).toEqual(BASE_ON);
    expect(step().problem).toBeNull();
  });

  it.each<[string, Switching]>([
    ['says it moved and stays', 'silent'],
    ['is not connected to the network', { code: 4901 }],
  ])('asks a wallet that %s for no signature', async (_, switching) => {
    const { adapter, log } = await connected('0xaa36a7', switching);
    const step = confirmation(adapter);
    await expect(step().confirm({ quote: true })).resolves.toBe(false);
    expect(log.some(([method]) => method === 'personal_sign')).toBe(false);
    expect(step().problem).toBe('switchFailed');
  });
});

describe('the payment step on a network the wallet did not switch to', () => {
  const typedData = {
    domain: { name: 'USDC', version: '2', chainId: baseSepolia.id, verifyingContract: TOKEN },
    types: {
      EIP712Domain: [
        { name: 'name', type: 'string' },
        { name: 'version', type: 'string' },
        { name: 'chainId', type: 'uint256' },
        { name: 'verifyingContract', type: 'address' },
      ],
      TransferWithAuthorization: [
        { name: 'from', type: 'address' },
        { name: 'to', type: 'address' },
        { name: 'value', type: 'uint256' },
        { name: 'validAfter', type: 'uint256' },
        { name: 'validBefore', type: 'uint256' },
        { name: 'nonce', type: 'bytes32' },
      ],
    },
    primaryType: 'TransferWithAuthorization',
    message: {
      from: ACCOUNT,
      to: TOKEN,
      value: '1000000',
      validAfter: '0',
      validBefore: '1900000000',
      nonce: `0x${'11'.repeat(32)}`,
    },
  } as never;
  const SENDS: [string, (adapter: PaymentsAdapter) => Promise<unknown>][] = [
    [
      'a transfer of the coin',
      (adapter) => adapter.sendTransfer({ instructions: instructions('native'), account: ACCOUNT }),
    ],
    [
      'a transfer of a token',
      (adapter) => adapter.sendTransfer({ instructions: instructions(TOKEN), account: ACCOUNT }),
    ],
    ['a gasless authorization', (adapter) => adapter.signTransferAuthorization!({ typedData, account: ACCOUNT })],
    [
      'a sponsored batch',
      (adapter) =>
        adapter.sendSponsoredCalls!({
          calls: [{ to: TOKEN, value: '0', data: '0x' }],
          paymasterUrl: 'https://paymaster.test',
          chainId: BASE_SEPOLIA,
          account: ACCOUNT,
        }),
    ],
  ];
  const CASES = SENDS.flatMap(([name, send]) =>
    (['off', 'silent', { code: 4901 }] as const).map((switching) => [name, switching, send] as const),
  );

  it.each(CASES)('sends no %s while the wallet stays on Sepolia (%s)', async (_, switching, send) => {
    const { adapter, log } = await connected('0xaa36a7', switching);
    const error = await send(adapter).catch((caught: unknown) => caught);
    expect(walletErrorKind(error)).toBe('switchFailed');
    expect(error).toMatchObject({ step: 'switch' });
    expect(log.filter(([method]) => PAYING.has(method as string))).toEqual([]);
  });

  it('says that the wallet did not switch, from the button that switches and from the one that pays', async () => {
    const { adapter, log } = await connected('0xaa36a7', 'off');
    const quote = { instructions: instructions('native'), gasless: null } as never;
    const store = {
      getState: () => ({
        submit: async () => true,
        relay: async () => true,
        payeeCheck: { quote, status: 'verified' as const, signed: true },
      }),
    };
    const props = { adapter, store, quote, wallet: PHANTOM, path: 'transfer', paymasterUrl: null } as never;
    const step = () => render(usePayment, props) as ReturnType<typeof usePayment>;
    await step().switchNetwork();
    expect(step().problem).toBe('switchFailed');
    expect(problemText(defaultLabels, values, step().problem, null)).toBe(
      formatLabel(defaultLabels.pay.switchFailed, values),
    );
    await step().pay();
    expect(step().problem).toBe('switchFailed');
    expect(log.filter(([method]) => PAYING.has(method as string))).toEqual([]);
  });

  // A buyer may still be approving the switch in the wallet: a minute passes before the page stops waiting
  it('stops waiting for a switch the wallet never answers, and sends nothing', async () => {
    const { adapter, log } = await connected('0xaa36a7', 'hung');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const ended: unknown[] = [];
    const switching = adapter.switchChain!(BASE_SEPOLIA).catch((caught: unknown) => caught);
    const paying = adapter
      .sendTransfer({ instructions: instructions('native'), account: ACCOUNT })
      .catch((caught: unknown) => caught);
    void switching.then((error) => ended.push(error));
    void paying.then((error) => ended.push(error));
    await vi.advanceTimersByTimeAsync(59_000);
    expect(ended).toEqual([]);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(ended).toHaveLength(2);
    for (const error of ended) {
      expect(walletErrorKind(error)).toBe('switchFailed');
      expect(error).toMatchObject({ step: 'switch' });
    }
    expect(log.filter(([method]) => PAYING.has(method as string))).toEqual([]);
  });
});
