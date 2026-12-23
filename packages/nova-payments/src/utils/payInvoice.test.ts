import type { CheckoutQuote } from '@tuwaio/quasar-sdk/checkout';
import { describe, expect, it, vi } from 'vitest';

import type { PaymentsAdapter } from '../adapters/types';
import type { CheckoutWallet } from './methods';
import { payInvoice } from './payInvoice';
import { PaymentWalletError } from './walletErrors';

const ACCOUNT = '0x1111111111111111111111111111111111111111';
const wallet: CheckoutWallet = {
  address: ACCOUNT,
  chainId: 'eip155:8453',
  family: 'eip155',
  connectorType: 'evm:metamask',
  walletId: 'metamask',
  name: 'MetaMask',
  connection: { connectedAccount: 'ui-account' },
};
const instructions = {
  family: 'eip155' as const,
  chainId: 8453,
  to: '0x2222222222222222222222222222222222222222',
  token: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
  amount: '89540000',
  decimals: 6,
  symbol: 'USDC',
};
const typedData = {
  domain: { name: 'USD Coin', version: '2', chainId: 8453, verifyingContract: instructions.token },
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
    to: instructions.to,
    value: instructions.amount,
    validAfter: '0',
    validBefore: '1900000000',
    nonce: `0x${'11'.repeat(32)}`,
  },
};
const calls = [{ to: '0x3', value: '0', data: '0x' }];
const quote = {
  payer: `eip155:8453:${ACCOUNT}`,
  instructions,
  gasless: { relay: { typedData }, paymaster: { calls } },
} as unknown as CheckoutQuote;

/** The store's check of a quote's payee: verified, as a payment requires. */
const verified = (checked: CheckoutQuote = quote) => ({
  payeeCheck: { quote: checked, status: 'verified' as const, signed: true },
});

const fakes = () => {
  const actions = { submit: vi.fn(async () => true), relay: vi.fn(async () => true), ...verified() };
  const store = { getState: () => actions };
  const adapter: PaymentsAdapter = {
    family: 'eip155',
    getBalance: vi.fn(async () => 0n),
    sendTransfer: vi.fn(async () => '0xtransfer'),
    signTransferAuthorization: vi.fn(async () => '0xsignature'),
    sendSponsoredCalls: vi.fn(async () => '0xsponsored'),
  };
  return { actions, store, adapter };
};

describe('payInvoice', () => {
  it('sends the transfer and hands its hash to Quasar with the wallet', async () => {
    const { actions, store, adapter } = fakes();
    await expect(payInvoice({ adapter, store, quote, wallet, path: 'transfer', paymasterUrl: null })).resolves.toBe(
      true,
    );
    expect(adapter.sendTransfer).toHaveBeenCalledWith({
      instructions,
      account: ACCOUNT,
      connection: wallet.connection,
    });
    // With the sender: a price taken for a QR code meanwhile names no payer, and Quasar refused the hash without one
    expect(actions.submit).toHaveBeenCalledWith({
      txKey: '0xtransfer',
      from: ACCOUNT,
      connectorType: 'evm:metamask',
    });
  });

  it('says when the wallet is done, before Quasar records the payment', async () => {
    const { actions, store, adapter } = fakes();
    const order: string[] = [];
    actions.submit.mockImplementation(async () => (order.push('submit'), true));
    await payInvoice({
      adapter,
      store,
      quote,
      wallet,
      path: 'transfer',
      paymasterUrl: null,
      onWalletDone: () => order.push('wallet'),
    });
    expect(order).toEqual(['wallet', 'submit']);
  });

  it('signs the authorization and lets Quasar relay it', async () => {
    const { actions, store, adapter } = fakes();
    await payInvoice({ adapter, store, quote, wallet, path: 'relay', paymasterUrl: null });
    expect(adapter.signTransferAuthorization).toHaveBeenCalledWith({ typedData, account: ACCOUNT });
    expect(actions.relay).toHaveBeenCalledWith('0xsignature');
    expect(actions.submit).not.toHaveBeenCalled();
  });

  // Quasar signs nothing for a gasless payment the page sends: it sends the one call Quasar authorized, from a one-time account
  it('sends the call Quasar authorized for the signature from a one-time account through the paymaster', async () => {
    const { actions, adapter } = fakes();
    const call = { to: instructions.token, data: '0xe3ee160e' };
    const relayFromPage = vi.fn(async (_signature: string, send: (authorized: never) => Promise<string>) => {
      await expect(send({ status: 'authorized', chainId: 'eip155:8453', call } as never)).resolves.toBe('0xuserop');
      return true;
    });
    const sendOneTimeRelay = vi.fn(async () => '0xuserop');
    const onSent = vi.fn();
    await expect(
      payInvoice({
        adapter: { ...adapter, sendOneTimeRelay },
        store: { getState: () => ({ ...actions, relayFromPage }) },
        quote,
        wallet,
        path: 'relay',
        paymasterUrl: 'https://quasar/paymaster',
        onSent,
      }),
    ).resolves.toBe(true);
    expect(adapter.signTransferAuthorization).toHaveBeenCalledWith({ typedData, account: ACCOUNT });
    expect(relayFromPage).toHaveBeenCalledWith('0xsignature', expect.any(Function));
    expect(sendOneTimeRelay).toHaveBeenCalledWith({
      chainId: 'eip155:8453',
      call,
      paymasterUrl: 'https://quasar/paymaster',
    });
    expect(actions.relay).not.toHaveBeenCalled();
    // A user operation is no transaction of the wallet
    expect(onSent).not.toHaveBeenCalled();
  });

  it('lets Quasar relay the signature without the paymaster URL, the store action or the adapter method', async () => {
    const { actions, store, adapter } = fakes();
    const relayFromPage = vi.fn(async () => true);
    const sendOneTimeRelay = vi.fn(async () => '0xuserop');
    const withPage = { getState: () => ({ ...actions, relayFromPage }) };
    await payInvoice({
      adapter: { ...adapter, sendOneTimeRelay },
      store: withPage,
      quote,
      wallet,
      path: 'relay',
      paymasterUrl: null,
    });
    await payInvoice({
      adapter: { ...adapter, sendOneTimeRelay },
      store,
      quote,
      wallet,
      path: 'relay',
      paymasterUrl: 'https://quasar/pm',
    });
    await payInvoice({ adapter, store: withPage, quote, wallet, path: 'relay', paymasterUrl: 'https://quasar/pm' });
    expect(actions.relay).toHaveBeenCalledTimes(3);
    expect(relayFromPage).not.toHaveBeenCalled();
    expect(sendOneTimeRelay).not.toHaveBeenCalled();
  });

  it('sends the sponsored calls with the paymaster and hands the transaction hash to Quasar', async () => {
    const { actions, store, adapter } = fakes();
    // The wallet is still on Ethereum: the calls go on the quote's chain
    const onEthereum = { ...wallet, chainId: 'eip155:1' };
    await payInvoice({
      adapter,
      store,
      quote,
      wallet: onEthereum,
      path: 'paymaster',
      paymasterUrl: 'https://quasar/paymaster',
    });
    expect(adapter.sendSponsoredCalls).toHaveBeenCalledWith({
      calls,
      paymasterUrl: 'https://quasar/paymaster',
      chainId: 'eip155:8453',
      account: ACCOUNT,
      onLate: expect.any(Function),
    });
    expect(actions.submit).toHaveBeenCalledWith({
      txKey: '0xsponsored',
      from: ACCOUNT,
      connectorType: 'evm:metamask',
    });
  });

  // The adapter stopped waiting and told the buyer not to pay again: the batch that lands later still reaches Quasar
  it('hands over a sponsored batch that lands after the adapter stopped waiting', async () => {
    const onSent = vi.fn();
    let late: ((txKey: string) => void) | undefined;
    const adapter = {
      family: 'eip155',
      sendSponsoredCalls: vi.fn(async (params: { onLate?: (txKey: string) => void }) => {
        late = params.onLate;
        throw new Error('not confirmed yet');
      }),
    } as never;
    const submit = vi.fn(async () => true);
    const sponsored = {
      instructions: { family: 'eip155', chainId: 8453 },
      gasless: { paymaster: { calls: [] } },
    } as unknown as CheckoutQuote;
    const paying = payInvoice({
      adapter,
      store: { getState: () => ({ submit, relay: vi.fn(), ...verified(sponsored) }) } as never,
      quote: sponsored,
      wallet: { address: ACCOUNT, connectorType: 'evm:metamask' } as never,
      path: 'paymaster',
      paymasterUrl: 'https://quasar/paymaster',
      onSent,
    });
    await expect(paying).rejects.toThrow('not confirmed yet');
    late!('0xlate');
    expect(onSent).toHaveBeenCalledWith('0xlate');
    expect(submit).toHaveBeenCalledWith({ txKey: '0xlate', from: ACCOUNT, connectorType: 'evm:metamask' });
  });

  it('names the transaction the wallet sent before Quasar records it, and none for a gasless signature', async () => {
    const { actions, store, adapter } = fakes();
    const order: string[] = [];
    actions.submit.mockImplementation(async () => (order.push('submit'), true));
    const onSent = vi.fn((txKey: string) => order.push(`sent ${txKey}`));
    await payInvoice({ adapter, store, quote, wallet, path: 'transfer', paymasterUrl: null, onSent });
    expect(order).toEqual(['sent 0xtransfer', 'submit']);

    await payInvoice({ adapter, store, quote, wallet, path: 'paymaster', paymasterUrl: 'https://quasar/pm', onSent });
    expect(onSent).toHaveBeenLastCalledWith('0xsponsored');

    onSent.mockClear();
    await payInvoice({ adapter, store, quote, wallet, path: 'relay', paymasterUrl: null, onSent });
    expect(onSent).not.toHaveBeenCalled();
  });

  it('says the wallet is done as soon as it accepted the sponsored calls, before they are included', async () => {
    const { store, adapter } = fakes();
    const order: string[] = [];
    adapter.sendSponsoredCalls = vi.fn(async ({ onSent }) => {
      onSent?.();
      order.push('included');
      return '0xsponsored';
    });
    await payInvoice({
      adapter,
      store,
      quote,
      wallet,
      path: 'paymaster',
      paymasterUrl: 'https://quasar/pm',
      onWalletDone: () => order.push('wallet done'),
    });
    expect(order.slice(0, 2)).toEqual(['wallet done', 'included']);
  });

  it('refuses a path the adapter or the quote cannot take', async () => {
    const { store, adapter } = fakes();
    const bare: PaymentsAdapter = {
      family: 'eip155',
      getBalance: adapter.getBalance,
      sendTransfer: adapter.sendTransfer,
    };
    await expect(
      payInvoice({ adapter: bare, store, quote, wallet, path: 'relay', paymasterUrl: null }),
    ).rejects.toEqual(expect.objectContaining({ kind: 'unsupported' }));
    await expect(
      payInvoice({ adapter, store, quote, wallet, path: 'paymaster', paymasterUrl: null }),
    ).rejects.toBeInstanceOf(PaymentWalletError);
    const noGasless = { ...quote, gasless: null };
    await expect(
      payInvoice({
        adapter,
        store: { getState: () => ({ ...store.getState(), ...verified(noGasless) }) },
        quote: noGasless,
        wallet,
        path: 'relay',
        paymasterUrl: null,
      }),
    ).rejects.toEqual(expect.objectContaining({ kind: 'unsupported' }));
  });

  // A step that showed a price before the store verified its payee must still send nothing: the wallet is never asked
  it('sends nothing for a quote whose payee the store has not verified', async () => {
    const { actions, adapter } = fakes();
    const checks = [
      null,
      { quote, status: 'checking' as const },
      { quote, status: 'refused' as const, reason: 'payee_not_pinned' as const },
      // The check of another quote, even a verified one
      { quote: { ...quote }, status: 'verified' as const, signed: true },
    ];
    for (const payeeCheck of checks) {
      for (const path of ['transfer', 'relay', 'paymaster'] as const) {
        await expect(
          payInvoice({
            adapter,
            store: { getState: () => ({ ...actions, payeeCheck }) },
            quote,
            wallet,
            path,
            paymasterUrl: 'https://quasar/pm',
          }),
        ).rejects.toEqual(expect.objectContaining({ kind: 'unsupported' }));
      }
    }
    expect(adapter.sendTransfer).not.toHaveBeenCalled();
    expect(adapter.signTransferAuthorization).not.toHaveBeenCalled();
    expect(adapter.sendSponsoredCalls).not.toHaveBeenCalled();
    expect(actions.submit).not.toHaveBeenCalled();
  });

  // Re-validates the typed data against the quote and connected wallet right before signing, even if payeeCheck was bypassed
  it('refuses to sign a relay authorization that fails strict EIP-712 validation', async () => {
    const { actions, adapter } = fakes();
    const badPayloads = [
      { ...typedData, primaryType: 'Permit' },
      { ...typedData, domain: { ...typedData.domain, chainId: 1 } },
      { ...typedData, domain: { ...typedData.domain, verifyingContract: ACCOUNT } },
      { ...typedData, message: { ...typedData.message, to: ACCOUNT } },
      { ...typedData, message: { ...typedData.message, value: '999999999' } },
      { ...typedData, message: { ...typedData.message, from: instructions.to } },
    ];
    for (const bad of badPayloads) {
      const badQuote = { ...quote, gasless: { relay: { typedData: bad } } } as unknown as CheckoutQuote;
      await expect(
        payInvoice({
          adapter,
          store: { getState: () => ({ ...actions, ...verified(badQuote) }) },
          quote: badQuote,
          wallet,
          path: 'relay',
          paymasterUrl: null,
        }),
      ).rejects.toEqual(expect.objectContaining({ kind: 'unsupported' }));
    }
    expect(adapter.signTransferAuthorization).not.toHaveBeenCalled();
  });
});
