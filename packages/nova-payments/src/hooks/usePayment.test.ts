import type { CheckoutQuote } from '@tuwaio/quasar-sdk/checkout';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { PaymentsAdapter } from '../adapters/types';
import type { CheckoutWallet } from '../utils/methods';

vi.mock('react', async () => ({
  ...(await vi.importActual<object>('react')),
  ...(await import('../testing/hookHarness')).hooks,
}));

const { render, unmount } = await import('../testing/hookHarness');
const { isPaymentAccepted, OPEN_REQUEST_MS, usePayment, walletRequestOf, watchWalletRequests } =
  await import('./usePayment');
const { PaymentWalletError } = await import('../utils/walletErrors');

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

const ACCOUNT = '0x1111111111111111111111111111111111111111';
const wallet: CheckoutWallet = {
  address: ACCOUNT,
  chainId: 'eip155:1',
  family: 'eip155',
  connectorType: 'evm:metamask',
  walletId: 'metamask',
  name: 'MetaMask',
  connection: null,
};
const MERCHANT = '0x2222222222222222222222222222222222222222';
const TOKEN = '0x3333333333333333333333333333333333333333';
const quote = {
  instructions: {
    family: 'eip155',
    chainId: 8453,
    to: MERCHANT,
    token: TOKEN,
    amount: '1',
    decimals: 6,
    symbol: 'USDC',
  },
  gasless: null,
} as unknown as CheckoutQuote;
const relayTypedData = {
  domain: { name: 'USD Coin', version: '2', chainId: 8453, verifyingContract: TOKEN },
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
    value: '1',
    validAfter: '0',
    validBefore: '1900000000',
    nonce: `0x${'11'.repeat(32)}`,
  },
};

/** A promise to settle from the test. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => ((resolve = res), (reject = rej)));
  return { promise, resolve, reject };
}

const setup = () => {
  const transfer = deferred<string>();
  const submit = vi.fn(async () => true);
  const adapter: PaymentsAdapter = {
    family: 'eip155',
    getBalance: vi.fn(async () => 0n),
    sendTransfer: vi.fn(() => transfer.promise),
    switchChain: vi.fn(async () => undefined),
  };
  // The store verified the payee of the quote the step pays, also of one a test puts in its place: it pays only then
  const store = {
    getState: () => ({
      submit,
      relay: vi.fn(async () => true),
      payeeCheck: { quote: props.quote ?? quote, status: 'verified' as const, signed: true },
    }),
  };
  const props: Parameters<typeof usePayment>[0] = {
    adapter,
    store,
    quote,
    wallet,
    path: 'transfer',
    paymasterUrl: null,
  };
  const renderHook = () => render(usePayment, props) as ReturnType<typeof usePayment>;
  return { transfer, submit, adapter, renderHook, props };
};

afterEach(unmount);

describe('usePayment', () => {
  it('waits for the wallet, then sends Quasar the transaction', async () => {
    const { transfer, submit, renderHook } = setup();
    const paying = renderHook().pay();
    expect(renderHook().status).toBe('wallet');
    transfer.resolve('0xhash');
    await paying;
    expect(submit).toHaveBeenCalledWith({ txKey: '0xhash', from: ACCOUNT, connectorType: 'evm:metamask' });
    expect(renderHook()).toMatchObject({ status: 'idle', problem: null });
  });

  it('tells the checkout which transaction the wallet sent', async () => {
    const { transfer, renderHook, props } = setup();
    const onSent = vi.fn();
    props.onSent = onSent;
    const paying = renderHook().pay();
    transfer.resolve('0xhash');
    await paying;
    expect(onSent).toHaveBeenCalledWith({
      txKey: '0xhash',
      instructions: quote.instructions,
      account: ACCOUNT,
      connectorType: 'evm:metamask',
    });
  });

  // Cancel closes our window only: a second transaction next to the one waiting in the wallet could pay the invoice twice
  it('does not send a second transaction while the first waits in the wallet', async () => {
    const { transfer, submit, adapter, renderHook } = setup();
    const first = renderHook().pay();
    renderHook().dismiss();
    expect(renderHook().status).toBe('idle');
    const second = renderHook().pay();
    expect(renderHook().status).toBe('wallet');
    await vi.waitFor(() => expect(adapter.sendTransfer).toHaveBeenCalledOnce());
    transfer.resolve('0xhash');
    await Promise.all([first, second]);
    expect(adapter.sendTransfer).toHaveBeenCalledOnce();
    expect(submit).toHaveBeenCalledOnce();
    expect(renderHook().status).toBe('idle');
  });

  // The guard lives with the checkout store: PayScreen unmounts on every screen change, and a request in the wallet stays
  it('does not send a second transaction after the pay step was left and opened again', async () => {
    const { transfer, adapter, renderHook } = setup();
    const first = renderHook().pay();
    renderHook().dismiss();
    unmount();
    const second = renderHook().pay();
    await vi.waitFor(() => expect(adapter.sendTransfer).toHaveBeenCalledOnce());
    transfer.resolve('0xhash');
    await Promise.all([first, second]);
    expect(adapter.sendTransfer).toHaveBeenCalledOnce();
  });

  // Who pays the gas does not change what the buyer may approve twice: both requests move money
  it('asks for no gasless signature while a transaction waits in the wallet', async () => {
    const { transfer, adapter, renderHook, props } = setup();
    adapter.signTransferAuthorization = vi.fn(async () => '0xsigned');
    const relayQuote = { ...quote, gasless: { relay: { typedData: relayTypedData } } } as unknown as CheckoutQuote;
    const first = renderHook().pay();
    renderHook().dismiss();
    props.path = 'relay';
    props.quote = relayQuote;
    const second = renderHook().pay();
    await tick();
    expect(adapter.signTransferAuthorization).not.toHaveBeenCalled();
    transfer.resolve('0xhash');
    await Promise.all([first, second]);
  });

  it('sends no transaction while a gasless signature waits in the wallet', async () => {
    const { adapter, renderHook, props } = setup();
    const signature = deferred<string>();
    adapter.signTransferAuthorization = vi.fn(() => signature.promise);
    props.path = 'relay';
    props.quote = { ...quote, gasless: { relay: { typedData: relayTypedData } } } as unknown as CheckoutQuote;
    const first = renderHook().pay();
    renderHook().dismiss();
    props.path = 'transfer';
    const second = renderHook().pay();
    await tick();
    expect(adapter.sendTransfer).not.toHaveBeenCalled();
    signature.resolve('0xsigned');
    await Promise.all([first, second]);
  });

  it('asks for a gasless signature again: a repeat of the same signature moves nothing twice', async () => {
    const { adapter, renderHook, props } = setup();
    const signature = deferred<string>();
    adapter.signTransferAuthorization = vi.fn(() => signature.promise);
    props.path = 'relay';
    props.quote = { ...quote, gasless: { relay: { typedData: relayTypedData } } } as unknown as CheckoutQuote;
    const first = renderHook().pay();
    renderHook().dismiss();
    const second = renderHook().pay();
    await vi.waitFor(() => expect(adapter.signTransferAuthorization).toHaveBeenCalledTimes(2));
    signature.resolve('0xsigned');
    await Promise.all([first, second]);
  });

  // "Do not pay again" must hold after Back and a new price: the sponsored batch can still land
  it('keeps saying the payment may have gone out after the pay step was left, and asks the wallet nothing', async () => {
    const { adapter, renderHook, props } = setup();
    const unconfirmed = Object.assign(new PaymentWalletError('sentUnconfirmed', 'not confirmed yet'));
    adapter.sendSponsoredCalls = vi.fn(async () => {
      throw unconfirmed;
    });
    props.path = 'paymaster';
    props.paymasterUrl = 'https://quasar/paymaster';
    props.quote = { ...quote, gasless: { paymaster: { calls: [] } } } as unknown as CheckoutQuote;
    await renderHook().pay();
    expect(renderHook().problem).toBe('sentUnconfirmed');
    unmount();
    expect(renderHook().problem).toBe('sentUnconfirmed');
    await renderHook().pay();
    expect(adapter.sendSponsoredCalls).toHaveBeenCalledOnce();
    expect(renderHook().problem).toBe('sentUnconfirmed');
  });

  // The page must not name a price the wallet does not show: the buyer is told to check it there
  it('names what the wallet was asked to send after a new price on the page', async () => {
    const { transfer, renderHook, props } = setup();
    const first = renderHook().pay();
    renderHook().dismiss();
    const newer = {
      ...quote,
      instructions: { ...quote.instructions, amount: '2' },
    } as unknown as CheckoutQuote;
    props.quote = newer;
    const second = renderHook().pay();
    expect(renderHook().askedInstructions?.amount).toBe('1');
    transfer.resolve('0xhash');
    await Promise.all([first, second]);
  });

  // The step unmounts as the screen changes, and the wallet goes on asking
  it('knows of a request that waits in the wallet until the wallet answers', async () => {
    const { transfer, renderHook, props } = setup();
    // What a page that shows no pay step any more is told: it said that the wallet asks after the buyer had refused
    const told: ReturnType<typeof walletRequestOf>[] = [];
    const stop = watchWalletRequests(() => told.push(walletRequestOf(props.store)));
    expect(walletRequestOf(props.store)).toBeNull();
    const paying = renderHook().pay();
    renderHook().dismiss();
    expect(walletRequestOf(props.store)).toBe('waiting');
    transfer.reject(new Error('User rejected the request'));
    await paying;
    expect(walletRequestOf(props.store)).toBeNull();
    expect(told).toEqual(['waiting', null]);
    stop();
  });

  // Quasar may take seconds to answer, and the page told the buyer to reject a request that the wallet had no more
  it.each(['transfer', 'relay'] as const)('has nothing waiting in the wallet once it answered: %s', async (path) => {
    const { transfer, adapter, renderHook, props } = setup();
    const quasar = deferred<boolean>();
    const slow = vi.fn(() => quasar.promise);
    if (path === 'relay') {
      adapter.signTransferAuthorization = vi.fn(() => transfer.promise) as never;
      props.quote = { ...quote, gasless: { relay: { typedData: relayTypedData } } } as unknown as CheckoutQuote;
    }
    Object.assign(props, {
      path,
      store: {
        getState: () => ({
          submit: slow,
          relay: slow,
          payeeCheck: { quote: props.quote ?? quote, status: 'verified' as const, signed: true },
        }),
      },
    });
    const told: ReturnType<typeof walletRequestOf>[] = [];
    const stop = watchWalletRequests(() => told.push(walletRequestOf(props.store)));
    const paying = renderHook().pay();
    renderHook().dismiss();
    expect(walletRequestOf(props.store)).toBe('waiting');
    transfer.resolve('0xhash');
    await vi.waitFor(() => expect(slow).toHaveBeenCalledOnce());
    expect(walletRequestOf(props.store)).toBe('taken');
    expect(told).toEqual(['waiting', 'taken']);
    quasar.resolve(true);
    await paying;
    expect(walletRequestOf(props.store)).toBeNull();
    expect(told).toEqual(['waiting', 'taken', null]);
    stop();
  });

  // A wallet shows a request for a while and forgets it: the page would tell the buyer for good to reject it
  it('forgets a request nobody answered once it is too old to count', () => {
    vi.useFakeTimers();
    try {
      const { renderHook, props } = setup();
      void renderHook().pay();
      expect(walletRequestOf(props.store)).toBe('waiting');
      vi.setSystemTime(Date.now() + OPEN_REQUEST_MS);
      expect(walletRequestOf(props.store)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('counts a sponsored batch the wallet took as on its way, with no hash yet', async () => {
    const { adapter, renderHook, props } = setup();
    let finish!: () => void;
    adapter.sendSponsoredCalls = vi.fn(async ({ onSent }) => {
      onSent?.();
      await new Promise<void>((resolve) => (finish = resolve));
      return '0xhash';
    });
    props.path = 'paymaster';
    props.paymasterUrl = 'https://quasar/paymaster';
    props.quote = { ...quote, gasless: { paymaster: { calls: [] } } } as unknown as CheckoutQuote;
    expect(isPaymentAccepted(props.store)).toBe(false);
    const paying = renderHook().pay();
    await vi.waitFor(() => expect(isPaymentAccepted(props.store)).toBe(true));
    expect(walletRequestOf(props.store)).toBe('taken');
    finish();
    await paying;
    expect(isPaymentAccepted(props.store)).toBe(false);
    expect(walletRequestOf(props.store)).toBeNull();
  });

  // A batch has no hash for the hand-over storage of the store: a reload must not reopen Pay next to it
  describe('a sponsored batch the wallet took, after a reload', () => {
    const memory = () => {
      const items = new Map<string, string>();
      return {
        getItem: (key: string) => items.get(key) ?? null,
        setItem: (key: string, value: string) => void items.set(key, value),
        removeItem: (key: string) => void items.delete(key),
      };
    };
    const paymasterQuote = {
      ...quote,
      methodId: 'ap_1',
      gasless: { paymaster: { calls: [] } },
    } as unknown as CheckoutQuote;
    afterEach(() => vi.unstubAllGlobals());

    const paidBeforeTheReload = async () => {
      vi.stubGlobal('localStorage', memory());
      vi.stubGlobal('sessionStorage', memory());
      const { adapter, renderHook, props } = setup();
      adapter.sendSponsoredCalls = vi.fn(async ({ onAccepted, onSent }) => {
        onAccepted?.('batch-1');
        onSent?.();
        throw new PaymentWalletError('sentUnconfirmed', 'not confirmed yet');
      });
      Object.assign(props, {
        path: 'paymaster',
        paymasterUrl: 'https://quasar/paymaster',
        quote: paymasterQuote,
        invoiceId: 'inv_1',
      });
      await renderHook().pay();
      unmount();
    };

    it('keeps Pay shut, asks the wallet nothing and hands over the hash when it comes', async () => {
      await paidBeforeTheReload();
      const reloaded = setup();
      const sendSponsoredCalls = vi.fn(async () => '0xsecond');
      let lands!: (txKey: string) => void;
      const followSponsoredCalls = vi.fn(({ onLate }: { onLate: (txKey: string) => void }) => {
        lands = onLate;
      });
      Object.assign(reloaded.adapter, { sendSponsoredCalls, followSponsoredCalls });
      Object.assign(reloaded.props, {
        path: 'paymaster',
        paymasterUrl: 'https://quasar/paymaster',
        quote: paymasterQuote,
        invoiceId: 'inv_1',
      });
      expect(reloaded.renderHook().problem).toBe('sentUnconfirmed');
      await tick();
      expect(walletRequestOf(reloaded.props.store)).toBe('taken');
      expect(followSponsoredCalls).toHaveBeenCalledWith(expect.objectContaining({ batchId: 'batch-1' }));
      await reloaded.renderHook().pay();
      expect(sendSponsoredCalls).not.toHaveBeenCalled();
      lands('0xlate');
      expect(reloaded.submit).toHaveBeenCalledWith(
        expect.objectContaining({ txKey: '0xlate', from: ACCOUNT, methodId: 'ap_1' }),
      );
      expect(localStorage.getItem('nova-payments:sponsoredBatches')).toBeNull();
    });

    // A tab closed while the batch was on its way took its `sessionStorage` along: the link opened again in a new tab
    // offered Pay next to a batch that could still land, and its hash never reached Quasar
    it('keeps Pay shut and follows the batch in a new tab of the same browser', async () => {
      await paidBeforeTheReload();
      vi.stubGlobal('sessionStorage', memory());
      const newTab = setup();
      const followSponsoredCalls = vi.fn();
      Object.assign(newTab.adapter, { followSponsoredCalls });
      Object.assign(newTab.props, {
        path: 'paymaster',
        paymasterUrl: 'https://quasar/paymaster',
        quote: paymasterQuote,
        invoiceId: 'inv_1',
      });
      expect(newTab.renderHook().problem).toBe('sentUnconfirmed');
      await tick();
      expect(followSponsoredCalls).toHaveBeenCalledWith(expect.objectContaining({ batchId: 'batch-1' }));
    });

    it('says nothing of it for another invoice', async () => {
      await paidBeforeTheReload();
      const reloaded = setup();
      Object.assign(reloaded.props, { invoiceId: 'inv_2' });
      expect(reloaded.renderHook().problem).toBeNull();
    });

    // Kept in the browser, not in the tab: nothing of it may stay there once it no longer counts
    it('lets it go once the wait is over, from the browser too', async () => {
      await paidBeforeTheReload();
      const later = Date.now() + 36 * 60_000;
      const now = vi.spyOn(Date, 'now').mockReturnValue(later);
      try {
        const reloaded = setup();
        Object.assign(reloaded.props, { invoiceId: 'inv_1' });
        expect(reloaded.renderHook().problem).toBeNull();
        await tick();
        expect(localStorage.getItem('nova-payments:sponsoredBatches')).toBeNull();
      } finally {
        now.mockRestore();
      }
    });
  });

  it('sends again once the wallet refused the first one', async () => {
    const { transfer, adapter, renderHook } = setup();
    const first = renderHook().pay();
    renderHook().dismiss();
    transfer.reject({ code: 4001, message: 'User rejected' });
    await first;
    void renderHook().pay();
    await vi.waitFor(() => expect(adapter.sendTransfer).toHaveBeenCalledTimes(2));
  });

  it('lets another wallet pay while the last one still has its request open', async () => {
    const { adapter, renderHook, props } = setup();
    void renderHook().pay();
    renderHook().dismiss();
    props.wallet = { ...wallet, address: '0x2222222222222222222222222222222222222222' };
    void renderHook().pay();
    await vi.waitFor(() => expect(adapter.sendTransfer).toHaveBeenCalledTimes(2));
  });

  // A wallet that lost its request (a mobile session that ended) never answers
  it('does not trap the buyer behind a request the wallet never answers', async () => {
    vi.useFakeTimers();
    try {
      const { adapter, renderHook } = setup();
      void renderHook().pay();
      renderHook().dismiss();
      await vi.advanceTimersByTimeAsync(OPEN_REQUEST_MS + 1);
      void renderHook().pay();
      await vi.advanceTimersByTimeAsync(0);
      expect(adapter.sendTransfer).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps naming the wallet asked when the buyer disconnects it while the request waits', () => {
    const { renderHook, props } = setup();
    void renderHook().pay();
    props.wallet = null;
    expect(renderHook().askedWallet).toMatchObject({ name: 'MetaMask' });
  });

  it('says why the wallet did not pay', async () => {
    const { transfer, renderHook } = setup();
    const paying = renderHook().pay();
    transfer.reject({ code: 4001, message: 'User rejected' });
    await paying;
    expect(renderHook()).toMatchObject({ status: 'idle', problem: 'declined' });
  });

  it('closes the wallet window on cancel, but still hands over a transaction the wallet sends later', async () => {
    const { transfer, submit, renderHook } = setup();
    const paying = renderHook().pay();
    renderHook().dismiss();
    expect(renderHook().status).toBe('idle');
    transfer.resolve('0xlate');
    await paying;
    expect(submit).toHaveBeenCalledWith({ txKey: '0xlate', from: ACCOUNT, connectorType: 'evm:metamask' });
    expect(renderHook().status).toBe('idle');
  });

  it("forgets the wallet's refusal after a cancel", async () => {
    const { transfer, renderHook } = setup();
    const paying = renderHook().pay();
    renderHook().dismiss();
    transfer.reject(new Error('User rejected the request'));
    await paying;
    expect(renderHook().problem).toBeNull();
  });

  it("switches the wallet to the quote's chain", async () => {
    const { adapter, renderHook } = setup();
    const switching = renderHook().switchNetwork();
    expect(renderHook().status).toBe('switching');
    await switching;
    expect(adapter.switchChain).toHaveBeenCalledWith('eip155:8453');
    expect(renderHook().status).toBe('idle');
  });

  it('does not request a second gasless signature when a refreshed quote carries a different nonce', async () => {
    const { adapter, renderHook, props } = setup();
    const signature = deferred<string>();
    adapter.signTransferAuthorization = vi.fn(() => signature.promise);
    props.path = 'relay';
    props.quote = { ...quote, gasless: { relay: { typedData: relayTypedData } } } as unknown as CheckoutQuote;
    const first = renderHook().pay();
    renderHook().dismiss();
    const refreshedTypedData = {
      ...relayTypedData,
      message: { ...relayTypedData.message, nonce: `0x${'22'.repeat(32)}` },
    };
    props.quote = { ...quote, gasless: { relay: { typedData: refreshedTypedData } } } as unknown as CheckoutQuote;
    const second = renderHook().pay();
    await tick();
    expect(adapter.signTransferAuthorization).toHaveBeenCalledOnce();
    signature.resolve('0xsigned');
    await Promise.all([first, second]);
  });

  it('treats EVM addresses with different letter case as the same wallet for an open request', async () => {
    const { transfer, adapter, renderHook, props } = setup();
    const mixedCase = '0xAbCdEf1111111111111111111111111111111111';
    props.wallet = { ...wallet, address: mixedCase };
    const first = renderHook().pay();
    renderHook().dismiss();
    props.wallet = { ...wallet, address: mixedCase.toLowerCase() };
    const second = renderHook().pay();
    await tick();
    expect(adapter.sendTransfer).toHaveBeenCalledOnce();
    transfer.resolve('0xhash');
    await Promise.all([first, second]);
  });
});
