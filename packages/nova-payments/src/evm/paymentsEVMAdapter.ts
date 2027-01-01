import { delay, errorChain, OrbitAdapter, toEvmChainId } from '@tuwaio/orbit-core';
import { type EvmTransaction, TransactionTracker } from '@tuwaio/pulsar-core';
import { isValidTransferAuthorization, type PaymentInstructions, payoutRecordText } from '@tuwaio/quasar-sdk/checkout';
import {
  type Config,
  estimateFeesPerGas,
  estimateGas,
  getBalance,
  getCapabilities,
  getConnection,
  getConnectorClient,
  getPublicClient,
  getTransaction,
  getTransactionReceipt,
  readContract,
  sendCalls,
  sendTransaction,
  signMessage,
  switchChain,
  verifyMessage,
  waitForCallsStatus,
  writeContract,
} from '@wagmi/core';
import {
  type Address,
  decodeFunctionData,
  encodeFunctionData,
  erc20Abi,
  type Hex,
  hexToBigInt,
  http,
  isAddressEqual,
  isHash,
  isHex,
  recoverMessageAddress,
} from 'viem';
import {
  createBundlerClient,
  createPaymasterClient,
  formatUserOperationRequest,
  getUserOperationHash,
  toSimple7702SmartAccount,
} from 'viem/account-abstraction';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';

import type { PaymentsAdapter } from '../adapters/types';
import { holdsInvoiceAddress } from '../utils/invoiceAddress';
import { PaymentWalletError, walletErrorKind } from '../utils/walletErrors';

/** How long a sponsored payment may take to be included, in milliseconds. */
const CALLS_TIMEOUT_MS = 180_000;
/** How long a sponsored payment past {@link CALLS_TIMEOUT_MS} is still followed, in milliseconds. */
const CALLS_LATE_TIMEOUT_MS = 30 * 60_000;
/** How long to wait before reading a batch again after a read failed. */
const CALLS_LATE_READ_MS = 15_000;

/**
 * How much gas a transfer gets above the app RPC's estimate, in percent. Gas the transaction does not use is not paid,
 * and a recipient with an EIP-7702 delegation runs code on receipt, which a wallet's own estimate may leave out.
 */
const GAS_HEADROOM_PERCENT = 25n;

/** The EVM chain ID of a CAIP-2 chain. */
function evmChainId(chainId: string): number {
  const id = toEvmChainId(chainId);
  if (id === undefined) throw new Error(`${chainId} is not an EVM chain`);
  return id;
}

/** The EVM instructions of a quote. */
function evmInstructions(instructions: PaymentInstructions) {
  if (instructions.family !== 'eip155') throw new Error(`${instructions.chainId} is not an EVM chain`);
  return instructions;
}

/** The transaction that moves the quoted amount: a native transfer, or an ERC-20 `transfer` call. */
function transferRequest(instructions: Extract<PaymentInstructions, { family: 'eip155' }>) {
  if (instructions.token === 'native') return { to: instructions.to as Address, value: BigInt(instructions.amount) };
  return {
    to: instructions.token as Address,
    data: encodeFunctionData({
      abi: erc20Abi,
      functionName: 'transfer',
      args: [instructions.to as Address, BigInt(instructions.amount)],
    }),
  };
}

/**
 * The gas limit of a transfer: the app RPC's estimate plus {@link GAS_HEADROOM_PERCENT}, rounded up; none when the
 * estimate fails, and the wallet estimates itself.
 */
async function gasLimit(
  config: Config,
  account: Address,
  instructions: Extract<PaymentInstructions, { family: 'eip155' }>,
): Promise<{ gas?: bigint }> {
  try {
    const estimate = await estimateGas(config, {
      account,
      chainId: instructions.chainId,
      ...transferRequest(instructions),
    });
    return { gas: (estimate * (100n + GAS_HEADROOM_PERCENT) + 99n) / 100n };
  } catch {
    return {};
  }
}

/**
 * Whether a transaction is a transfer of the payment as a buyer's wallet sends it: the coin to the recipient, or the
 * token's `transfer` to it. The amount is not compared, as the price may have changed since. A relay moves the token
 * with another call (`transferWithAuthorization`, `transferFrom`) and a bundler's transaction goes to the EntryPoint:
 * neither is one, and its gas is not the wallet's.
 */
function isTransferOf(
  tx: { to: Address | null; value: bigint; input: Hex },
  instructions: Extract<PaymentInstructions, { family: 'eip155' }>,
): boolean {
  if (!tx.to) return false;
  const recipient = instructions.to as Address;
  if (instructions.token === 'native') return tx.value > 0n && isAddressEqual(tx.to, recipient);
  if (!isAddressEqual(tx.to, instructions.token as Address)) return false;
  try {
    const call = decodeFunctionData({ abi: erc20Abi, data: tx.input });
    return call.functionName === 'transfer' && isAddressEqual(call.args[0], recipient);
  } catch {
    // Not a call of an ERC-20 function
    return false;
  }
}

/**
 * Whether the wallet behind a WalletConnect session is a Safe. Safe{Wallet} connects with the connector `walletConnect`
 * too, and then only the peer's name tells it apart. `SafePal` is another wallet that sends its own transactions, so the
 * name must be the whole word. A session that cannot be read says nothing about the wallet, which may pay.
 */
async function isSafeThroughWalletConnect(connector: ReturnType<typeof getConnection>['connector']): Promise<boolean> {
  if (connector?.type !== 'walletConnect') return false;
  try {
    const provider = (await connector.getProvider()) as { session?: { peer?: { metadata?: { name?: string } } } };
    return /^safe\b/i.test(provider.session?.peer?.metadata?.name ?? '');
  } catch {
    return false;
  }
}

/** How long the page waits for the bundler's price. */
const GAS_PRICE_TIMEOUT_MS = 10_000;

/**
 * How long the page waits for a wallet to answer a network switch: the buyer may still be approving it in the wallet,
 * and a wallet that never answers would hold the payment step for good.
 */
const SWITCH_TIMEOUT_MS = 60_000;

/**
 * How long the page waits for an answer to the operation it sends, in milliseconds: longer than the route itself waits
 * for the merchant's bundler (15 seconds).
 */
const SEND_TIMEOUT_MS = 20_000;

/** JSON-RPC `internal error`: the route did not hear from the bundler, or the bundler itself failed on the way. */
const INTERNAL_ERROR = -32603;

/**
 * Whether what ended the sending of an operation says that nothing took it: a JSON-RPC refusal, of Quasar or of the
 * bundler, or an HTTP 4xx, before either had it. A lost connection, a timeout, a 5xx and an internal error say nothing.
 */
const wasRefused = (error: unknown): boolean =>
  [...errorChain(error)].some((item) => {
    const { code, status } = item as { code?: unknown; status?: unknown };
    if (typeof code === 'number') return code <= -32000 && code !== INTERNAL_ERROR;
    return typeof status === 'number' && status >= 400 && status < 500;
  });

/** One JSON-RPC request without params to the checkout's paymaster route, which also answers the bundler's price. */
async function routeRequest(url: string, method: string): Promise<unknown> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: [] }),
    signal: AbortSignal.timeout(GAS_PRICE_TIMEOUT_MS),
  });
  const body = (await response.json()) as { result?: unknown; error?: { message?: string } };
  if (body.error || body.result === undefined) throw new Error(body.error?.message ?? `${method} failed`);
  return body.result;
}

/**
 * The adapter that pays EVM methods of a Nova Payments checkout from the wallet connected through wagmi (the config
 * Satellite Connect and Nova Connect use). It reads balances and estimates fees on the network, asks the wallet to
 * switch networks, sends the transfer (native coin or ERC-20 `transfer`; the native coin with the gas limit the app's
 * RPC estimates plus 25%, as a recipient with an EIP-7702 delegation runs code on receipt; the wallet estimates the
 * gas of a token transfer, and of any transfer when that read fails),
 * signs the EIP-3009 authorization of a gasless quote with `eth_signTypedData_v4` exactly as Quasar issued it, signs
 * Quasar's message that confirms the paying wallet with `personal_sign`, and sends sponsored calls with
 * `wallet_sendCalls` and the checkout's ERC-7677 paymaster. A gasless quote Quasar does not send itself is sent from a
 * one-time account: a key made in memory for the payment, delegated (EIP-7702) to `Simple7702Account` of EntryPoint 0.8,
 * whose user operation makes the one call Quasar authorized, through the checkout's paymaster route (the merchant's
 * paymaster and bundler); the key is never stored or sent. Before each of the four wallet requests, a wallet that reports
 * another network than the request's is asked to switch (wagmi would refuse the request before the wallet saw it), and
 * its network is read from it again once it answers: a switch that fails, that the wallet answers and does not make, or
 * that it does not answer within a minute is a `PaymentWalletError` of the kind `switchFailed`, a refused one stays
 * `declined`, both with `step: 'switch'`, and the request is never made. `switchChain` switches the same way. A Safe
 * wallet is refused: it returns a Safe transaction hash, not the transaction Quasar follows. After a payment that
 * reverted, it tells whether its transfer ran out of the gas its wallet gave it, and the limit to set instead
 * (`outOfGas`). Pass it in `adapters` of `NovaPaymentsProvider`.
 *
 * Side effects: RPC reads through the wagmi transports (`eth_estimateGas` before each transfer; the one-time account's
 * nonce and code; the transaction, its receipt and an `eth_estimateGas` of a payment that reverted); wallet prompts,
 * including a network switch; requests to the checkout's paymaster route.
 *
 * @param config - The wagmi config of the app.
 * @returns The EVM adapter.
 *
 * @example
 * ```tsx
 * import { NovaPaymentsProvider } from '@tuwaio/nova-payments';
 * import { paymentsEVMAdapter } from '@tuwaio/nova-payments/evm';
 *
 * const adapters = [paymentsEVMAdapter(wagmiConfig)];
 *
 * export function Payments({ children }: { children: React.ReactNode }) {
 *   return <NovaPaymentsProvider adapters={adapters}>{children}</NovaPaymentsProvider>;
 * }
 * ```
 */
export function paymentsEVMAdapter(config: Config): PaymentsAdapter {
  const refuseSafe = async () => {
    const connector = getConnection(config).connector;
    if (connector?.id === 'safe' || connector?.type === 'safe' || (await isSafeThroughWalletConnect(connector))) {
      throw new PaymentWalletError('unsupported', 'A Safe wallet cannot pay this checkout');
    }
  };

  // A switch the wallet answered is not always a switch it made: Phantom, asked for a network turned off in its Active
  // networks, says that it moved there, answers the switch and moves back at once, and wagmi's switch ends at the first
  // `chainChanged` to that network. So the network is read again from the wallet after the switch, and no request goes
  // to a wallet on another network than the request's: a confirmation would be signed there, a payment sent there. A
  // refusal stays a refusal, of the switch and not of the request that never showed; a request already waiting stays
  // one; anything else, and a switch the wallet never answers, is a switch that did not happen
  const switchTo = async (chainId: number) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unanswered = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(
          new PaymentWalletError('switchFailed', `The wallet did not answer the switch to ${chainId}`, {
            step: 'switch',
          }),
        );
      }, SWITCH_TIMEOUT_MS);
    });
    try {
      await Promise.race([switchChain(config, { chainId }), unanswered]);
    } catch (error) {
      if (error instanceof PaymentWalletError && error.step === 'switch') throw error;
      const kind = walletErrorKind(error);
      if (kind === 'declined') {
        throw new PaymentWalletError('declined', `The wallet declined the switch to ${chainId}`, {
          cause: error,
          step: 'switch',
        });
      }
      if (kind !== 'failed' && kind !== 'switchFailed') throw error;
      throw new PaymentWalletError('switchFailed', `The wallet did not switch to ${chainId}`, {
        cause: error,
        step: 'switch',
      });
    } finally {
      clearTimeout(timer);
    }
    let reported: number | undefined;
    try {
      reported = await getConnection(config).connector?.getChainId();
    } catch {
      // A wallet that does not tell its network: wagmi's own check decides
      return;
    }
    if (reported !== undefined && reported !== chainId) {
      throw new PaymentWalletError('switchFailed', `The wallet stayed on ${reported}, not ${chainId}`, {
        step: 'switch',
      });
    }
  };

  // wagmi refuses a request bound to a network when the wallet is on another one (`ConnectorChainMismatchError`),
  // before the wallet sees it, and the page may not know: MetaMask on a phone, through WalletConnect, stayed on another
  // network and the buyer got an error with nothing in the wallet. So the wallet is asked to switch first, and only
  // when the network it reports is another one: a switch to where it is would prompt for nothing
  const onChain = async (chainId: number) => {
    let current: number | undefined;
    try {
      current = await getConnection(config).connector?.getChainId();
    } catch {
      // A wallet that does not tell its network: wagmi's own check decides
      return;
    }
    if (current === undefined || current === chainId) return;
    await switchTo(chainId);
  };

  // A batch's transaction still reaches Quasar when it comes. A failed read says nothing about the batch: a dropped session or
  // a disconnected wallet may come back, and the batch lands either way
  const followBatch = async (id: string, until: number, onLate?: (txKey: string) => void) => {
    while (Date.now() < until) {
      try {
        const late = await waitForCallsStatus(config, { id, timeout: until - Date.now() });
        if (late.status === 'failure') return;
        const hash = late.status === 'success' ? late.receipts?.at(-1)?.transactionHash : undefined;
        if (hash) return onLate?.(hash);
      } catch {
        // Read again below
      }
      await delay(undefined, CALLS_LATE_READ_MS);
    }
  };

  return {
    family: 'eip155',

    getBalance: async ({ chainId, account, token }) => {
      const id = evmChainId(chainId);
      if (token === 'native') return (await getBalance(config, { address: account as Address, chainId: id })).value;
      return readContract(config, {
        address: token as Address,
        abi: erc20Abi,
        functionName: 'balanceOf',
        args: [account as Address],
        chainId: id,
      });
    },

    estimateFee: async ({ instructions, account }) => {
      const evm = evmInstructions(instructions);
      const gas = await estimateGas(config, {
        account: account as Address,
        chainId: evm.chainId,
        ...transferRequest(evm),
      });
      const fees = await estimateFeesPerGas(config, { chainId: evm.chainId });
      const price = fees.maxFeePerGas ?? fees.gasPrice;
      if (price === undefined) return null;
      const native = config.chains.find((chain) => chain.id === evm.chainId)?.nativeCurrency;
      return { amount: gas * price, decimals: native?.decimals ?? 18, symbol: native?.symbol ?? 'ETH' };
    },

    outOfGas: async ({ instructions, txKey }) => {
      const evm = evmInstructions(instructions);
      if (!isHash(txKey)) return null;
      let sent: Awaited<ReturnType<typeof getTransaction>>;
      let receipt: Awaited<ReturnType<typeof getTransactionReceipt>>;
      try {
        [sent, receipt] = await Promise.all([
          getTransaction(config, { hash: txKey, chainId: evm.chainId }),
          getTransactionReceipt(config, { hash: txKey, chainId: evm.chainId }),
        ]);
      } catch {
        // A node that does not have it, or does not answer: nothing to tell
        return null;
      }
      // Out of gas, the transaction spent its whole limit; one that reverted with gas left was refused for another
      // reason, and more gas would not help it
      if (receipt.status !== 'reverted' || receipt.gasUsed < sent.gas || !isTransferOf(sent, evm)) return null;
      // The limit this page asks for the transfer, from the wallet that sent it: a QR payment has no wallet on the page
      const { gas } = await gasLimit(config, sent.from, evm);
      return { needed: gas ?? null };
    },

    canSponsorCalls: async ({ chainId, account }) => {
      try {
        const capabilities = await getCapabilities(config, {
          account: account as Address,
          chainId: evmChainId(chainId),
        });
        return (capabilities as { paymasterService?: { supported?: boolean } }).paymasterService?.supported === true;
      } catch {
        // A wallet without EIP-5792 does not answer: it cannot take a paymaster
        return false;
      }
    },

    switchChain: async (chainId) => {
      await switchTo(evmChainId(chainId));
    },

    sendTransfer: async ({ instructions, account }) => {
      const evm = evmInstructions(instructions);
      await refuseSafe();
      await onChain(evm.chainId);
      if (evm.token === 'native') {
        // The gas limit comes from the app's RPC, not the wallet: OneKey's own limit left a payment to a merchant with
        // an EIP-7702 delegation out of gas. A failed estimate leaves it to the wallet. A token transfer runs no code
        // of the recipient, and its gas stays the wallet's: MetaMask's own margin covers a balance slot written from
        // zero, which 25% over an earlier estimate may not
        const gas = await gasLimit(config, account as Address, evm);
        return sendTransaction(config, {
          account: account as Address,
          chainId: evm.chainId,
          to: evm.to as Address,
          value: BigInt(evm.amount),
          ...gas,
        });
      }
      return writeContract(config, {
        account: account as Address,
        chainId: evm.chainId,
        address: evm.token as Address,
        abi: erc20Abi,
        functionName: 'transfer',
        args: [evm.to as Address, BigInt(evm.amount)],
      });
    },

    signTransferAuthorization: async ({ typedData, account }) => {
      await refuseSafe();
      // Reject anything other than a canonical EIP-3009 TransferWithAuthorization bound to the signing account
      if (!isValidTransferAuthorization(typedData, { from: account })) {
        throw new PaymentWalletError('unsupported', 'The gasless authorization is not valid');
      }
      // The wallet must be on the chain of the token's domain; the typed data is signed exactly as Quasar issued it
      const chainId = Number(typedData.domain.chainId);
      await onChain(chainId);
      const client = await getConnectorClient(config, { chainId });
      return client.request({
        method: 'eth_signTypedData_v4',
        params: [account as Address, JSON.stringify(typedData)],
      });
    },

    signMessage: async ({ message, account, chainId }) => {
      // A Safe cannot pay this checkout, so it does not confirm the invoice either
      await refuseSafe();
      // A smart wallet signs for the network it is on: the one the confirmation is for
      const id = toEvmChainId(chainId);
      if (id !== undefined) await onChain(id);
      return signMessage(config, { account: account as Address, message });
    },

    verifyPayoutRecord: async ({ record, signature, chainId }) => {
      if (!isHex(signature)) return false;
      const address = record.address as Address;
      const message = payoutRecordText(record);
      // An ordinary wallet's signature recovers to its address in the page, without a request
      try {
        if (isAddressEqual(await recoverMessageAddress({ message, signature }), address)) return true;
      } catch {
        // Not a plain 65-byte signature: a smart wallet's
      }
      // A smart wallet's is put to its contract on the quote's network: its owners and code are its own on each network
      const id = toEvmChainId(chainId);
      if (id === undefined) return false;
      return verifyMessage(config, { address, message, signature, chainId: id });
    },

    verifyInvoiceAddress: async ({ invoiceAddress, address }) => holdsInvoiceAddress(invoiceAddress, address),

    followSponsoredCalls: ({ batchId, until, onLate }) => {
      void followBatch(batchId, until, onLate).catch(() => undefined);
    },

    sendOneTimeRelay: async ({ chainId, call, paymasterUrl }) => {
      const evmChain = toEvmChainId(chainId);
      const client = evmChain === undefined ? undefined : getPublicClient(config, { chainId: evmChain });
      if (evmChain === undefined || !client) {
        throw new PaymentWalletError('unsupported', `The network ${chainId} is not configured`);
      }
      // A key of this payment only, in memory: it signs nothing but the operation Quasar's paymaster sponsors
      const owner = privateKeyToAccount(generatePrivateKey());
      const account = await toSimple7702SmartAccount({ client, owner });
      const bundler = createBundlerClient({
        account,
        client,
        transport: http(paymasterUrl),
        paymaster: createPaymasterClient({ transport: http(paymasterUrl) }),
        userOperation: {
          // The price the merchant's bundler asks now, as it takes no less
          estimateFeesPerGas: async () => {
            const price = (await routeRequest(paymasterUrl, 'pimlico_getUserOperationGasPrice')) as {
              fast: { maxFeePerGas: Hex; maxPriorityFeePerGas: Hex };
            };
            return {
              maxFeePerGas: hexToBigInt(price.fast.maxFeePerGas),
              maxPriorityFeePerGas: hexToBigInt(price.fast.maxPriorityFeePerGas),
            };
          },
        },
      });
      const authorization = await owner.signAuthorization({
        chainId: evmChain,
        contractAddress: account.authorization.address,
        nonce: 0,
      });
      const prepared = await bundler.prepareUserOperation({
        calls: [{ to: call.to as Address, data: call.data as Hex }],
        authorization,
      });
      const operation = { ...prepared, signature: await account.signUserOperation(prepared) };
      const { address: entryPointAddress, version: entryPointVersion } = account.entryPoint;
      try {
        return await createBundlerClient({ transport: http(paymasterUrl, { timeout: SEND_TIMEOUT_MS }) }).request(
          {
            method: 'eth_sendUserOperation',
            params: [formatUserOperationRequest(operation), entryPointAddress],
          },
          { retryCount: 0 },
        );
      } catch (error) {
        if (wasRefused(error)) throw error;
        // Nobody said what became of it, and the bundler may be sending it: the page follows it by its own hash. Said to be
        // unsent, the payment was offered again with gas, and the invoice was paid twice
        return getUserOperationHash({
          chainId: evmChain,
          entryPointAddress,
          entryPointVersion,
          userOperation: operation,
        });
      }
    },
    sendSponsoredCalls: async ({ calls, paymasterUrl, chainId, account, onSent, onAccepted, onLate }) => {
      await refuseSafe();
      await onChain(evmChainId(chainId));
      const { id } = await sendCalls(config, {
        account: account as Address,
        chainId: evmChainId(chainId),
        calls: calls.map((call) => ({ to: call.to as Address, value: BigInt(call.value), data: call.data as Hex })),
        capabilities: { paymasterService: { url: paymasterUrl } },
      });
      onAccepted?.(id);
      onSent?.();
      // From here on the wallet has the batch and it may still land: "nothing was sent" would invite a second payment.
      // Only a batch whose own status says that it failed is a failure
      const notConfirmed = (cause?: unknown) => {
        void followBatch(id, Date.now() + CALLS_LATE_TIMEOUT_MS, onLate).catch(() => undefined);
        return new PaymentWalletError('sentUnconfirmed', 'The sponsored payment is not confirmed yet', { cause });
      };
      const result = await waitForCallsStatus(config, { id, timeout: CALLS_TIMEOUT_MS }).catch((error: unknown) => {
        throw notConfirmed(error);
      });
      if (result.status === 'failure') throw new PaymentWalletError('failed', 'The sponsored payment failed');
      const hash = result.status === 'success' ? result.receipts?.at(-1)?.transactionHash : undefined;
      if (!hash) throw notConfirmed();
      return hash;
    },

    explorerUrl: ({ chainId, txKey }) => {
      const chain = config.chains.find((item) => item.id === toEvmChainId(chainId));
      const url = chain?.blockExplorers?.default.url;
      // Encode path segment so untrusted keys cannot alter the explorer path, query, or fragment
      return url ? `${url}/tx/${encodeURIComponent(txKey)}` : undefined;
    },

    explorerAddressUrl: ({ chainId, address }) => {
      const chain = config.chains.find((item) => item.id === toEvmChainId(chainId));
      const url = chain?.blockExplorers?.default.url;
      return url ? `${url}/address/${encodeURIComponent(address)}` : undefined;
    },

    pulsarTransaction: ({ txKey, instructions, account, connectorType, title, description, payload }) => {
      const evm = evmInstructions(instructions);
      const transaction: EvmTransaction = {
        adapter: OrbitAdapter.EVM,
        tracker: TransactionTracker.Ethereum,
        txKey,
        hash: txKey as Hex,
        chainId: evm.chainId,
        from: account,
        to: (evm.token === 'native' ? evm.to : evm.token) as Address,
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
