import {
  AccountRole,
  address,
  generateKeyPair,
  getAddressFromPublicKey,
  getBase58Decoder,
  getBase58Encoder,
  getUtf8Encoder,
  signBytes,
  SOLANA_ERROR__JSON_RPC__SERVER_ERROR_SEND_TRANSACTION_PREFLIGHT_FAILURE,
  SOLANA_ERROR__TRANSACTION_ERROR__BLOCKHASH_NOT_FOUND,
  SolanaError,
} from '@solana/kit';
import { ASSOCIATED_TOKEN_PROGRAM_ADDRESS, findAssociatedTokenPda, TOKEN_PROGRAM_ADDRESS } from '@solana-program/token';
import { OrbitAdapter } from '@tuwaio/orbit-core';
import { TransactionTracker } from '@tuwaio/pulsar-core';
import { type PaymentInstructions, type PayoutRecord, payoutRecordText } from '@tuwaio/quasar-sdk/checkout';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const solana = vi.hoisted(() => ({
  rpc: {} as Record<string, ReturnType<typeof vi.fn>>,
  createClient: vi.fn(),
  createSigner: vi.fn(),
  signAndSend: vi.fn(),
}));

vi.mock('@tuwaio/orbit-solana', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  createSolanaClientWithCache: solana.createClient,
  createSolanaTransactionSendingSigner: solana.createSigner,
}));
vi.mock('@solana/kit', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  signAndSendTransactionMessageWithSigners: solana.signAndSend,
}));

const { paymentsSolanaAdapter } = await import('./paymentsSolanaAdapter');

const DEVNET = 'solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1';
const PAYER = '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM';
const MERCHANT = '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU';
const USDC = '4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU';
const PYUSD = '2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo';
const REFERENCE = '9yYb9dhzyFZGnJgUqt9uZaCvYEJcVwd8xTbgaiVtVb8Y';
const TOKEN_2022 = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
const SIGNATURE = '5'.repeat(88);

const sol: PaymentInstructions = {
  family: 'solana',
  chainId: DEVNET,
  to: MERCHANT,
  token: 'native',
  amount: '584994667',
  decimals: 9,
  symbol: 'SOL',
  reference: REFERENCE,
  solanaPayUrl: 'solana:x',
};
const usdc: PaymentInstructions = { ...sol, token: USDC, amount: '89540000', decimals: 6, symbol: 'USDC' };

/** An RPC call answered with `value` (as `@solana/kit` RPC methods resolve with `.send()`). */
const answers = (value: unknown) => vi.fn(() => ({ send: async () => value }));
/** A jsonParsed mint account owned by a token program, with extensions. */
const mint = (owner: string, extensions: unknown[] = []) => ({
  value: { owner, data: { parsed: { type: 'mint', info: { decimals: 6, extensions } } } },
});

const signer = { address: address(PAYER), signAndSendTransactions: vi.fn() };
const connection = { connectedAccount: { address: PAYER } };

beforeEach(async () => {
  const [associated] = await findAssociatedTokenPda({
    owner: address(PAYER),
    mint: address(USDC),
    tokenProgram: TOKEN_PROGRAM_ADDRESS,
  });
  solana.rpc = {
    getBalance: answers({ value: 2_000_000_000n }),
    getTokenAccountsByOwner: answers({
      value: [
        { pubkey: REFERENCE, account: { data: { parsed: { info: { tokenAmount: { amount: '12100000' } } } } } },
        { pubkey: associated, account: { data: { parsed: { info: { tokenAmount: { amount: '40000000' } } } } } },
      ],
    }),
    isBlockhashValid: answers({ value: true }),
    getAccountInfo: answers(mint(TOKEN_PROGRAM_ADDRESS)),
    getMinimumBalanceForRentExemption: answers(2_039_280n),
    getLatestBlockhash: answers({
      value: { blockhash: 'EkSnNWid2cvwEVnVx9aBqawnmiCNiDgp3gUdkDPTKN1N', lastValidBlockHeight: 100n },
    }),
  };
  solana.createClient.mockImplementation(() => ({ rpc: solana.rpc }));
  solana.createSigner.mockReset().mockReturnValue(signer);
  solana.signAndSend.mockReset().mockResolvedValue(new Uint8Array(getBase58Encoder().encode(SIGNATURE)));
});

/** The instructions of the message the wallet was asked to sign and send. */
const sentInstructions = () =>
  (
    solana.signAndSend.mock.calls[0][0] as {
      instructions: { programAddress: string; accounts: { address: string; role: number }[] }[];
    }
  ).instructions;

describe('paymentsSolanaAdapter', () => {
  // The transfer spends the associated account only: tokens elsewhere would keep Pay live for a transfer the wallet refuses
  it("reads SOL and a token's balance on the account the transfer spends", async () => {
    const adapter = paymentsSolanaAdapter({ rpcUrls: { devnet: 'https://devnet.example' } });
    await expect(adapter.getBalance({ chainId: DEVNET, account: PAYER, token: 'native' })).resolves.toBe(
      2_000_000_000n,
    );
    await expect(adapter.getBalance({ chainId: DEVNET, account: PAYER, token: USDC })).resolves.toBe(40_000_000n);
    expect(solana.rpc.getTokenAccountsByOwner).toHaveBeenCalledWith(PAYER, { mint: USDC }, { encoding: 'jsonParsed' });
    expect(solana.createClient).toHaveBeenCalledWith({
      rpcUrlOrMoniker: 'devnet',
      rpcUrls: { devnet: 'https://devnet.example' },
    });
  });

  it('counts nothing when the wallet has no associated account of the mint', async () => {
    solana.rpc.getTokenAccountsByOwner = answers({
      value: [{ pubkey: REFERENCE, account: { data: { parsed: { info: { tokenAmount: { amount: '12100000' } } } } } }],
    });
    await expect(paymentsSolanaAdapter().getBalance({ chainId: DEVNET, account: PAYER, token: USDC })).resolves.toBe(
      0n,
    );
  });

  // A slow prompt, not a wrong setting: the buyer must not go looking for a network that is right
  it('tells a blockhash that expired in the wallet from a wallet on another network', async () => {
    solana.rpc.isBlockhashValid = answers({ value: false });
    solana.signAndSend.mockRejectedValueOnce(new Error('Transaction simulation failed: Blockhash not found'));
    await expect(
      paymentsSolanaAdapter().sendTransfer({ instructions: sol, account: PAYER, connection }),
    ).rejects.toMatchObject({ kind: 'failed' });
  });

  it('asks for a blockhash that lives longer than the default: a buyer may take time in the wallet', async () => {
    await paymentsSolanaAdapter().sendTransfer({ instructions: sol, account: PAYER, connection });
    expect(solana.rpc.getLatestBlockhash).toHaveBeenCalledWith({ commitment: 'confirmed' });
  });

  it('estimates the fee: one signature, plus the rent of the merchant token account when it does not exist yet', async () => {
    const adapter = paymentsSolanaAdapter();
    await expect(adapter.estimateFee!({ instructions: sol, account: PAYER })).resolves.toEqual({
      amount: 5000n,
      decimals: 9,
      symbol: 'SOL',
    });
    solana.rpc.getAccountInfo = vi
      .fn()
      .mockReturnValueOnce({ send: async () => mint(TOKEN_PROGRAM_ADDRESS) })
      .mockReturnValueOnce({ send: async () => ({ value: null }) });
    await expect(adapter.estimateFee!({ instructions: usdc, account: PAYER })).resolves.toMatchObject({
      amount: 2_044_280n,
    });
  });

  it('sends SOL with the Solana Pay reference as a read-only key of the transfer, signed by the connected account', async () => {
    const adapter = paymentsSolanaAdapter();
    await expect(adapter.sendTransfer({ instructions: sol, account: PAYER, connection })).resolves.toBe(SIGNATURE);
    expect(solana.createSigner).toHaveBeenCalledWith(connection.connectedAccount, 'devnet');
    const [transfer] = sentInstructions();
    expect(transfer.programAddress).toBe('11111111111111111111111111111111');
    expect(transfer.accounts.map(({ address: key, role }) => [key, role])).toEqual([
      [PAYER, AccountRole.WRITABLE_SIGNER],
      [MERCHANT, AccountRole.WRITABLE],
      [REFERENCE, AccountRole.READONLY],
    ]);
    expect(sentInstructions()).toHaveLength(1);
  });

  // A refund (RefundButton) goes to the payer without a Solana Pay reference: Quasar takes its signature
  it('sends a transfer without a reference key when it has none', async () => {
    const adapter = paymentsSolanaAdapter();
    await adapter.sendTransfer({
      instructions: { ...sol, reference: '', solanaPayUrl: '' },
      account: PAYER,
      connection,
    });
    const [transfer] = sentInstructions();
    expect(transfer.accounts.map(({ address: key }) => key)).toEqual([PAYER, MERCHANT]);
  });

  // Nobody can say so of an error of the wallet itself: it may have sent the transfer all the same
  it('says that nothing was sent when the network does not answer before the wallet is asked', async () => {
    const adapter = paymentsSolanaAdapter();
    const silent = () => vi.fn(() => ({ send: () => Promise.reject(new Error('Failed to fetch')) }));
    solana.rpc.getLatestBlockhash = silent();
    const nothingSent = { name: 'PaymentWalletError', kind: 'failed' };
    await expect(adapter.sendTransfer({ instructions: sol, account: PAYER, connection })).rejects.toMatchObject(
      nothingSent,
    );
    solana.rpc.getAccountInfo = silent();
    const unread = { ...usdc, token: PYUSD };
    await expect(adapter.sendTransfer({ instructions: unread, account: PAYER, connection })).rejects.toMatchObject(
      nothingSent,
    );
    expect(solana.signAndSend).not.toHaveBeenCalled();
  });

  it('tells when the wallet sent on another Solana network: the blockhash of the payment is unknown there', async () => {
    const adapter = paymentsSolanaAdapter();
    // How wallets report it: the RPC error of their network, directly or as the cause
    for (const error of [
      new Error('Transaction simulation failed: Blockhash not found'),
      Object.assign(new Error('Unexpected error'), { cause: { code: -32002, message: 'BlockhashNotFound' } }),
      { code: -32603, message: 'failed to send transaction: Transaction simulation failed: Blockhash not found' },
      // The errors of @solana/kit, whose messages production builds strip
      new SolanaError(SOLANA_ERROR__JSON_RPC__SERVER_ERROR_SEND_TRANSACTION_PREFLIGHT_FAILURE, {
        accounts: null,
        cause: new SolanaError(SOLANA_ERROR__TRANSACTION_ERROR__BLOCKHASH_NOT_FOUND),
        logs: null,
        returnData: null,
        unitsConsumed: undefined,
      } as never),
    ]) {
      solana.signAndSend.mockRejectedValueOnce(error);
      await expect(adapter.sendTransfer({ instructions: sol, account: PAYER, connection })).rejects.toMatchObject({
        name: 'PaymentWalletError',
        kind: 'wrongNetwork',
      });
    }
    // Anything else is the wallet's own error
    const declined = Object.assign(new Error('User rejected the request.'), { code: 4001 });
    solana.signAndSend.mockRejectedValueOnce(declined);
    await expect(adapter.sendTransfer({ instructions: sol, account: PAYER, connection })).rejects.toBe(declined);
  });

  it("sends a token to the merchant's associated account, creating it when needed, with the reference", async () => {
    const adapter = paymentsSolanaAdapter();
    await adapter.sendTransfer({ instructions: usdc, account: PAYER, connection });
    const [create, transfer] = sentInstructions();
    const [source] = await findAssociatedTokenPda({
      owner: address(PAYER),
      mint: address(USDC),
      tokenProgram: TOKEN_PROGRAM_ADDRESS,
    });
    const [destination] = await findAssociatedTokenPda({
      owner: address(MERCHANT),
      mint: address(USDC),
      tokenProgram: TOKEN_PROGRAM_ADDRESS,
    });
    expect(create.programAddress).toBe(ASSOCIATED_TOKEN_PROGRAM_ADDRESS);
    expect(create.accounts[1].address).toBe(destination);
    expect(transfer.programAddress).toBe(TOKEN_PROGRAM_ADDRESS);
    expect(transfer.accounts.map(({ address: key }) => key)).toEqual([source, USDC, destination, PAYER, REFERENCE]);
    expect(transfer.accounts[4].role).toBe(AccountRole.READONLY);
  });

  it('pays a Token-2022 mint through its own program', async () => {
    solana.rpc.getAccountInfo = answers(mint(TOKEN_2022, [{ extension: 'transferFeeConfig', state: {} }]));
    const adapter = paymentsSolanaAdapter();
    await adapter.sendTransfer({ instructions: { ...usdc, token: PYUSD }, account: PAYER, connection });
    const [create, transfer] = sentInstructions();
    const [destination] = await findAssociatedTokenPda({
      owner: address(MERCHANT),
      mint: address(PYUSD),
      tokenProgram: address(TOKEN_2022),
    });
    expect(transfer.programAddress).toBe(TOKEN_2022);
    expect(create.accounts[1].address).toBe(destination);
  });

  it('leaves a mint with a transfer hook to a Solana Pay wallet, and needs the connected account to sign', async () => {
    solana.rpc.getAccountInfo = answers(
      mint(TOKEN_2022, [
        { extension: 'transferHook', state: { programId: 'SysvarRent111111111111111111111111111111111' } },
      ]),
    );
    const adapter = paymentsSolanaAdapter();
    await expect(
      adapter.sendTransfer({ instructions: { ...usdc, token: PYUSD }, account: PAYER, connection }),
    ).rejects.toMatchObject({
      kind: 'unsupported',
    });
    await expect(
      adapter.sendTransfer({ instructions: sol, account: PAYER, connection: undefined }),
    ).rejects.toMatchObject({
      kind: 'unsupported',
    });
    await expect(adapter.sendTransfer({ instructions: sol, account: MERCHANT, connection })).rejects.toMatchObject({
      kind: 'unsupported',
    });
    expect(solana.signAndSend).not.toHaveBeenCalled();
  });

  it('describes a sent payment as a pending Pulsar transaction followed by its signature', () => {
    vi.spyOn(Date, 'now').mockReturnValue(1_791_000_000_500);
    const tx = paymentsSolanaAdapter({ rpcUrls: { devnet: 'https://devnet.example' } }).pulsarTransaction!({
      txKey: SIGNATURE,
      instructions: usdc,
      account: PAYER,
      connectorType: 'solana:phantom',
      title: 'Payment to Acme Labs',
      description: '89.54 USDC · INV-2026-42',
      payload: { quasarInvoice: 'inv_1' },
    });
    expect(tx).toEqual({
      adapter: OrbitAdapter.SOLANA,
      tracker: TransactionTracker.Solana,
      txKey: SIGNATURE,
      chainId: DEVNET,
      rpcUrl: 'https://devnet.example',
      from: PAYER,
      type: 'payment',
      connectorType: 'solana:phantom',
      title: 'Payment to Acme Labs',
      description: '89.54 USDC · INV-2026-42',
      payload: { quasarInvoice: 'inv_1' },
      pending: true,
      localTimestamp: 1_791_000_000,
      isTrackedModalOpen: false,
    });
    vi.restoreAllMocks();
  });

  it('links a transaction to the Solana explorer of its cluster', () => {
    expect(paymentsSolanaAdapter().explorerUrl!({ chainId: DEVNET, txKey: SIGNATURE })).toBe(
      `https://explorer.solana.com/tx/${SIGNATURE}?cluster=devnet`,
    );
    expect(paymentsSolanaAdapter().explorerUrl!({ chainId: DEVNET, txKey: '../evil?x=1#y' })).toBe(
      'https://explorer.solana.com/tx/..%2Fevil%3Fx%3D1%23y?cluster=devnet',
    );
    expect(paymentsSolanaAdapter().explorerAddressUrl!({ chainId: DEVNET, address: '../evil?x=1#y' })).toBe(
      'https://explorer.solana.com/address/..%2Fevil%3Fx%3D1%23y?cluster=devnet',
    );
  });

  it('normalizes array rpcUrls in pulsarTransaction by filtering blanks, unwrapping single entries, and omitting empty lists', () => {
    const baseParams = {
      txKey: SIGNATURE,
      instructions: usdc,
      account: PAYER,
      connectorType: 'solana:phantom',
      title: 'Payment',
      description: 'desc',
      payload: { quasarInvoice: 'inv_1' },
    };

    const single = paymentsSolanaAdapter({
      rpcUrls: { devnet: ['', 'https://only.devnet.example', '  '] },
    }).pulsarTransaction!(baseParams);
    expect(single).toMatchObject({ rpcUrl: 'https://only.devnet.example' });

    const multi = paymentsSolanaAdapter({
      rpcUrls: { devnet: ['https://primary.devnet.example', '', 'https://fallback.devnet.example'] },
    }).pulsarTransaction!(baseParams);
    expect(multi).toMatchObject({ rpcUrl: ['https://primary.devnet.example', 'https://fallback.devnet.example'] });

    const empty = paymentsSolanaAdapter({ rpcUrls: { devnet: ['', '  '] } }).pulsarTransaction!(baseParams);
    expect('rpcUrl' in empty).toBe(false);
  });

  it('refuses a chain that is not Solana', async () => {
    await expect(
      paymentsSolanaAdapter().getBalance({ chainId: 'eip155:1', account: PAYER, token: 'native' }),
    ).rejects.toThrow('not a Solana chain');
  });
});

describe('paymentsSolanaAdapter: the payout record of a quote', () => {
  const MAINNET = 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp';

  it('takes the Ed25519 signature of the record by its own address, in the page, and nothing else', async () => {
    const keys = await generateKeyPair();
    const record: PayoutRecord = {
      version: 1,
      type: 'address',
      app: 'app_7Kq2',
      chains: [MAINNET],
      address: await getAddressFromPublicKey(keys.publicKey),
      issuedAt: '2026-11-15T01:30:00.000Z',
    };
    const signature = getBase58Decoder().decode(
      await signBytes(keys.privateKey, getUtf8Encoder().encode(payoutRecordText(record))),
    );
    const verify = paymentsSolanaAdapter().verifyPayoutRecord!;
    await expect(verify({ record, signature, chainId: MAINNET })).resolves.toBe(true);
    // The same signature of another record, or for another address
    await expect(verify({ record: { ...record, app: 'app_other' }, signature, chainId: MAINNET })).resolves.toBe(false);
    const other = await getAddressFromPublicKey((await generateKeyPair()).publicKey);
    await expect(verify({ record: { ...record, address: other }, signature, chainId: MAINNET })).resolves.toBe(false);
    // Not base58, or not 64 bytes
    await expect(verify({ record, signature: '0OIl', chainId: MAINNET })).resolves.toBe(false);
    await expect(verify({ record, signature: signature.slice(0, 20), chainId: MAINNET })).resolves.toBe(false);
  });
});
