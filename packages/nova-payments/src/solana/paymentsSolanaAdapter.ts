import {
  AccountRole,
  type Address,
  address,
  appendTransactionMessageInstructions,
  createTransactionMessage,
  getBase58Decoder,
  getBase58Encoder,
  getPublicKeyFromAddress,
  getUtf8Encoder,
  type Instruction,
  isSolanaError,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  signAndSendTransactionMessageWithSigners,
  SOLANA_ERROR__TRANSACTION_ERROR__BLOCKHASH_NOT_FOUND,
  type TransactionSendingSigner,
  verifySignature,
} from '@solana/kit';
import { getTransferSolInstruction } from '@solana-program/system';
import {
  findAssociatedTokenPda,
  getCreateAssociatedTokenIdempotentInstruction,
  getTransferCheckedInstruction,
  TOKEN_PROGRAM_ADDRESS,
} from '@solana-program/token';
import { OrbitAdapter } from '@tuwaio/orbit-core';
import {
  createSolanaClientWithCache,
  createSolanaTransactionSendingSigner,
  getCluster,
  getSolanaExplorerLink,
  type SolanaClusterMoniker,
  type SolanaRpcUrl,
} from '@tuwaio/orbit-solana';
import { type SolanaTransaction, TransactionTracker } from '@tuwaio/pulsar-core';
import { type PaymentInstructions, payoutRecordText } from '@tuwaio/quasar-sdk/checkout';

import type { PaymentsAdapter } from '../adapters/types';
import { PaymentWalletError } from '../utils/walletErrors';

/** The Token-2022 program. */
const TOKEN_2022_PROGRAM_ADDRESS = address('TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb');
/** The fee of one signature, in lamports. */
const SIGNATURE_FEE = 5000n;
/** The size of a token account, for its rent. */
const TOKEN_ACCOUNT_SIZE = 165n;

/** The Wallet Standard account of a Satellite Connect Solana connection. */
type SigningAccount = Parameters<typeof createSolanaTransactionSendingSigner>[0];

/** A jsonParsed mint account, as far as the adapter reads it. */
type ParsedMint = {
  owner: string;
  data: { parsed?: { info?: { extensions?: { extension: string; state?: { programId?: string | null } }[] } } };
} | null;

/** Options of {@link paymentsSolanaAdapter}. */
export interface PaymentsSolanaAdapterOptions {
  /**
   * RPC URLs by cluster (`devnet`, `mainnet`…), one or several a cluster (`devnet: [first, second]`): a read goes to the
   * next one when one does not answer. The public endpoint of a cluster without one.
   */
  rpcUrls?: Partial<Record<SolanaClusterMoniker, SolanaRpcUrl>>;
}

/** The Solana instructions of a quote. */
function solanaInstructions(instructions: PaymentInstructions) {
  if (instructions.family !== 'solana') throw new Error(`${instructions.chainId} is not a Solana chain`);
  return instructions;
}

/** The cluster moniker of a CAIP-2 Solana chain (`devnet`). */
function clusterOf(chainId: string): SolanaClusterMoniker {
  if (!chainId.startsWith('solana:')) throw new Error(`${chainId} is not a Solana chain`);
  return getCluster({ cluster: chainId }) as SolanaClusterMoniker;
}

/** What is read of the network before the wallet is asked: failed, it says that nothing was sent. */
async function beforeTheWallet<T>(read: () => Promise<T>): Promise<T> {
  try {
    return await read();
  } catch (error) {
    if (error instanceof PaymentWalletError) throw error;
    throw new PaymentWalletError('failed', 'The network could not be read, so the wallet was not asked', {
      cause: error,
    });
  }
}

const BLOCKHASH_NOT_FOUND = /blockhash ?not ?found/i;

/**
 * Whether the network refused the transaction because it does not know its blockhash: the wallet sent it on another
 * cluster than the payment's (Solana wallets choose their network themselves), so nothing was paid. Read from the
 * errors of `@solana/kit` and from the messages of wallets, also as a `cause`.
 */
function isUnknownBlockhash(error: unknown): boolean {
  const seen = new Set<unknown>();
  for (let current = error; typeof current === 'object' && current !== null && !seen.has(current);) {
    seen.add(current);
    if (isSolanaError(current, SOLANA_ERROR__TRANSACTION_ERROR__BLOCKHASH_NOT_FOUND)) return true;
    const { message, cause } = current as { message?: unknown; cause?: unknown };
    if (typeof message === 'string' && BLOCKHASH_NOT_FOUND.test(message)) return true;
    current = cause;
  }
  return false;
}

/** An instruction with the Solana Pay reference as a read-only key, as wallets add it; a refund has none. */
const withReference = <T extends Instruction>(instruction: T, reference: string): T =>
  reference
    ? {
        ...instruction,
        accounts: [...(instruction.accounts ?? []), { address: address(reference), role: AccountRole.READONLY }],
      }
    : instruction;

/**
 * The adapter that pays Solana methods of a Nova Payments checkout from the Wallet Standard wallet connected through
 * Satellite Connect. It reads balances and estimates fees on the network, and sends SOL with a system transfer or a
 * token with `transferChecked` to the merchant's associated token account (created when missing), in the token's own
 * program (Token or Token-2022), with the Solana Pay reference key of the quote (a refund has none). A Token-2022
 * mint with a transfer hook is refused: a Solana Pay wallet pays it with the QR code. A transfer the network refuses
 * for an unknown blockhash, because the wallet sent it on another cluster (Solana wallets choose their network
 * themselves), throws `PaymentWalletError` with the kind `wrongNetwork`: nothing was paid. Pass it in `adapters` of
 * `NovaPaymentsProvider`.
 *
 * Side effects: RPC reads (the URLs of `rpcUrls`, the next one when one does not answer, else the public endpoints of the
 * clusters); wallet prompts.
 *
 * @param options - See {@link PaymentsSolanaAdapterOptions}.
 * @returns The Solana adapter.
 *
 * @example
 * ```tsx
 * import { NovaPaymentsProvider } from '@tuwaio/nova-payments';
 * import { paymentsSolanaAdapter } from '@tuwaio/nova-payments/solana';
 *
 * const adapters = [paymentsSolanaAdapter({ rpcUrls: { devnet: 'https://api.devnet.solana.com' } })];
 *
 * export function Payments({ children }: { children: React.ReactNode }) {
 *   return <NovaPaymentsProvider adapters={adapters}>{children}</NovaPaymentsProvider>;
 * }
 * ```
 */
export function paymentsSolanaAdapter({ rpcUrls }: PaymentsSolanaAdapterOptions = {}): PaymentsAdapter {
  const rpcOf = (chainId: string) => createSolanaClientWithCache({ rpcUrlOrMoniker: clusterOf(chainId), rpcUrls }).rpc;

  /** The token program that owns a mint; a transfer hook needs accounts only a Solana Pay wallet resolves. */
  const tokenProgramOf = async (chainId: string, mint: Address): Promise<Address> => {
    const { value } = (await rpcOf(chainId).getAccountInfo(mint, { encoding: 'jsonParsed' }).send()) as {
      value: ParsedMint;
    };
    if (!value) throw new Error(`${mint} is not a token mint`);
    if (value.owner === TOKEN_PROGRAM_ADDRESS) return TOKEN_PROGRAM_ADDRESS;
    if (value.owner !== TOKEN_2022_PROGRAM_ADDRESS) throw new Error(`${mint} is not a token mint`);
    const hook = value.data.parsed?.info?.extensions?.find((item) => item.extension === 'transferHook');
    if (hook?.state?.programId) {
      throw new PaymentWalletError('unsupported', 'A token with a transfer hook is paid with the QR code');
    }
    return TOKEN_2022_PROGRAM_ADDRESS;
  };

  /** The merchant's associated token account of the quoted mint, and its program. */
  const merchantTokenAccount = async (instructions: Extract<PaymentInstructions, { family: 'solana' }>) => {
    const mint = address(instructions.token);
    const tokenProgram = await tokenProgramOf(instructions.chainId, mint);
    const [account] = await findAssociatedTokenPda({ owner: address(instructions.to), mint, tokenProgram });
    return { mint, tokenProgram, account };
  };

  /** The instructions of the transfer the quote describes. */
  const transferInstructions = async (
    instructions: Extract<PaymentInstructions, { family: 'solana' }>,
    signer: TransactionSendingSigner,
  ): Promise<Instruction[]> => {
    const amount = BigInt(instructions.amount);
    if (instructions.token === 'native') {
      const transfer = getTransferSolInstruction({ source: signer, destination: address(instructions.to), amount });
      return [withReference(transfer, instructions.reference)];
    }
    const { mint, tokenProgram, account: destination } = await merchantTokenAccount(instructions);
    const [source] = await findAssociatedTokenPda({ owner: signer.address, mint, tokenProgram });
    const create = getCreateAssociatedTokenIdempotentInstruction({
      payer: signer,
      ata: destination,
      owner: address(instructions.to),
      mint,
      tokenProgram,
    });
    const transfer = getTransferCheckedInstruction(
      { source, mint, destination, authority: signer, amount, decimals: instructions.decimals },
      { programAddress: tokenProgram },
    );
    return [create, withReference(transfer, instructions.reference)];
  };

  return {
    family: 'solana',

    getBalance: async ({ chainId, account, token }) => {
      const rpc = rpcOf(chainId);
      if (token === 'native') return (await rpc.getBalance(address(account)).send()).value;
      const mint = address(token);
      const { value } = await rpc
        .getTokenAccountsByOwner(address(account), { mint }, { encoding: 'jsonParsed' })
        .send();
      // The transfer spends the associated token account only: tokens elsewhere cannot pay, and a balance that counts them
      // would keep Pay live for a transfer the wallet refuses
      const tokenProgram = await tokenProgramOf(chainId, mint);
      const [spends] = await findAssociatedTokenPda({ owner: address(account), mint, tokenProgram });
      const source = value.find((item) => item.pubkey === spends);
      return BigInt(source?.account.data.parsed.info.tokenAmount.amount ?? 0);
    },

    estimateFee: async ({ instructions }) => {
      const solana = solanaInstructions(instructions);
      if (solana.token === 'native') return { amount: SIGNATURE_FEE, decimals: 9, symbol: 'SOL' };
      const { account } = await merchantTokenAccount(solana);
      const rpc = rpcOf(solana.chainId);
      const { value } = await rpc.getAccountInfo(account, { encoding: 'base64' }).send();
      // Creating the merchant's token account costs its rent, paid by the buyer
      const rent = value ? 0n : await rpc.getMinimumBalanceForRentExemption(TOKEN_ACCOUNT_SIZE).send();
      return { amount: SIGNATURE_FEE + rent, decimals: 9, symbol: 'SOL' };
    },

    sendTransfer: async ({ instructions, account, connection }) => {
      const solana = solanaInstructions(instructions);
      const signingAccount = (connection as { connectedAccount?: SigningAccount } | undefined)?.connectedAccount;
      if (!signingAccount || signingAccount.address !== account) {
        throw new PaymentWalletError('unsupported', 'No connected Solana account to sign with');
      }
      let signer: TransactionSendingSigner;
      try {
        signer = createSolanaTransactionSendingSigner(signingAccount, clusterOf(solana.chainId));
      } catch (error) {
        throw new PaymentWalletError('unsupported', 'The wallet cannot send this transaction', { cause: error });
      }
      const { transfer, blockhash } = await beforeTheWallet(async () => {
        const transfer = await transferInstructions(solana, signer);
        // `confirmed` lives about a minute longer than the default, for a buyer who takes time in the wallet
        const { value } = await rpcOf(solana.chainId).getLatestBlockhash({ commitment: 'confirmed' }).send();
        return { transfer, blockhash: value };
      });
      const message = pipe(
        createTransactionMessage({ version: 0 }),
        (draft) => setTransactionMessageFeePayerSigner(signer, draft),
        (draft) => setTransactionMessageLifetimeUsingBlockhash(blockhash, draft),
        (draft) => appendTransactionMessageInstructions(transfer, draft),
      );
      try {
        return getBase58Decoder().decode(await signAndSendTransactionMessageWithSigners(message));
      } catch (error) {
        if (!isUnknownBlockhash(error)) throw error;
        // Unknown has two causes. Still valid on this network means that the wallet sent it to another one; otherwise it
        // expired in a slow prompt, and the buyer must not go looking for a setting that is right
        const stillValid = await rpcOf(solana.chainId)
          .isBlockhashValid(blockhash.blockhash, { commitment: 'confirmed' })
          .send()
          .then(({ value }) => value)
          .catch(() => true);
        if (!stillValid)
          throw new PaymentWalletError('failed', 'The transaction expired in the wallet', { cause: error });
        throw new PaymentWalletError('wrongNetwork', `The wallet is not on ${solana.chainId}`, { cause: error });
      }
    },

    verifyPayoutRecord: async ({ record, signature }) => {
      // The Ed25519 signature of the record's text by its address, in base58, checked in the page
      let bytes: Uint8Array;
      try {
        bytes = new Uint8Array(getBase58Encoder().encode(signature));
      } catch {
        return false;
      }
      if (bytes.length !== 64) return false;
      const key = await getPublicKeyFromAddress(address(record.address));
      return verifySignature(
        key,
        bytes as Parameters<typeof verifySignature>[1],
        getUtf8Encoder().encode(payoutRecordText(record)),
      );
    },

    // Encode path segments so untrusted signatures or addresses cannot alter the explorer path, query, or fragment
    explorerUrl: ({ chainId, txKey }) => getSolanaExplorerLink(`/tx/${encodeURIComponent(txKey)}`, clusterOf(chainId)),

    explorerAddressUrl: ({ chainId, address }) =>
      getSolanaExplorerLink(`/address/${encodeURIComponent(address)}`, clusterOf(chainId)),

    pulsarTransaction: ({ txKey, instructions, account, connectorType, title, description, payload }) => {
      const solana = solanaInstructions(instructions);
      const configuredRpc = rpcUrls?.[clusterOf(solana.chainId)];
      // Normalize string or fallback URL list: drop blank entries, omit empty arrays, and copy multi-URL lists for Pulsar
      let rpcUrl: SolanaRpcUrl | undefined;
      if (Array.isArray(configuredRpc)) {
        const urls = configuredRpc.filter((url) => typeof url === 'string' && url.trim().length > 0);
        rpcUrl = urls.length > 1 ? urls : urls[0];
      } else if (typeof configuredRpc === 'string' && configuredRpc.trim().length > 0) {
        rpcUrl = configuredRpc;
      }
      const transaction: SolanaTransaction = {
        adapter: OrbitAdapter.SOLANA,
        tracker: TransactionTracker.Solana,
        txKey,
        chainId: solana.chainId,
        ...(rpcUrl ? { rpcUrl } : {}),
        from: account,
        type: 'payment',
        connectorType,
        title,
        description,
        payload,
        pending: true,
        localTimestamp: Math.floor(Date.now() / 1000),
        isTrackedModalOpen: false,
      };
      return transaction;
    },
  };
}
