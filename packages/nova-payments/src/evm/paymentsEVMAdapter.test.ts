import { OrbitAdapter } from '@tuwaio/orbit-core';
import { TransactionTracker } from '@tuwaio/pulsar-core';
import {
  type MetaAddressRecord,
  metaAddressRecordText,
  type PaymentInstructions,
  type PayoutRecord,
  payoutRecordText,
  type TransferAuthorizationTypedData,
} from '@tuwaio/quasar-sdk/checkout';
import type { Config } from '@wagmi/core';
import { encodeFunctionData, erc20Abi } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { baseSepolia } from 'viem/chains';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const wagmi = vi.hoisted(() => ({
  getBalance: vi.fn(),
  readContract: vi.fn(),
  estimateGas: vi.fn(),
  estimateFeesPerGas: vi.fn(),
  getCapabilities: vi.fn(),
  switchChain: vi.fn(),
  sendTransaction: vi.fn(),
  writeContract: vi.fn(),
  getConnectorClient: vi.fn(),
  getConnection: vi.fn(),
  sendCalls: vi.fn(),
  waitForCallsStatus: vi.fn(),
  signMessage: vi.fn(),
  verifyMessage: vi.fn(),
  getTransaction: vi.fn(),
  getTransactionReceipt: vi.fn(),
}));
vi.mock('@wagmi/core', () => wagmi);

const { paymentsEVMAdapter } = await import('./paymentsEVMAdapter');

const config = { chains: [baseSepolia] } as unknown as Config;
const ACCOUNT = '0x1111111111111111111111111111111111111111';
const MERCHANT = '0x2222222222222222222222222222222222222222';
const USDC = '0x036CbD53842c5426634e7929541eC2318f3dCF7e';
const BASE_SEPOLIA = 'eip155:84532';
const usdc: PaymentInstructions = {
  family: 'eip155',
  chainId: 84532,
  to: MERCHANT,
  token: USDC,
  amount: '89540000',
  decimals: 6,
  symbol: 'USDC',
};
const eth: PaymentInstructions = { ...usdc, token: 'native', amount: '37308333333333334', decimals: 18, symbol: 'ETH' };

beforeEach(() => {
  for (const mock of Object.values(wagmi)) mock.mockReset();
  wagmi.getConnection.mockReturnValue({ connector: { id: 'io.metamask', type: 'injected' } });
});

describe('paymentsEVMAdapter', () => {
  it('reads the balance of the native coin and of a token on the chain of the method', async () => {
    const adapter = paymentsEVMAdapter(config);
    wagmi.getBalance.mockResolvedValue({ value: 80n });
    wagmi.readContract.mockResolvedValue(52_100_000n);
    await expect(adapter.getBalance({ chainId: BASE_SEPOLIA, account: ACCOUNT, token: 'native' })).resolves.toBe(80n);
    expect(wagmi.getBalance).toHaveBeenCalledWith(config, { address: ACCOUNT, chainId: 84532 });
    await expect(adapter.getBalance({ chainId: BASE_SEPOLIA, account: ACCOUNT, token: USDC })).resolves.toBe(
      52_100_000n,
    );
    expect(wagmi.readContract).toHaveBeenCalledWith(config, {
      address: USDC,
      abi: erc20Abi,
      functionName: 'balanceOf',
      args: [ACCOUNT],
      chainId: 84532,
    });
  });

  it('estimates the network fee of the transfer in the native coin of the chain', async () => {
    wagmi.estimateGas.mockResolvedValue(50_000n);
    wagmi.estimateFeesPerGas.mockResolvedValue({ maxFeePerGas: 1_000_000_000n });
    await expect(paymentsEVMAdapter(config).estimateFee!({ instructions: usdc, account: ACCOUNT })).resolves.toEqual({
      amount: 50_000_000_000_000n,
      decimals: 18,
      symbol: 'ETH',
    });
    expect(wagmi.estimateGas).toHaveBeenCalledWith(config, {
      account: ACCOUNT,
      chainId: 84532,
      to: USDC,
      data: encodeFunctionData({ abi: erc20Abi, functionName: 'transfer', args: [MERCHANT, 89_540_000n] }),
    });
  });

  it('knows a wallet that takes a paymaster on the chain, and treats an unknown answer as no', async () => {
    const adapter = paymentsEVMAdapter(config);
    wagmi.getCapabilities.mockResolvedValueOnce({ paymasterService: { supported: true } });
    await expect(adapter.canSponsorCalls!({ chainId: BASE_SEPOLIA, account: ACCOUNT })).resolves.toBe(true);
    expect(wagmi.getCapabilities).toHaveBeenCalledWith(config, { account: ACCOUNT, chainId: 84532 });
    wagmi.getCapabilities.mockResolvedValueOnce({});
    await expect(adapter.canSponsorCalls!({ chainId: BASE_SEPOLIA, account: ACCOUNT })).resolves.toBe(false);
    wagmi.getCapabilities.mockRejectedValueOnce(new Error('Method not supported'));
    await expect(adapter.canSponsorCalls!({ chainId: BASE_SEPOLIA, account: ACCOUNT })).resolves.toBe(false);
  });

  it('switches the wallet to the chain of the payment', async () => {
    await paymentsEVMAdapter(config).switchChain!(BASE_SEPOLIA);
    expect(wagmi.switchChain).toHaveBeenCalledWith(config, { chainId: 84532 });
  });

  it('sends a token transfer or the native coin from the account, on the chain of the quote', async () => {
    const adapter = paymentsEVMAdapter(config);
    wagmi.estimateGas.mockResolvedValue(21_000n);
    wagmi.writeContract.mockResolvedValue('0xtoken');
    wagmi.sendTransaction.mockResolvedValue('0xnative');
    await expect(adapter.sendTransfer({ instructions: usdc, account: ACCOUNT })).resolves.toBe('0xtoken');
    expect(wagmi.writeContract).toHaveBeenCalledWith(config, {
      account: ACCOUNT,
      chainId: 84532,
      address: USDC,
      abi: erc20Abi,
      functionName: 'transfer',
      args: [MERCHANT, 89_540_000n],
    });
    await expect(adapter.sendTransfer({ instructions: eth, account: ACCOUNT })).resolves.toBe('0xnative');
    expect(wagmi.sendTransaction).toHaveBeenCalledWith(config, {
      account: ACCOUNT,
      chainId: 84532,
      to: MERCHANT,
      value: 37_308_333_333_333_334n,
      gas: 26_250n,
    });
  });

  // OneKey sent 0.0033 ETH to a merchant whose address is a MetaMask smart account (EIP-7702 delegation), with a gas
  // limit of 21 862 it chose itself. Receiving ETH there runs the delegated code and costs 24 393: the transaction
  // reverted out of gas, and the buyer paid the fee for nothing
  it("gives the wallet the gas limit the app's RPC estimates, with headroom, so a delegated recipient gets its gas", async () => {
    const adapter = paymentsEVMAdapter(config);
    wagmi.estimateGas.mockResolvedValue(24_393n);
    wagmi.sendTransaction.mockResolvedValue('0xnative');
    await adapter.sendTransfer({ instructions: eth, account: ACCOUNT });
    // Estimated on the app's transport for the quote's chain, from the payer, for exactly the transfer it sends
    expect(wagmi.estimateGas).toHaveBeenCalledWith(config, {
      account: ACCOUNT,
      chainId: 84532,
      to: MERCHANT,
      value: 37_308_333_333_333_334n,
    });
    const { gas } = wagmi.sendTransaction.mock.calls[0][1] as { gas: bigint };
    expect(gas).toBe(30_492n);
    expect(gas).toBeGreaterThan(24_393n);
  });

  // A token transfer runs no code of the recipient, and the wallet's own margin (MetaMask's 1.5) covers a balance slot
  // written from zero, which a 25% margin on an estimate made while it held tokens does not
  it("leaves the gas of a token transfer to the wallet's own estimate", async () => {
    const adapter = paymentsEVMAdapter(config);
    wagmi.writeContract.mockResolvedValue('0xtoken');
    await adapter.sendTransfer({ instructions: usdc, account: ACCOUNT });
    expect(wagmi.estimateGas).not.toHaveBeenCalled();
    expect(wagmi.writeContract.mock.calls[0][1]).not.toHaveProperty('gas');
  });

  // An estimate that fails decides nothing: the wallet estimates itself, as before, and shows its own error if any
  it('leaves the gas to the wallet when the estimate fails', async () => {
    const adapter = paymentsEVMAdapter(config);
    wagmi.estimateGas.mockRejectedValue(new Error('rpc down'));
    wagmi.sendTransaction.mockResolvedValue('0xnative');
    await expect(adapter.sendTransfer({ instructions: eth, account: ACCOUNT })).resolves.toBe('0xnative');
    expect(wagmi.sendTransaction.mock.calls[0][1]).not.toHaveProperty('gas');
  });

  it('refuses to pay from a Safe, whose key is not the transaction Quasar follows', async () => {
    wagmi.getConnection.mockReturnValue({ connector: { id: 'safe', type: 'safe' } });
    const adapter = paymentsEVMAdapter(config);
    await expect(adapter.sendTransfer({ instructions: usdc, account: ACCOUNT })).rejects.toMatchObject({
      kind: 'unsupported',
    });
    expect(wagmi.writeContract).not.toHaveBeenCalled();
  });

  it("signs the engine's EIP-3009 typed data as it is, with eth_signTypedData_v4 on the chain of its domain", async () => {
    const request = vi.fn(async () => '0xsignature');
    wagmi.getConnectorClient.mockResolvedValue({ request });
    const typedData: TransferAuthorizationTypedData = {
      domain: { name: 'USDC', version: '2', chainId: 84532, verifyingContract: USDC },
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
        to: MERCHANT,
        value: '89540000',
        validAfter: '0',
        validBefore: '1900000000',
        nonce: `0x${'22'.repeat(32)}`,
      },
    };
    await expect(paymentsEVMAdapter(config).signTransferAuthorization!({ typedData, account: ACCOUNT })).resolves.toBe(
      '0xsignature',
    );
    expect(wagmi.getConnectorClient).toHaveBeenCalledWith(config, { chainId: 84532 });
    expect(request).toHaveBeenCalledWith({
      method: 'eth_signTypedData_v4',
      params: [ACCOUNT, JSON.stringify(typedData)],
    });
  });

  it('refuses to sign an invalid or mismatched EIP-712 transfer authorization', async () => {
    const request = vi.fn(async () => '0xsignature');
    wagmi.getConnectorClient.mockResolvedValue({ request });
    const valid: TransferAuthorizationTypedData = {
      domain: { name: 'USDC', version: '2', chainId: 84532, verifyingContract: USDC },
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
        to: MERCHANT,
        value: '89540000',
        validAfter: '0',
        validBefore: '1900000000',
        nonce: `0x${'22'.repeat(32)}`,
      },
    };
    const invalidCases: TransferAuthorizationTypedData[] = [
      { ...valid, primaryType: 'Permit' },
      { ...valid, types: { ...valid.types, Permit: [{ name: 'spender', type: 'address' }] } },
      { ...valid, message: { ...valid.message, from: MERCHANT } },
      { ...valid, message: { ...valid.message, nonce: '0x1234' } },
      { ...valid, domain: { ...valid.domain, chainId: 0 } },
    ];
    for (const typedData of invalidCases) {
      await expect(
        paymentsEVMAdapter(config).signTransferAuthorization!({ typedData, account: ACCOUNT }),
      ).rejects.toMatchObject({ kind: 'unsupported' });
    }
    expect(request).not.toHaveBeenCalled();
  });

  it('sends the sponsored calls with the paymaster, says when the wallet accepted them, and returns their transaction', async () => {
    const order: string[] = [];
    wagmi.sendCalls.mockImplementation(async () => (order.push('sent'), { id: 'batch-1' }));
    wagmi.waitForCallsStatus.mockImplementation(async () => {
      order.push('included');
      return { status: 'success', receipts: [{ transactionHash: '0xincluded' }] };
    });
    const calls = [{ to: USDC, value: '0x0', data: '0xa9059cbb' }];
    await expect(
      paymentsEVMAdapter(config).sendSponsoredCalls!({
        calls,
        paymasterUrl: 'https://quasar/paymaster',
        chainId: BASE_SEPOLIA,
        account: ACCOUNT,
        onSent: () => order.push('wallet done'),
      }),
    ).resolves.toBe('0xincluded');
    expect(order).toEqual(['sent', 'wallet done', 'included']);
    expect(wagmi.sendCalls).toHaveBeenCalledWith(config, {
      account: ACCOUNT,
      chainId: 84532,
      calls: [{ to: USDC, value: 0n, data: '0xa9059cbb' }],
      capabilities: { paymasterService: { url: 'https://quasar/paymaster' } },
    });
    expect(wagmi.waitForCallsStatus).toHaveBeenCalledWith(config, { id: 'batch-1', timeout: 180_000 });

    wagmi.waitForCallsStatus.mockResolvedValueOnce({ status: 'failure', receipts: [] });
    await expect(
      paymentsEVMAdapter(config).sendSponsoredCalls!({
        calls,
        paymasterUrl: 'u',
        chainId: BASE_SEPOLIA,
        account: ACCOUNT,
      }),
    ).rejects.toMatchObject({ kind: 'failed' });
  });

  it('describes a sent payment as a pending Pulsar transaction followed by its hash', () => {
    vi.spyOn(Date, 'now').mockReturnValue(1_791_000_000_500);
    const tx = paymentsEVMAdapter(config).pulsarTransaction!({
      txKey: '0xhash',
      instructions: usdc,
      account: ACCOUNT,
      connectorType: 'evm:metamask',
      title: 'Payment to Acme Labs',
      description: '89.54 USDC · INV-2026-42',
      payload: { quasarInvoice: 'inv_1' },
    });
    expect(tx).toEqual({
      adapter: OrbitAdapter.EVM,
      tracker: TransactionTracker.Ethereum,
      txKey: '0xhash',
      hash: '0xhash',
      chainId: 84532,
      from: ACCOUNT,
      to: USDC,
      type: 'payment',
      connectorType: 'evm:metamask',
      title: 'Payment to Acme Labs',
      description: '89.54 USDC · INV-2026-42',
      payload: { quasarInvoice: 'inv_1' },
      pending: true,
      localTimestamp: 1_791_000_000,
      isTrackedModalOpen: false,
    });
    vi.restoreAllMocks();
  });

  it("links a transaction to the chain's block explorer", () => {
    const adapter = paymentsEVMAdapter(config);
    expect(adapter.explorerUrl!({ chainId: BASE_SEPOLIA, txKey: '0xhash' })).toBe(
      'https://sepolia.basescan.org/tx/0xhash',
    );
    expect(adapter.explorerAddressUrl!({ chainId: BASE_SEPOLIA, address: '0xme' })).toBe(
      'https://sepolia.basescan.org/address/0xme',
    );
    expect(adapter.explorerAddressUrl!({ chainId: 'eip155:1', address: '0xme' })).toBeUndefined();
    expect(adapter.explorerUrl!({ chainId: 'eip155:1', txKey: '0xhash' })).toBeUndefined();
  });

  it('says a sponsored batch is not confirmed yet, and hands it over when it lands', async () => {
    let lands: (value: unknown) => void = () => undefined;
    wagmi.sendCalls.mockResolvedValue({ id: '0xbatch' });
    wagmi.waitForCallsStatus
      .mockRejectedValueOnce(Object.assign(new Error('timed out'), { name: 'WaitForCallsStatusTimeoutError' }))
      .mockImplementationOnce(() => new Promise((resolve) => (lands = resolve)));
    const onLate = vi.fn();
    await expect(
      paymentsEVMAdapter(config).sendSponsoredCalls!({
        calls: [],
        paymasterUrl: 'https://quasar/paymaster',
        chainId: BASE_SEPOLIA,
        account: ACCOUNT,
        onLate,
      }),
    ).rejects.toMatchObject({ kind: 'sentUnconfirmed' });
    lands({ status: 'success', receipts: [{ transactionHash: '0xlate' }] });
    await vi.waitFor(() => expect(onLate).toHaveBeenCalledWith('0xlate'));
  });

  // The wallet took the batch: from here on nothing may say that nothing was sent, or the buyer pays again
  it('says a sponsored payment may have gone out when the status read fails after the wallet took it', async () => {
    let lands!: (value: unknown) => void;
    wagmi.sendCalls.mockResolvedValue({ id: 'batch-1' });
    wagmi.waitForCallsStatus
      .mockRejectedValueOnce(new Error('ConnectorNotConnectedError'))
      .mockImplementationOnce(() => new Promise((resolve) => (lands = resolve)));
    const onLate = vi.fn();
    await expect(
      paymentsEVMAdapter(config).sendSponsoredCalls!({
        calls: [],
        paymasterUrl: 'https://quasar/paymaster',
        chainId: BASE_SEPOLIA,
        account: ACCOUNT,
        onLate,
      }),
    ).rejects.toMatchObject({ kind: 'sentUnconfirmed' });
    lands({ status: 'success', receipts: [{ transactionHash: '0xlate' }] });
    await vi.waitFor(() => expect(onLate).toHaveBeenCalledWith('0xlate'));
  });

  it('says a sponsored payment may have gone out when the wallet reports success with no receipt', async () => {
    wagmi.sendCalls.mockResolvedValue({ id: 'batch-1' });
    wagmi.waitForCallsStatus
      .mockResolvedValueOnce({ status: 'success', receipts: [] })
      .mockImplementationOnce(() => new Promise(() => undefined));
    await expect(
      paymentsEVMAdapter(config).sendSponsoredCalls!({
        calls: [],
        paymasterUrl: 'https://quasar/paymaster',
        chainId: BASE_SEPOLIA,
        account: ACCOUNT,
      }),
    ).rejects.toMatchObject({ kind: 'sentUnconfirmed' });
  });

  it('keeps following a batch after a failed read until its hash comes', async () => {
    vi.useFakeTimers();
    try {
      wagmi.sendCalls.mockResolvedValue({ id: 'batch-1' });
      wagmi.waitForCallsStatus
        .mockRejectedValueOnce(new Error('session dropped'))
        .mockRejectedValueOnce(new Error('session dropped'))
        .mockResolvedValueOnce({ status: 'success', receipts: [{ transactionHash: '0xlate' }] });
      const onLate = vi.fn();
      await expect(
        paymentsEVMAdapter(config).sendSponsoredCalls!({
          calls: [],
          paymasterUrl: 'https://quasar/paymaster',
          chainId: BASE_SEPOLIA,
          account: ACCOUNT,
          onLate,
        }),
      ).rejects.toMatchObject({ kind: 'sentUnconfirmed' });
      await vi.advanceTimersByTimeAsync(60_000);
      expect(onLate).toHaveBeenCalledWith('0xlate');
    } finally {
      vi.useRealTimers();
    }
  });

  it('tells when the wallet took a batch, and follows one taken before a reload', async () => {
    wagmi.sendCalls.mockResolvedValue({ id: 'batch-1' });
    wagmi.waitForCallsStatus.mockResolvedValueOnce({ status: 'success', receipts: [{ transactionHash: '0xdone' }] });
    const onAccepted = vi.fn();
    await paymentsEVMAdapter(config).sendSponsoredCalls!({
      calls: [],
      paymasterUrl: 'u',
      chainId: BASE_SEPOLIA,
      account: ACCOUNT,
      onAccepted,
    });
    expect(onAccepted).toHaveBeenCalledWith('batch-1');

    wagmi.waitForCallsStatus.mockResolvedValueOnce({ status: 'success', receipts: [{ transactionHash: '0xlate' }] });
    const onLate = vi.fn();
    paymentsEVMAdapter(config).followSponsoredCalls!({ batchId: 'batch-1', until: Date.now() + 60_000, onLate });
    await vi.waitFor(() => expect(onLate).toHaveBeenCalledWith('0xlate'));
  });

  describe('a Safe connected through WalletConnect', () => {
    const connectedThrough = (name: string) =>
      wagmi.getConnection.mockReturnValue({
        connector: {
          id: 'walletConnect',
          type: 'walletConnect',
          getProvider: async () => ({ session: { peer: { metadata: { name } } } }),
        },
      });

    it.each(['Safe{Wallet}', 'Safe', 'safe wallet'])(
      'refuses %s: its hash is not a transaction Quasar can follow',
      async (name) => {
        connectedThrough(name);
        const adapter = paymentsEVMAdapter(config);
        await expect(adapter.sendTransfer({ instructions: usdc, account: ACCOUNT })).rejects.toMatchObject({
          kind: 'unsupported',
        });
        await expect(
          adapter.signMessage!({ message: 'm', account: ACCOUNT, chainId: BASE_SEPOLIA }),
        ).rejects.toMatchObject({
          kind: 'unsupported',
        });
        await expect(
          adapter.signTransferAuthorization!({ typedData: { domain: { chainId: 84532 } } as never, account: ACCOUNT }),
        ).rejects.toMatchObject({ kind: 'unsupported' });
        await expect(
          adapter.sendSponsoredCalls!({ calls: [], paymasterUrl: 'u', chainId: BASE_SEPOLIA, account: ACCOUNT }),
        ).rejects.toMatchObject({ kind: 'unsupported' });
        expect(wagmi.writeContract).not.toHaveBeenCalled();
        expect(wagmi.getConnectorClient).not.toHaveBeenCalled();
      },
    );

    it('lets SafePal pay: it is another wallet that sends its own transactions', async () => {
      connectedThrough('SafePal');
      wagmi.writeContract.mockResolvedValue('0xhash');
      await expect(paymentsEVMAdapter(config).sendTransfer({ instructions: usdc, account: ACCOUNT })).resolves.toBe(
        '0xhash',
      );
    });

    it('lets a wallet pay when its session cannot be read: nothing says it is a Safe', async () => {
      wagmi.getConnection.mockReturnValue({
        connector: { id: 'walletConnect', type: 'walletConnect', getProvider: () => Promise.reject(new Error('no')) },
      });
      wagmi.writeContract.mockResolvedValue('0xhash');
      await expect(paymentsEVMAdapter(config).sendTransfer({ instructions: usdc, account: ACCOUNT })).resolves.toBe(
        '0xhash',
      );
    });
  });

  it('refuses a chain that is not EVM', async () => {
    await expect(
      paymentsEVMAdapter(config).getBalance({
        chainId: 'solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1',
        account: ACCOUNT,
        token: 'native',
      }),
    ).rejects.toThrow('not an EVM chain');
  });

  it('signs the payer confirmation of Quasar with personal_sign, exactly as Quasar wrote it', async () => {
    wagmi.signMessage.mockResolvedValue('0xsigned');
    const message = 'shop.example wants you to sign in with your Ethereum account:\n0x1111…';
    await expect(
      paymentsEVMAdapter(config).signMessage!({ message, account: ACCOUNT, chainId: BASE_SEPOLIA }),
    ).resolves.toBe('0xsigned');
    expect(wagmi.signMessage).toHaveBeenCalledWith(config, { account: ACCOUNT, message });
  });

  it('refuses to confirm a Safe, which cannot pay this checkout', async () => {
    wagmi.getConnection.mockReturnValue({ connector: { id: 'safe', type: 'safe' } });
    await expect(
      paymentsEVMAdapter(config).signMessage!({ message: 'm', account: ACCOUNT, chainId: BASE_SEPOLIA }),
    ).rejects.toMatchObject({ kind: 'unsupported' });
    expect(wagmi.signMessage).not.toHaveBeenCalled();
  });
});

describe('paymentsEVMAdapter: the payout record of a quote', () => {
  const BASE = 'eip155:8453';
  const recordOf = (address: string): PayoutRecord => ({
    version: 1,
    type: 'address',
    app: 'app_7Kq2',
    chains: ['eip155:1', BASE],
    address,
    issuedAt: '2026-11-15T01:30:00.000Z',
  });

  it("takes an ordinary wallet's own signature in the page, without a request", async () => {
    const owner = privateKeyToAccount(generatePrivateKey());
    const record = recordOf(owner.address);
    const signature = await owner.signMessage({ message: payoutRecordText(record) });
    await expect(paymentsEVMAdapter(config).verifyPayoutRecord!({ record, signature, chainId: BASE })).resolves.toBe(
      true,
    );
    expect(wagmi.verifyMessage).not.toHaveBeenCalled();
  });

  // A smart wallet's signature recovers to no key of its own: its contract on the quote's network answers for it
  it("puts any other signature to the wallet's contract on the quote's network", async () => {
    const record = recordOf('0x52908400098527886E0F7030069857D2E4169EE7');
    const signature = await privateKeyToAccount(generatePrivateKey()).signMessage({
      message: payoutRecordText(record),
    });
    const verify = paymentsEVMAdapter(config).verifyPayoutRecord!;
    wagmi.verifyMessage.mockResolvedValueOnce(false);
    await expect(verify({ record, signature, chainId: BASE })).resolves.toBe(false);
    expect(wagmi.verifyMessage).toHaveBeenCalledWith(config, {
      address: record.address,
      message: payoutRecordText(record),
      signature,
      chainId: 8453,
    });
    wagmi.verifyMessage.mockResolvedValueOnce(true);
    await expect(verify({ record, signature, chainId: BASE })).resolves.toBe(true);
  });

  it('refuses a signature that is not hex, without a request', async () => {
    const record = recordOf('0x52908400098527886E0F7030069857D2E4169EE7');
    await expect(
      paymentsEVMAdapter(config).verifyPayoutRecord!({ record, signature: 'signed', chainId: BASE }),
    ).resolves.toBe(false);
    expect(wagmi.verifyMessage).not.toHaveBeenCalled();
  });
});

describe("paymentsEVMAdapter: an invoice's own address", () => {
  const BASE = 'eip155:8453';
  /** Quasar's frozen vector: the meta-address of its test wallet, the one-time key of index 0 and its address. */
  const META =
    'st:eth:0x03730b233d71c2cacf3eafde565dcc253ecd7c9f8f0eb71b1537eba38b740f81bd039add8463fd9ad9411f6ff0457f599adb680dc701f6dd69a99e81d122457ddec9';
  const R0 = '0xda798b43f121542887649d6397efa7663f2f6c124efd4684d799773ae1c5e928';
  const ADDRESS0 = '0x91e3d440bAD234d893C7eBbB7f0cd8DEE584E1Ae';
  const recordOf = (address: string): MetaAddressRecord => ({
    version: 2,
    type: 'meta-address',
    app: 'app_7Kq2',
    chains: [BASE],
    address,
    metaAddress: META,
    keyDomain: 'dashboard.example.com',
    keyAppId: 'app_7Kq2',
    issuedAt: '2026-11-15T12:00:00.000Z',
  });
  const signed = async (signer = privateKeyToAccount(generatePrivateKey()), wallet?: string) => {
    const record = recordOf(wallet ?? signer.address);
    return { record, signature: await signer.signMessage({ message: metaAddressRecordText(record) }) };
  };

  // Shown only when the payout wallet signed the meta-address and the one-time key gives this very address from it
  it('takes an address that comes from the meta-address its payout wallet signed, without a request', async () => {
    const { record, signature } = await signed();
    const verify = paymentsEVMAdapter(config).verifyInvoiceAddress!;
    const invoiceAddress = { record, signature, index: '0', ephemeralPrivateKey: R0 };
    await expect(verify({ invoiceAddress, address: ADDRESS0, chainId: BASE })).resolves.toBe(true);
    await expect(verify({ invoiceAddress, address: ADDRESS0.toLowerCase(), chainId: BASE })).resolves.toBe(true);
    expect(wagmi.verifyMessage).not.toHaveBeenCalled();
  });

  // A swap in Quasar's database: another address, another key, or a record another wallet signed for the payout wallet
  it('refuses another address, another one-time key, and a record its wallet did not sign', async () => {
    const verify = paymentsEVMAdapter(config).verifyInvoiceAddress!;
    const { record, signature } = await signed();
    const own = { record, signature, index: '0', ephemeralPrivateKey: R0 };
    await expect(
      verify({ invoiceAddress: own, address: '0x52908400098527886E0F7030069857D2E4169EE7', chainId: BASE }),
    ).resolves.toBe(false);
    const otherKey = { ...own, ephemeralPrivateKey: `${R0.slice(0, -1)}9` };
    await expect(verify({ invoiceAddress: otherKey, address: ADDRESS0, chainId: BASE })).resolves.toBe(false);
    const forged = await signed(
      privateKeyToAccount(generatePrivateKey()),
      '0x52908400098527886E0F7030069857D2E4169EE7',
    );
    await expect(
      verify({ invoiceAddress: { ...forged, index: '0', ephemeralPrivateKey: R0 }, address: ADDRESS0, chainId: BASE }),
    ).resolves.toBe(false);
    await expect(
      verify({ invoiceAddress: { ...own, signature: 'signed' }, address: ADDRESS0, chainId: BASE }),
    ).resolves.toBe(false);
    // A smart wallet's contract is never asked: only an ordinary wallet makes the keys
    expect(wagmi.verifyMessage).not.toHaveBeenCalled();
  });
});

// A wallet set its own gas limit for ETH to a merchant with an EIP-7702 delegation, below what the recipient's code
// takes on receipt, ignoring the one the page passed: the transaction ran out of gas twice, and the page only said that
// the payment failed
describe('paymentsEVMAdapter: a payment that ran out of gas', () => {
  const HASH = `0x${'c'.repeat(64)}`;
  const sent = { from: ACCOUNT, to: MERCHANT, value: 37_308_333_333_333_334n, input: '0x', gas: 21_862n };
  const ranOut = { status: 'reverted', gasUsed: 21_862n };
  const tokenSent = {
    from: ACCOUNT,
    to: USDC,
    value: 0n,
    input: encodeFunctionData({ abi: erc20Abi, functionName: 'transfer', args: [MERCHANT, 89_540_000n] }),
    gas: 40_000n,
  };

  /** What the adapter tells of the transaction `HASH` of a payment of `instructions`, as the network has it. */
  const told = (instructions: PaymentInstructions, tx: object, receipt: object) => {
    wagmi.getTransaction.mockResolvedValueOnce(tx);
    wagmi.getTransactionReceipt.mockResolvedValueOnce(receipt);
    return paymentsEVMAdapter(config).outOfGas!({ instructions, txKey: HASH });
  };

  it('tells a transfer that used all the gas its wallet gave it, with the gas this page asks for it', async () => {
    wagmi.estimateGas.mockResolvedValue(24_393n);
    await expect(told(eth, sent, ranOut)).resolves.toEqual({ needed: 30_492n });
    expect(wagmi.getTransaction).toHaveBeenCalledWith(config, { hash: HASH, chainId: 84532 });
    expect(wagmi.getTransactionReceipt).toHaveBeenCalledWith(config, { hash: HASH, chainId: 84532 });
    // The same estimate as before a transfer, from the wallet that sent it: a QR payment has no wallet on the page
    expect(wagmi.estimateGas).toHaveBeenCalledWith(config, {
      account: ACCOUNT,
      chainId: 84532,
      to: MERCHANT,
      value: 37_308_333_333_333_334n,
    });
  });

  it('tells a token transfer that ran out of gas', async () => {
    wagmi.estimateGas.mockResolvedValue(52_000n);
    await expect(told(usdc, tokenSent, { status: 'reverted', gasUsed: 40_000n })).resolves.toEqual({
      needed: 65_000n,
    });
  });

  it('names no gas when the transfer cannot be estimated now', async () => {
    wagmi.estimateGas.mockRejectedValue(new Error('insufficient funds for transfer'));
    await expect(told(eth, sent, ranOut)).resolves.toEqual({ needed: null });
  });

  it('says nothing of gas for a payment that failed for another reason, or that its wallet did not send', async () => {
    // Reverted with gas to spare: the recipient's code refused it; succeeded: nothing ran out
    expect(await told(eth, sent, { status: 'reverted', gasUsed: 21_500n })).toBeNull();
    expect(await told(eth, sent, { status: 'success', gasUsed: 21_862n })).toBeNull();
    // Another recipient, or no coin sent: not a transfer of this payment
    expect(await told(eth, { ...sent, to: USDC }, ranOut)).toBeNull();
    expect(await told(eth, { ...sent, value: 0n }, ranOut)).toBeNull();
    // A relay's or a bundler's transaction moves the token another way, and its gas is not the wallet's
    const pulled = encodeFunctionData({ abi: erc20Abi, functionName: 'transferFrom', args: [ACCOUNT, MERCHANT, 1n] });
    expect(await told(usdc, { ...tokenSent, input: pulled }, { status: 'reverted', gasUsed: 40_000n })).toBeNull();
    expect(
      await told(usdc, { ...tokenSent, input: '0xe3ee160e' }, { status: 'reverted', gasUsed: 40_000n }),
    ).toBeNull();
    const elsewhere = encodeFunctionData({ abi: erc20Abi, functionName: 'transfer', args: [ACCOUNT, 1n] });
    expect(await told(usdc, { ...tokenSent, input: elsewhere }, { status: 'reverted', gasUsed: 40_000n })).toBeNull();
    expect(wagmi.estimateGas).not.toHaveBeenCalled();
  });

  it('says nothing when the network does not have the transaction, or for a key that is no hash', async () => {
    wagmi.getTransaction.mockRejectedValueOnce(new Error('TransactionNotFoundError'));
    wagmi.getTransactionReceipt.mockRejectedValueOnce(new Error('TransactionReceiptNotFoundError'));
    await expect(paymentsEVMAdapter(config).outOfGas!({ instructions: eth, txKey: HASH })).resolves.toBeNull();
    await expect(paymentsEVMAdapter(config).outOfGas!({ instructions: eth, txKey: '0xnative' })).resolves.toBeNull();
    expect(wagmi.getTransaction).toHaveBeenCalledOnce();
  });

  it('URL-encodes transaction keys and addresses in explorer links', () => {
    const adapter = paymentsEVMAdapter(config);
    expect(adapter.explorerUrl!({ chainId: BASE_SEPOLIA, txKey: '../evil?a=1#frag' })).toBe(
      `${baseSepolia.blockExplorers.default.url}/tx/..%2Fevil%3Fa%3D1%23frag`,
    );
    expect(adapter.explorerAddressUrl!({ chainId: BASE_SEPOLIA, address: '../evil?a=1#frag' })).toBe(
      `${baseSepolia.blockExplorers.default.url}/address/..%2Fevil%3Fa%3D1%23frag`,
    );
  });
});
