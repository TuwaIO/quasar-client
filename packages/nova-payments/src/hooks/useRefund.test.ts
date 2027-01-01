import { createRefundStore, type RefundStoreOptions } from '@tuwaio/quasar-sdk/checkout';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { PaymentsAdapter } from '../adapters/types';
import type { CheckoutWallet } from '../utils/methods';
import { OPEN_REQUEST_MS } from '../utils/settlesWithin';
import { PaymentWalletError } from '../utils/walletErrors';

vi.mock('react', async () => ({
  ...(await vi.importActual<object>('react')),
  ...(await import('../testing/hookHarness')).hooks,
  // No NovaConnectProvider above
  useContext: () => undefined,
}));
// The store is read as it is now; the harness renders again on demand
vi.mock('zustand', () => ({
  useStore: (store: { getState: () => unknown }, select?: (state: unknown) => unknown) =>
    select ? select(store.getState()) : store.getState(),
}));
const settings: {
  adapters?: PaymentsAdapter[];
  pulsar?: { injectExternalPendingTxs: ReturnType<typeof vi.fn> };
  onConnectWallet?: (family: 'eip155' | 'solana') => void;
} = {};
vi.mock('./useNovaPayments', () => ({ useNovaPayments: () => settings }));
let wallet: CheckoutWallet | null = null;
vi.mock('./useConnectedWallet', () => ({ useConnectedWallet: () => wallet }));
const connect = vi.fn(() => true);
// The real hook when a test asks for it, else a Nova Connect that connects
const realConnection = vi.hoisted(() => ({ on: false }));
vi.mock('./useWalletConnection', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./useWalletConnection')>();
  return {
    useWalletConnection: (onConnectWallet?: (family: 'eip155' | 'solana') => void) =>
      realConnection.on
        ? actual.useWalletConnection(onConnectWallet)
        : { canConnect: true, connecting: false, connect },
  };
});

const { render, unmount, unmountOne } = await import('../testing/hookHarness');
const { defaultLabels } = await import('../i18n');
const { useRefund } = await import('./useRefund');

const PAYER = '0x9c1e000000000000000000000000000000004f02';
const MERCHANT = '0x7a0b0000000000000000000000000000000077e1';
const USDC_BASE = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
const instructions = {
  chainId: 'eip155:8453',
  assetId: `eip155:8453/erc20:${USDC_BASE}`,
  to: PAYER as string | null,
  amount: '15890000',
  decimals: 6,
  symbol: 'USDC',
};
const refund = { id: 'rf_1', invoiceId: 'inv_1', status: 'requested' } as never;
const merchantWallet = (chainId = 'eip155:8453'): CheckoutWallet => ({
  address: MERCHANT,
  chainId,
  family: 'eip155',
  connectorType: 'evm:metamask',
  walletId: 'metamask',
  name: 'MetaMask',
  connection: { id: 'connection' },
});

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

/** What a press came to whose answer got lost, with the reads the store makes then gone by at once. */
const soon = async <T>(press: () => Promise<T>): Promise<T> => {
  vi.useFakeTimers();
  try {
    const pressed = press();
    await vi.advanceTimersByTimeAsync(3_000);
    return await pressed;
  } finally {
    vi.useRealTimers();
  }
};

/** The locks of a browser, which all its tabs share: given to one of them at a time, and to nobody who will not wait. */
const browserLocks = () => {
  const held = new Set<string>();
  return {
    held,
    request: async (name: string, _: { ifAvailable: true }, run: (lock: object | null) => Promise<unknown>) => {
      if (held.has(name)) return run(null);
      held.add(name);
      try {
        return await run({ name });
      } finally {
        held.delete(name);
      }
    },
  };
};

function setup(
  options: {
    balance?: bigint;
    to?: string | null;
    submit?: RefundStoreOptions['submit'];
    withdraw?: RefundStoreOptions['withdraw'];
    askWallet?: RefundStoreOptions['askWallet'];
    walletAnswered?: RefundStoreOptions['walletAnswered'];
    unmatchedTransfer?: string;
    mode?: string;
    handOverStorage?: RefundStoreOptions['handOverStorage'];
  } = {},
) {
  const adapter: PaymentsAdapter = {
    family: 'eip155',
    getBalance: vi.fn(async () => options.balance ?? 100_000_000n),
    estimateFee: vi.fn(async () => ({ amount: 12_000_000_000_000n, decimals: 18, symbol: 'ETH' })),
    switchChain: vi.fn(async () => undefined),
    sendTransfer: vi.fn(async () => '0xrefund'),
  };
  settings.adapters = [adapter];
  settings.pulsar = undefined;
  const { unmatchedTransfer, mode } = options;
  const request = vi.fn(async () => ({
    refund: {
      ...(refund as object),
      ...(unmatchedTransfer && { unmatchedTransfer }),
      ...(mode && { mode }),
    } as never,
    instructions: { ...instructions, to: options.to === undefined ? PAYER : options.to },
  }));
  const submit = vi.fn(
    options.submit ?? (async () => ({ ...(refund as object), status: 'submitted', txHash: '0xrefund' }) as never),
  );
  const get = vi.fn(async () => refund);
  const store = createRefundStore({
    request,
    submit,
    get,
    withdraw: options.withdraw,
    askWallet: options.askWallet,
    walletAnswered: options.walletAnswered,
    pollMs: 60_000,
    ...(options.handOverStorage && { handOverStorage: options.handOverStorage }),
  });
  const params = { store, invoiceId: 'inv_1', invoice: 'INV-2026-7', labels: defaultLabels, locale: 'en' };
  const flow = (extra: object = {}) => render(useRefund, { ...params, ...extra }) as ReturnType<typeof useRefund>;
  return { adapter, request, submit, store, flow, get };
}

// Each test in a browser of its own: one whose wallet never answers holds its lock for good
beforeEach(() => vi.stubGlobal('navigator', { locks: browserLocks() }));
afterEach(() => {
  vi.unstubAllGlobals();
  unmount();
  wallet = null;
  realConnection.on = false;
  settings.onConnectWallet = undefined;
  vi.clearAllMocks();
});

// The merchant sends a refund from a wallet, Quasar follows it
describe('useRefund', () => {
  it('asks for what to refund, then has the merchant connect a wallet of the network of the payment', async () => {
    const { request, flow } = setup();
    expect(flow().step).toBe('amount');

    await flow().start({ mode: 'exact_received', reason: 'Order cancelled' });
    expect(request).toHaveBeenCalledWith('inv_1', { mode: 'exact_received', reason: 'Order cancelled' });
    expect(flow()).toMatchObject({ step: 'connect', network: 'Base' });

    flow().connect();
    expect(connect).toHaveBeenCalledWith('eip155');
  });

  it("connects through the app's handler without Nova Connect, and can't connect without one", async () => {
    realConnection.on = true;
    const { flow } = setup();
    await flow().start({ mode: 'exact_received' });
    expect(flow().canConnect).toBe(false);
    unmount();

    const onConnectWallet = vi.fn();
    expect(flow({ onConnectWallet }).canConnect).toBe(true);
    flow({ onConnectWallet }).connect();
    expect(onConnectWallet).toHaveBeenCalledWith('eip155');
    unmount();

    // The handler of NovaPaymentsProvider
    settings.onConnectWallet = vi.fn();
    expect(flow().canConnect).toBe(true);
    flow().connect();
    expect(settings.onConnectWallet).toHaveBeenCalledWith('eip155');
  });

  it('starts at once with the refund the app worked out', async () => {
    const { request, flow } = setup();
    flow({ params: { amount: '15.89' } });
    await tick();
    expect(request).toHaveBeenCalledWith('inv_1', { amount: '15.89' });
  });

  it('sends the refund to the payer from the connected wallet and hands its transaction to Quasar', async () => {
    const { adapter, submit, store, flow } = setup();
    wallet = merchantWallet();
    await flow().start({ mode: 'exact_received' });
    expect(flow().step).toBe('confirm');

    await flow().send();
    expect(adapter.sendTransfer).toHaveBeenCalledWith({
      instructions: {
        family: 'eip155',
        chainId: 8453,
        to: PAYER,
        token: USDC_BASE,
        amount: '15890000',
        decimals: 6,
        symbol: 'USDC',
      },
      account: MERCHANT,
      connection: { id: 'connection' },
    });
    expect(submit).toHaveBeenCalledWith('rf_1', { txHash: '0xrefund', from: MERCHANT });
    expect(flow()).toMatchObject({ step: 'confirming', txKey: '0xrefund' });
    store.getState().reset();
  });

  it('asks a wallet on another network to switch to the network of the payment, sending nothing', async () => {
    const { adapter, flow } = setup();
    wallet = merchantWallet('eip155:1');
    await flow().start({ mode: 'exact_received' });
    expect(flow().wrongNetwork).toBe(true);

    await flow().switchNetwork();
    expect(adapter.switchChain).toHaveBeenCalledWith('eip155:8453');
    expect(adapter.sendTransfer).not.toHaveBeenCalled();
    expect(flow().step).toBe('confirm');

    wallet = merchantWallet();
    expect(flow().wrongNetwork).toBe(false);
  });

  it('says the merchant declined the switch in the wallet', async () => {
    const { adapter, flow } = setup();
    vi.mocked(adapter.switchChain!).mockRejectedValueOnce(Object.assign(new Error('User rejected'), { code: 4001 }));
    wallet = merchantWallet('eip155:1');
    await flow().start({ mode: 'exact_received' });
    await flow().switchNetwork();
    expect(flow()).toMatchObject({ step: 'confirm', problem: 'declined' });
  });

  it('switches the wallet first when it sends from another network', async () => {
    const { adapter, flow, store } = setup();
    wallet = merchantWallet('eip155:1');
    await flow().start({ mode: 'exact_received' });
    await flow().send();
    expect(adapter.switchChain).toHaveBeenCalledWith('eip155:8453');
    expect(adapter.sendTransfer).toHaveBeenCalledOnce();
    store.getState().reset();
  });

  it('asks the wallet nothing about a refund withdrawn meanwhile: a window left open must not pay it out', async () => {
    wallet = merchantWallet();
    const { adapter, store, flow, get } = setup();
    await store.getState().start('inv_1', {});
    flow();
    await tick();
    get.mockResolvedValue({ ...(refund as object), status: 'failed', failureReason: 'withdrawn' } as never);

    await flow().send();

    expect(adapter.sendTransfer).not.toHaveBeenCalled();
    expect(store.getState().phase).toBe('failed');
  });

  // The same from an engine with a status of its own for it: the step must be one the window draws
  it('asks the wallet nothing about a refund with the status withdrawn, and shows the step of a refund that ended', async () => {
    wallet = merchantWallet();
    const { adapter, store, flow, get } = setup();
    await store.getState().start('inv_1', {});
    flow();
    await tick();
    get.mockResolvedValue({ ...(refund as object), status: 'withdrawn', failureReason: null } as never);

    await flow().send();

    expect(adapter.sendTransfer).not.toHaveBeenCalled();
    expect(store.getState().phase).toBe('failed');
    expect(flow().step).toBe('failed');
  });

  it('asks the wallet nothing while Quasar does not answer, and says so', async () => {
    wallet = merchantWallet();
    const { adapter, store, flow, get, submit } = setup();
    await store.getState().start('inv_1', {});
    flow();
    await tick();
    get.mockRejectedValue(new Error('network'));

    await flow().send();

    expect(adapter.sendTransfer).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();
    expect(flow().problem).toBe('unreachable');
  });

  it('asks the wallet nothing when it holds too little', async () => {
    const { adapter, submit, flow } = setup({ balance: 1_000_000n });
    wallet = merchantWallet();
    await flow().start({ mode: 'exact_received' });
    flow();
    await tick();
    expect(flow().balance).toBe(1_000_000n);

    await flow().send();
    expect(flow()).toMatchObject({ step: 'confirm', problem: 'notEnough' });
    expect(adapter.sendTransfer).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();
  });

  it('says the merchant declined in the wallet, and tells Quasar nothing', async () => {
    const { adapter, submit, flow } = setup();
    vi.mocked(adapter.sendTransfer).mockRejectedValueOnce(Object.assign(new Error('User rejected'), { code: 4001 }));
    wallet = merchantWallet();
    await flow().start({ mode: 'exact_received' });
    await flow().send();
    expect(flow()).toMatchObject({ step: 'confirm', problem: 'declined', txKey: null });
    expect(submit).not.toHaveBeenCalled();
  });

  // The window said "Nothing was sent" of a transfer that had left, which asks for another one
  describe('keeps the transaction Quasar did not accept for the refund', () => {
    const refuses = (code: string) => async () => {
      throw Object.assign(new Error('No'), { code, status: 409 });
    };

    it('with nothing to take back, until the window is opened anew', async () => {
      wallet = merchantWallet();
      const { flow, store } = setup({
        submit: refuses('refund_not_submittable'),
        withdraw: vi.fn(),
      });
      await flow({ open: true }).start({ amount: '15.89' });
      await flow({ open: true }).send();
      expect(store.getState().sentTransaction).toBeNull();
      expect(flow({ open: true })).toMatchObject({ refusedTxKey: '0xrefund', back: null });
      flow({ open: false });
      await tick();
      expect(flow({ open: false }).refusedTxKey).toBe('0xrefund');
      flow({ open: true });
      await tick();
      expect(flow({ open: true }).refusedTxKey).toBeNull();
    });

    it('until the next one is sent, or another refund is on the page', async () => {
      wallet = merchantWallet();
      const { adapter, flow, request, store } = setup({ submit: refuses('refund_from_buyer') });
      await flow().start({ amount: '15.89' });
      await flow().send();
      expect(flow().refusedTxKey).toBe('0xrefund');
      // The wallet answered: nobody has to look for that transfer
      expect(store.getState().unansweredRequests()).toEqual([]);
      vi.mocked(adapter.sendTransfer).mockResolvedValueOnce('0xsecond');
      await flow().send();
      expect(flow().refusedTxKey).toBe('0xsecond');
      // Declined in the next wallet: the window says that, and not that the refund left
      vi.mocked(adapter.sendTransfer).mockRejectedValueOnce(Object.assign(new Error('No'), { code: 4001 }));
      await flow().send();
      expect(flow()).toMatchObject({ problem: 'declined', refusedTxKey: null });
      await flow().send();
      request.mockResolvedValueOnce({ refund: { ...(refund as object), id: 'rf_2' } as never, instructions });
      await store.getState().start('inv_1', {});
      expect(flow().refusedTxKey).toBeNull();
    });

    it('and not one it accepted, or was not reached about', async () => {
      wallet = merchantWallet();
      const taken = setup();
      await taken.flow().start({ amount: '15.89' });
      await taken.flow().send();
      expect(taken.flow().refusedTxKey).toBeNull();
      taken.store.getState().reset();
      unmount();
      const unheard = setup({ submit: () => Promise.reject(new Error('network')) });
      await unheard.flow().start({ amount: '15.89' });
      await soon(() => unheard.flow().send());
      expect(unheard.flow()).toMatchObject({ txKey: '0xrefund', refusedTxKey: null });
      unheard.store.getState().reset();
    });
  });

  // Quasar had the refund, and the window asked the merchant to hand it over
  it('goes on by itself where Quasar has the refund whose answer got lost', async () => {
    const { adapter, submit, flow, store, get } = setup({
      submit: async (_refundId, { txHash }) => {
        get.mockResolvedValue({ ...(refund as object), status: 'submitted', txHash } as never);
        throw new Error('Failed to fetch');
      },
    });
    wallet = merchantWallet();
    await flow().start({ mode: 'exact_received' });
    const steps: string[] = [];
    await soon(async () => {
      const pressed = flow().send();
      setTimeout(() => steps.push(flow().step), 999);
      await pressed;
    });
    expect(steps).toEqual(['submitting']);
    expect(flow()).toMatchObject({ step: 'confirming', txKey: '0xrefund', refusedTxKey: null, problem: null });
    expect(store.getState()).toMatchObject({ error: null, sentTransaction: null });
    expect(adapter.sendTransfer).toHaveBeenCalledOnce();
    expect(submit).toHaveBeenCalledOnce();
    store.getState().reset();
  });

  // The merchant opened another page while Quasar took the transaction, and the refund was read for as long as the tab lived
  it('reads the refund for nobody once its page is gone, and goes on when it is back', async () => {
    vi.useFakeTimers();
    try {
      let take = () => {};
      const { flow, store, get } = setup({
        submit: (_refundId, { txHash }) =>
          new Promise((resolve) => {
            take = () => resolve({ ...(refund as object), status: 'submitted', txHash } as never);
          }),
      });
      wallet = merchantWallet();
      await flow().start({ mode: 'exact_received' });
      const pressed = flow().send();
      await vi.advanceTimersByTimeAsync(0);
      expect(flow().step).toBe('submitting');
      unmount();
      take();
      await pressed;
      get.mockClear();
      await vi.advanceTimersByTimeAsync(60 * 60_000);
      expect(get).not.toHaveBeenCalled();
      expect(flow().step).toBe('confirming');
      await vi.advanceTimersByTimeAsync(60_000);
      expect(get).toHaveBeenCalledOnce();
      store.getState().reset();
    } finally {
      vi.useRealTimers();
    }
  });

  // An app may offer the refund twice, in a row of its table and on the card of the invoice
  it.each([
    ['before the wallet answers', 'wallet'],
    ['while Quasar takes the transaction', 'submitting'],
    ['with the refund on its way', 'confirming'],
  ])('reads the refund on for a window that stays where another one goes, %s', async (_when, step) => {
    vi.useFakeTimers();
    try {
      let confirm = () => {};
      let take = () => {};
      const { adapter, store, submit, get } = setup({
        submit: () =>
          new Promise((resolve) => {
            take = () => resolve({ ...(refund as object), status: 'submitted', txHash: '0xrefund' } as never);
          }),
      });
      vi.mocked(adapter.sendTransfer).mockImplementation(
        () => new Promise((resolve) => (confirm = () => resolve('0xrefund'))),
      );
      wallet = merchantWallet();
      const params = { store, invoiceId: 'inv_1', invoice: 'INV-2026-7', labels: defaultLabels, locale: 'en' };
      const row = () => render(useRefund, params, 'row') as ReturnType<typeof useRefund>;
      const card = () => render(useRefund, params, 'card') as ReturnType<typeof useRefund>;
      card();
      await row().start({ mode: 'exact_received' });
      const pressed = row().send();
      const goesAt = async (now: string) => {
        await vi.advanceTimersByTimeAsync(0);
        expect(row().step).toBe(now);
        if (now === step) unmountOne('card');
      };
      await goesAt('wallet');
      confirm();
      await goesAt('submitting');
      take();
      await pressed;
      await goesAt('confirming');
      expect(submit).toHaveBeenCalledOnce();
      get.mockClear();
      await vi.advanceTimersByTimeAsync(60_000);
      expect(get).toHaveBeenCalledOnce();
      unmountOne('row');
      await vi.advanceTimersByTimeAsync(60 * 60_000);
      expect(get).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  // The wallet stands open the longest: the merchant leaves the page, and confirms in the wallet after that
  it('hands over what the wallet sent after its page was gone, and reads nothing on for it', async () => {
    vi.useFakeTimers();
    try {
      const { adapter, flow, store, submit, get } = setup();
      let confirm = () => {};
      vi.mocked(adapter.sendTransfer).mockImplementation(
        () => new Promise((resolve) => (confirm = () => resolve('0xrefund'))),
      );
      wallet = merchantWallet();
      await flow().start({ mode: 'exact_received' });
      const pressed = flow().send();
      await vi.advanceTimersByTimeAsync(0);
      expect(flow().step).toBe('wallet');
      unmount();
      confirm();
      await pressed;
      expect(submit).toHaveBeenCalledOnce();
      expect(store.getState().phase).toBe('confirming');
      get.mockClear();
      await vi.advanceTimersByTimeAsync(60 * 60_000);
      expect(get).not.toHaveBeenCalled();
      // The page is back: it goes on from there
      expect(flow()).toMatchObject({ step: 'confirming', txKey: '0xrefund' });
      await vi.advanceTimersByTimeAsync(60_000);
      expect(get).toHaveBeenCalledOnce();
      store.getState().reset();
    } finally {
      vi.useRealTimers();
    }
  });

  it('hands a refund the wallet sent over again, never sending it twice', async () => {
    const { adapter, submit, flow, store } = setup({
      submit: vi
        .fn()
        .mockRejectedValueOnce(new Error('Quasar did not answer'))
        .mockResolvedValueOnce({ id: 'rf_1', status: 'submitted' }),
    });
    wallet = merchantWallet();
    await flow().start({ mode: 'exact_received' });
    await soon(() => flow().send());
    expect(flow()).toMatchObject({ step: 'confirm', txKey: '0xrefund' });
    expect(store.getState().error).not.toBeNull();

    // The window was closed and opened again: the sent transaction is still known
    unmount();
    expect(flow().txKey).toBe('0xrefund');
    await flow().send();
    expect(adapter.sendTransfer).toHaveBeenCalledOnce();
    expect(submit).toHaveBeenCalledTimes(2);
    expect(flow().step).toBe('confirming');
    store.getState().reset();
  });

  it('asks the wallet once when "Send refund" is pressed twice', async () => {
    const { adapter, flow, store } = setup();
    wallet = merchantWallet();
    await flow().start({ mode: 'exact_received' });
    const shown = flow();
    await Promise.all([shown.send(), shown.send()]);
    expect(adapter.sendTransfer).toHaveBeenCalledOnce();
    store.getState().reset();
  });

  it('shows the button as busy while the refund is read again, before the wallet is asked', async () => {
    const { flow, get, store } = setup();
    let answer!: (value: never) => void;
    get.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    wallet = merchantWallet();
    await flow().start({ mode: 'exact_received' });
    const sending = flow().send();
    expect(flow().sending).toBe(true);
    answer(refund);
    await sending;
    expect(flow().sending).toBe(false);
    store.getState().reset();
  });

  it('asks the wallet nothing after a reload lost the page: the transaction it sent is handed over', async () => {
    const handOverStorage = new Map<string, string>();
    const storage = {
      getItem: (key: string) => handOverStorage.get(key) ?? null,
      setItem: (key: string, value: string) => void handOverStorage.set(key, value),
      removeItem: (key: string) => void handOverStorage.delete(key),
    };
    const { adapter } = setup();
    const before = createRefundStore({
      request: vi.fn(async () => ({ refund, instructions })),
      submit: vi.fn().mockRejectedValue(new Error('Quasar did not answer')),
      get: vi.fn(async () => refund),
      handOverStorage: storage,
    });
    wallet = merchantWallet();
    const first = { store: before, invoiceId: 'inv_1', labels: defaultLabels, locale: 'en' };
    await (render(useRefund, first) as ReturnType<typeof useRefund>).start({ mode: 'exact_received' });
    await soon(() => (render(useRefund, first) as ReturnType<typeof useRefund>).send());
    expect(adapter.sendTransfer).toHaveBeenCalledOnce();
    unmount();

    // A new page, and another wallet connected: the refund goes on under the wallet that sent it
    const submit = vi.fn(async () => ({ ...(refund as object), status: 'submitted' }) as never);
    const after = createRefundStore({
      request: vi.fn(),
      submit,
      get: vi.fn(async () => refund),
      handOverStorage: storage,
      pollMs: 60_000,
    });
    after.getState().resume(refund, instructions);
    wallet = { ...merchantWallet(), address: '0x5555555555555555555555555555555555555555' };
    const second = { store: after, invoiceId: 'inv_1', labels: defaultLabels, locale: 'en' };
    expect((render(useRefund, second) as ReturnType<typeof useRefund>).txKey).toBe('0xrefund');
    await (render(useRefund, second) as ReturnType<typeof useRefund>).send();
    expect(adapter.sendTransfer).toHaveBeenCalledOnce();
    expect(submit).toHaveBeenCalledWith('rf_1', { txHash: '0xrefund', from: MERCHANT });
    after.getState().reset();
  });

  it('hands over a saved refund transaction in a second tab even when no wallet is connected', async () => {
    const items = new Map<string, string>();
    const storage = {
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => void items.set(key, value),
      removeItem: (key: string) => void items.delete(key),
    };
    const refund = { id: 'rf_1', invoiceId: 'inv_1', status: 'requested' } as never;
    const instructions = {
      chainId: 'eip155:8453',
      assetId: 'eip155:8453/erc20:0x3',
      to: PAYER,
      amount: '10000000',
      decimals: 6,
      symbol: 'USDC',
    };
    const { adapter } = setup();
    const before = createRefundStore({
      request: vi.fn(async () => ({ refund, instructions })),
      submit: vi.fn().mockRejectedValue(new Error('offline')),
      get: vi.fn(async () => refund),
      handOverStorage: storage,
    });
    wallet = merchantWallet();
    const first = { store: before, invoiceId: 'inv_1', labels: defaultLabels, locale: 'en' };
    await (render(useRefund, first) as ReturnType<typeof useRefund>).start({ mode: 'exact_received' });
    await soon(() => (render(useRefund, first) as ReturnType<typeof useRefund>).send());
    expect(adapter.sendTransfer).toHaveBeenCalledOnce();
    unmount();

    // Second tab with no connected wallet: submits the saved transfer directly instead of asking to connect and pay again
    const submit = vi.fn(async () => ({ ...(refund as object), status: 'submitted' }) as never);
    const after = createRefundStore({
      request: vi.fn(),
      submit,
      get: vi.fn(async () => refund),
      handOverStorage: storage,
      pollMs: 60_000,
    });
    after.getState().resume(refund, instructions);
    wallet = null;
    const second = { store: after, invoiceId: 'inv_1', labels: defaultLabels, locale: 'en' };
    const resumed = render(useRefund, second) as ReturnType<typeof useRefund>;
    expect(resumed.txKey).toBe('0xrefund');
    expect(resumed.step).toBe('confirm');
    await resumed.send();
    expect(adapter.sendTransfer).toHaveBeenCalledOnce();
    expect(submit).toHaveBeenCalledWith('rf_1', { txHash: '0xrefund', from: MERCHANT });
    after.getState().reset();
  });

  it('asks the wallet nothing when it is the wallet that paid: the transfer would only cost the fee', async () => {
    const { adapter, flow, store } = setup({ to: MERCHANT.toUpperCase().replace('0X', '0x') });
    wallet = merchantWallet();
    await flow().start({ mode: 'exact_received' });
    await flow().send();
    expect(flow().problem).toBe('fromBuyer');
    expect(adapter.sendTransfer).not.toHaveBeenCalled();
    store.getState().reset();
  });

  it('forgets why a wallet did not send when another one connects', async () => {
    const { flow, store } = setup({ balance: 1n });
    wallet = merchantWallet();
    await flow().start({ mode: 'exact_received' });
    flow();
    await tick();
    await flow().send();
    expect(flow().problem).toBe('notEnough');
    wallet = { ...merchantWallet(), address: '0x5555555555555555555555555555555555555555' };
    expect(flow().problem).toBeNull();
    store.getState().reset();
  });

  it('reads the balance again when the merchant comes back after a top-up', async () => {
    const listeners = new Map<string, () => void>();
    const target = {
      addEventListener: (type: string, listener: () => void) => listeners.set(type, listener),
      removeEventListener: () => undefined,
    };
    vi.stubGlobal('window', target);
    vi.stubGlobal('document', { ...target, visibilityState: 'visible' });
    try {
      const { adapter, flow, store } = setup({ balance: 1n });
      wallet = merchantWallet();
      await flow().start({ mode: 'exact_received' });
      flow();
      await tick();
      expect(flow().balance).toBe(1n);
      vi.mocked(adapter.getBalance).mockResolvedValue(100_000_000n);
      listeners.get('focus')?.();
      flow();
      await tick();
      expect(flow().balance).toBe(100_000_000n);
      store.getState().reset();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  describe('a wallet that does not answer', () => {
    const waiting = async () => {
      const context = setup();
      let answer!: { resolve: (hash: string) => void; reject: (error: unknown) => void };
      vi.mocked(context.adapter.sendTransfer).mockImplementation(
        () => new Promise((resolve, reject) => (answer = { resolve, reject })),
      );
      wallet = merchantWallet();
      await context.flow().start({ mode: 'exact_received' });
      const sending = context.flow().send();
      await vi.waitFor(() => expect(context.adapter.sendTransfer).toHaveBeenCalledOnce());
      expect(context.flow().step).toBe('wallet');
      return { ...context, sending, answer: () => answer };
    };

    it('lets the merchant out, and a press then asks the wallet nothing more', async () => {
      const { flow, adapter, sending, answer, store } = await waiting();
      flow().dismiss();
      expect(flow()).toMatchObject({ step: 'confirm', sending: true, problem: 'stillInWallet' });
      await flow().send();
      expect(adapter.sendTransfer).toHaveBeenCalledOnce();
      answer().resolve('0xrefund');
      await sending;
      store.getState().reset();
    });

    it('still hands over a transaction the wallet sends after that', async () => {
      const { flow, submit, sending, answer, store } = await waiting();
      flow().dismiss();
      answer().resolve('0xrefund');
      await sending;
      expect(submit).toHaveBeenCalledWith('rf_1', { txHash: '0xrefund', from: MERCHANT });
      expect(flow()).toMatchObject({ sending: false, problem: null });
      store.getState().reset();
    });

    it('shows no refusal that comes after that, and the button is live again', async () => {
      const { flow, sending, answer, store } = await waiting();
      flow().dismiss();
      answer().reject(Object.assign(new Error('rejected'), { code: 4001 }));
      await sending;
      expect(flow()).toMatchObject({ step: 'confirm', sending: false, problem: null });
      store.getState().reset();
    });
  });

  it('asks for the refund the app worked out on each invoice the same window shows', async () => {
    const first = setup();
    wallet = merchantWallet();
    first.flow({ params: { mode: 'exact_received' } });
    await tick();
    expect(first.request).toHaveBeenCalledWith('inv_1', { mode: 'exact_received' });
    const second = setup();
    second.flow({ params: { mode: 'exact_received' }, invoiceId: 'inv_2' });
    await tick();
    expect(second.request).toHaveBeenCalledWith('inv_2', { mode: 'exact_received' });
    first.store.getState().reset();
    second.store.getState().reset();
  });

  it('does not wait for ever after the app reset a store it asked a refund through', async () => {
    const { flow, store, request } = setup();
    wallet = merchantWallet();
    flow({ params: { mode: 'exact_received' } });
    await tick();
    store.getState().reset();
    expect(flow({ params: { mode: 'exact_received' } }).step).toBe('amount');
    expect(request).toHaveBeenCalledOnce();
  });

  it('starts another partial refund when the window opens again after a confirmed one', async () => {
    const { flow, store } = setup();
    wallet = merchantWallet();
    flow({ open: true });
    await flow({ open: true }).start({ mode: 'exact_received' });
    store.setState({ phase: 'confirmed' });
    expect(flow({ open: true }).step).toBe('confirmed');
    flow({ open: false });
    await tick();
    expect(flow({ open: false }).step).toBe('confirmed');
    flow({ open: true });
    await tick();
    expect(flow({ open: true }).step).toBe('amount');
  });

  // The wallet's window hid behind another one, and the merchant went on in a second tab: its wallet was asked as well, and
  // both requests stood in it, one after the other
  it('asks the wallet once for a refund that two tabs hold', async () => {
    wallet = merchantWallet();
    const kept = new Map<string, string>();
    const handOverStorage = {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => void kept.set(key, value),
      removeItem: (key: string) => void kept.delete(key),
    };
    const tab = () => setup({ handOverStorage });
    const first = tab();
    await first.flow().start({ mode: 'exact_received' });
    vi.mocked(first.adapter.sendTransfer).mockImplementation(() => new Promise(() => undefined));
    void first.flow().send();
    await tick();
    expect(first.adapter.sendTransfer).toHaveBeenCalledOnce();
    unmount();

    const second = tab();
    await second.flow().start({ mode: 'exact_received' });
    await second.flow().send();
    expect(second.adapter.sendTransfer).not.toHaveBeenCalled();
    // It says where the request is, and asks the wallet once that one is answered
    expect(second.flow()).toMatchObject({ step: 'confirm', problem: 'stillInWallet', sending: false });
    first.store.getState().reset();
    second.store.getState().reset();
  });

  it('asks the wallet of another tab once the first one was declined there', async () => {
    wallet = merchantWallet();
    const first = setup();
    await first.flow().start({ mode: 'exact_received' });
    let decline: () => void = () => undefined;
    vi.mocked(first.adapter.sendTransfer).mockImplementation(
      () => new Promise((_, reject) => (decline = () => reject(Object.assign(new Error('No'), { code: 4001 })))),
    );
    const asked = first.flow().send();
    await tick();
    unmount();
    const second = setup();
    await second.flow().start({ mode: 'exact_received' });
    await second.flow().send();
    expect(second.adapter.sendTransfer).not.toHaveBeenCalled();
    decline();
    await asked;
    await second.flow().send();
    expect(second.adapter.sendTransfer).toHaveBeenCalledOnce();
    second.store.getState().reset();
  });

  // The merchant confirmed it after the tab was gone: its hash is nowhere, and the refund still waits for Quasar
  it('has the merchant look into the wallet first when a tab was closed while its wallet asked', async () => {
    wallet = merchantWallet();
    const kept = new Map<string, string>();
    const handOverStorage = {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => void kept.set(key, value),
      removeItem: (key: string) => void kept.delete(key),
    };
    const closed = setup({ handOverStorage });
    await closed.flow().start({ mode: 'exact_received' });
    vi.mocked(closed.adapter.sendTransfer).mockImplementation(() => new Promise(() => undefined));
    void closed.flow().send();
    await tick();
    unmount();
    // Its lock went with it
    vi.stubGlobal('navigator', { locks: browserLocks() });

    const next = setup({ handOverStorage, withdraw: vi.fn() });
    await next.flow().start({ mode: 'exact_received' });
    expect(next.flow()).toMatchObject({ step: 'confirm', back: null, problem: null });
    await next.flow().send();
    expect(next.adapter.sendTransfer).not.toHaveBeenCalled();
    expect(next.flow()).toMatchObject({ step: 'confirm', problem: 'askedBefore', sending: false });
    // They looked: the second press sends it
    await next.flow().send();
    expect(next.adapter.sendTransfer).toHaveBeenCalledOnce();
    // The first request may be open in the wallet still: confirmed there too, it pays the buyer twice
    expect(next.flow()).toMatchObject({ step: 'confirming', otherRequest: true });
    expect(JSON.parse(kept.get('quasar-sdk:refundRequests') ?? '[]')).toHaveLength(1);
    next.store.getState().reset();
  });

  describe('with the tabs of one browser, whose locks go when a tab is put away', () => {
    const browser = () => {
      const kept = new Map<string, string>();
      const handOverStorage = {
        getItem: (key: string) => kept.get(key) ?? null,
        setItem: (key: string, value: string) => void kept.set(key, value),
        removeItem: (key: string) => void kept.delete(key),
      };
      const requests = () => JSON.parse(kept.get('quasar-sdk:refundRequests') ?? '[]') as { id: string }[];
      // A tab whose wallet was asked: `answer` is what the wallet says later
      const asked = async (press = 1) => {
        const context = setup({ handOverStorage });
        await context.flow().start({ mode: 'exact_received' });
        let answer: (hash: string) => void = () => undefined;
        vi.mocked(context.adapter.sendTransfer).mockImplementation(() => new Promise((resolve) => (answer = resolve)));
        for (let count = 1; count < press; count++) await context.flow().send();
        const sending = context.flow().send();
        await tick();
        expect(context.adapter.sendTransfer).toHaveBeenCalledOnce();
        unmount();
        vi.stubGlobal('navigator', { locks: browserLocks() });
        return { ...context, answer: (hash: string) => answer(hash), sending };
      };
      return { handOverStorage, requests, asked };
    };

    // A phone brings the tab back from the background with the answer of the wallet
    it('hands over a hash the wallet gives after all, and no other tab asks its wallet then', async () => {
      wallet = merchantWallet();
      const { handOverStorage, requests, asked } = browser();
      const away = await asked();
      const next = setup({ handOverStorage });
      await next.flow().start({ mode: 'exact_received' });
      await next.flow().send();
      expect(next.flow().problem).toBe('askedBefore');

      away.answer('0xlate');
      await away.sending;
      expect(away.submit).toHaveBeenCalledWith('rf_1', { txHash: '0xlate', from: MERCHANT });
      expect(requests()).toEqual([]);
      next.get.mockResolvedValue({ ...(refund as object), status: 'submitted', txHash: '0xlate' } as never);
      await next.flow().send();
      expect(next.adapter.sendTransfer).not.toHaveBeenCalled();
      expect(next.flow()).toMatchObject({ step: 'confirming', txKey: '0xlate' });
      away.store.getState().reset();
      next.store.getState().reset();
    });

    it('has a third tab look into the wallet again after the second one asked it knowingly', async () => {
      wallet = merchantWallet();
      const { handOverStorage, requests, asked } = browser();
      await asked();
      await asked(2);
      expect(requests()).toHaveLength(2);
      const third = setup({ handOverStorage });
      await third.flow().start({ mode: 'exact_received' });
      await third.flow().send();
      expect(third.adapter.sendTransfer).not.toHaveBeenCalled();
      expect(third.flow().problem).toBe('askedBefore');
      third.store.getState().reset();
    });

    // Taken back on the page of its invoice, the refund ended, and its request stood in the wallet still: confirmed there
    // after the next refund went out, it paid the buyer twice
    it('has the merchant look into the wallet before the refund asked for in place of one taken back', async () => {
      wallet = merchantWallet();
      const { handOverStorage, requests, asked } = browser();
      await asked();
      const open = setup({ handOverStorage });
      await open.flow().start({ mode: 'exact_received' });
      open.get.mockResolvedValue({ ...(refund as object), status: 'withdrawn' } as never);
      await open.flow().send();
      expect(open.adapter.sendTransfer).not.toHaveBeenCalled();
      expect(open.flow().step).toBe('failed');
      expect(requests()).toHaveLength(1);
      unmount();

      const next = setup({ handOverStorage });
      next.request.mockResolvedValueOnce({ refund: { ...(refund as object), id: 'rf_2' } as never, instructions });
      next.get.mockResolvedValue({ ...(refund as object), id: 'rf_2' } as never);
      await next.flow().start({ mode: 'exact_received' });
      await next.flow().send();
      expect(next.adapter.sendTransfer).not.toHaveBeenCalled();
      expect(next.flow().problem).toBe('askedBefore');
      await next.flow().send();
      expect(next.adapter.sendTransfer).toHaveBeenCalledOnce();
      next.store.getState().reset();
    });
  });

  // The browser that asked was the only one to know: from another computer the refund was sent again without a word
  describe('with a Quasar that is told of each request to a wallet', () => {
    const quasar = () => {
      const open = new Map<string, string>();
      const seenBy = (refundId: string) =>
        [...open]
          .filter(([, of]) => of === refundId)
          .map(([id]) => ({ id, at: '2026-12-25T10:00:00.000Z', actor: 'u' }));
      const read = (extra: object = {}) =>
        ({
          ...(refund as object),
          askedInWallet: seenBy('rf_1'),
          amountToSend: instructions.amount,
          ...extra,
        }) as never;
      const refused = (code: string, status: number, details?: object) =>
        Object.assign(new Error(code), { code, status, details });
      return {
        open,
        refused,
        askWallet: vi.fn<NonNullable<RefundStoreOptions['askWallet']>>(async (refundId, { id, seen }) => {
          const strange = seenBy(refundId).filter((asked) => asked.id !== id && !seen.includes(asked.id));
          if (strange.length > 0) {
            throw refused('refund_asked_before', 409, { requests: strange.map((asked) => ({ ...asked, refundId })) });
          }
          open.set(id, refundId);
          return read();
        }),
        walletAnswered: vi.fn(async (_refundId: string, id: string) => {
          open.delete(id);
          return read();
        }),
        submit: vi.fn<RefundStoreOptions['submit']>(async (_refundId, { requestId, txHash }) => {
          if (requestId) open.delete(requestId);
          return read({ status: 'submitted', txHash });
        }),
      };
    };
    // Each in a browser of its own
    const opened = async (of: ReturnType<typeof quasar>, more: Parameters<typeof setup>[0] = {}) => {
      const context = setup({ ...of, ...more });
      await context.flow().start({ mode: 'exact_received' });
      return context;
    };

    it('asks it right before the wallet, with the network switched, and reads the refund no other time', async () => {
      const of = quasar();
      wallet = merchantWallet('eip155:1');
      const { adapter, store, flow, get } = await opened(of);
      const order: string[] = [];
      vi.mocked(adapter.switchChain!).mockImplementation(async () => void order.push('network'));
      vi.mocked(adapter.sendTransfer).mockImplementation(async () => {
        order.push('wallet');
        return '0xrefund';
      });
      const { askWallet } = of;
      const answer = askWallet.getMockImplementation()!;
      askWallet.mockImplementation(async (...args) => {
        order.push('Quasar');
        return answer(...args);
      });
      await flow().send();
      expect(order).toEqual(['network', 'Quasar', 'wallet']);
      expect(get).not.toHaveBeenCalled();
      const [[refundId, request]] = askWallet.mock.calls;
      expect([refundId, request]).toEqual(['rf_1', { id: request.id, seen: [], amount: '15890000', from: MERCHANT }]);
      expect(of.submit).toHaveBeenCalledWith('rf_1', { txHash: '0xrefund', from: MERCHANT, requestId: request.id });
      expect(flow()).toMatchObject({ step: 'confirming', otherRequest: false });
      expect(of.walletAnswered).not.toHaveBeenCalled();
      store.getState().reset();
    });

    // Another tab sent the refund meanwhile, and the merchant left this page with its wallet on another network
    it('reads nothing on for a page that is gone before its wallet is asked', async () => {
      vi.useFakeTimers();
      try {
        const of = quasar();
        wallet = merchantWallet('eip155:1');
        const { adapter, store, flow } = await opened(of);
        let switched = () => {};
        vi.mocked(adapter.switchChain!).mockImplementation(() => new Promise((resolve) => (switched = resolve)));
        of.askWallet.mockResolvedValue({ ...(refund as object), status: 'submitted', txHash: '0xother' } as never);
        const pressed = flow().send();
        await vi.advanceTimersByTimeAsync(0);
        unmount();
        switched();
        await pressed;
        expect(adapter.sendTransfer).not.toHaveBeenCalled();
        expect(store.getState().phase).toBe('confirming');
        expect(vi.getTimerCount()).toBe(0);
        store.getState().reset();
      } finally {
        vi.useRealTimers();
      }
    });

    it('leaves no request behind when the merchant declines the network', async () => {
      const of = quasar();
      wallet = merchantWallet('eip155:1');
      const { adapter, flow } = await opened(of);
      vi.mocked(adapter.switchChain!).mockRejectedValueOnce(Object.assign(new Error('No'), { code: 4001 }));
      await flow().send();
      expect(flow().problem).toBe('declined');
      expect(of.askWallet).not.toHaveBeenCalled();
    });

    it('has a merchant at another computer look into the wallet first, and says to refuse the other request', async () => {
      const of = quasar();
      wallet = merchantWallet();
      const phone = await opened(of);
      vi.mocked(phone.adapter.sendTransfer).mockImplementation(() => new Promise(() => undefined));
      void phone.flow().send();
      await tick();
      const [first] = of.open.keys();
      unmount();
      vi.stubGlobal('navigator', { locks: browserLocks() });

      const next = await opened(of, { withdraw: vi.fn() });
      expect(next.flow().back).not.toBeNull();
      await next.flow().send();
      expect(next.adapter.sendTransfer).not.toHaveBeenCalled();
      // Nor is a refund taken back that the wallet may send yet
      expect(next.flow()).toMatchObject({ step: 'confirm', problem: 'askedBefore', sending: false, back: null });
      await next.flow().send();
      expect(of.askWallet.mock.lastCall?.[1].seen).toEqual([first]);
      expect(next.adapter.sendTransfer).toHaveBeenCalledOnce();
      expect(next.flow()).toMatchObject({ step: 'confirming', otherRequest: true });
      next.store.getState().reset();
    });

    // An invoice refunded in two parts: the second one waits in the wallet of a colleague, where it belongs
    it.each([
      ['requested', false],
      ['withdrawn', true],
      [undefined, true],
    ] as const)('says to refuse the request of another refund that is %s: %s', async (refundStatus, said) => {
      const of = quasar();
      wallet = merchantWallet();
      const { store, flow } = await opened(of);
      const requests = [{ id: 'askother', refundId: 'rf_2', refundStatus }];
      of.askWallet.mockRejectedValueOnce(of.refused('refund_asked_before', 409, { requests }));
      await flow().send();
      expect(flow().problem).toBe('askedBefore');
      await flow().send();
      expect(flow()).toMatchObject({ step: 'confirming', otherRequest: said });
      store.getState().reset();
    });

    // The money had left, Quasar had found the transfer, and one more press sent it again
    describe('that found on the network what a wallet sent before', () => {
      const FOUND = { txHash: '0xfound', from: '0x5a1e000000000000000000000000000000000b0b' };
      /** A refund whose first press found the transfer of an earlier request, of the refund `refundId`. */
      const found = async (refundId = 'rf_1', more: Parameters<typeof opened>[1] = {}, request: object = FOUND) => {
        const of = quasar();
        wallet = merchantWallet();
        const asked = { id: 'askother', refundId, refundStatus: 'requested', ...request };
        const refuse = of.refused('refund_asked_before', 409, { requests: [asked] });
        const { askWallet } = of;
        const answer = askWallet.getMockImplementation()!;
        // As the engine does: refused while the window does not say that it knows of the request
        askWallet.mockImplementation(async (id, params) => {
          if (!params.seen.includes('askother')) throw refuse;
          return answer(id, params);
        });
        const context = { of, ...(await opened(of, more)) };
        expect(context.flow()).toMatchObject({ foundTxKey: null, foundFrom: null, recordFound: null });
        await context.flow().send();
        return context;
      };

      it('shows it, and asks no wallet however often the refund is sent', async () => {
        const { adapter, flow } = await found();
        for (let press = 0; press < 3; press++) {
          expect(flow()).toMatchObject({
            step: 'confirm',
            problem: 'askedBefore',
            foundTxKey: '0xfound',
            foundFrom: FOUND.from,
          });
          await flow().send();
        }
        expect(adapter.sendTransfer).not.toHaveBeenCalled();
      });

      it('reads nothing on for a page that is gone as Quasar takes it for another refund', async () => {
        vi.useFakeTimers();
        try {
          const { of, store, flow, get } = await found('rf_2');
          let take = () => {};
          of.submit.mockImplementationOnce(
            () => new Promise((resolve) => (take = () => resolve({ ...(refund as object), id: 'rf_2' } as never))),
          );
          get.mockResolvedValue({ ...(refund as object), status: 'submitted', txHash: '0xother' } as never);
          const pressed = flow().recordFound!();
          await vi.advanceTimersByTimeAsync(0);
          unmount();
          take();
          await pressed;
          expect(store.getState().phase).toBe('confirming');
          expect(vi.getTimerCount()).toBe(0);
          store.getState().reset();
        } finally {
          vi.useRealTimers();
        }
      });

      it('goes on saying so in a window that was closed and opened again, and without a wallet', async () => {
        const { adapter, flow } = await found();
        unmount();
        wallet = null;
        expect(flow()).toMatchObject({ step: 'connect', problem: null, foundTxKey: '0xfound' });
        wallet = merchantWallet();
        await flow().send();
        expect(flow()).toMatchObject({ step: 'confirm', foundTxKey: '0xfound' });
        expect(adapter.sendTransfer).not.toHaveBeenCalled();
      });

      it('records it in one press, as the answer to that request and from the wallet it left', async () => {
        const { of, adapter, store, flow } = await found();
        await flow().recordFound!();
        expect(of.submit.mock.calls).toEqual([['rf_1', { ...FOUND, requestId: 'askother' }]]);
        expect(flow()).toMatchObject({
          step: 'confirming',
          txKey: '0xfound',
          foundTxKey: null,
          recordFound: null,
          problem: null,
        });
        expect(adapter.sendTransfer).not.toHaveBeenCalled();
        store.getState().reset();
      });

      it('sends the refund once the merchant says that it was another payment', async () => {
        const { of, adapter, store, flow } = await found();
        flow().dismissFound();
        expect(flow()).toMatchObject({ foundTxKey: null, recordFound: null });
        await flow().send();
        // Quasar would go on finding it, and minutes later say that the buyer was paid twice
        const [[, first], [, last]] = of.askWallet.mock.calls;
        expect(first).not.toHaveProperty('dismissed');
        expect(last).toMatchObject({ seen: ['askother'], dismissed: ['0xfound'] });
        expect(adapter.sendTransfer).toHaveBeenCalledOnce();
        expect(of.submit).toHaveBeenCalledOnce();
        store.getState().reset();
      });

      it('shows the next transfer of the same request, and tells Quasar of both once they were other payments', async () => {
        const { of, adapter, store, flow } = await found();
        flow().dismissFound();
        const next = { id: 'askother', refundId: 'rf_1', refundStatus: 'requested', ...FOUND, txHash: '0xnext' };
        of.askWallet.mockRejectedValueOnce(of.refused('refund_asked_before', 409, { requests: [next] }));
        await flow().send();
        expect(flow()).toMatchObject({ step: 'confirm', problem: 'askedBefore', foundTxKey: '0xnext' });
        expect(adapter.sendTransfer).not.toHaveBeenCalled();
        flow().dismissFound();
        await flow().send();
        expect(of.askWallet.mock.lastCall?.[1].dismissed).toEqual(['0xfound', '0xnext']);
        expect(adapter.sendTransfer).toHaveBeenCalledOnce();
        store.getState().reset();
      });

      // The merchant was told of the request alone, and looked into the wallet while it sent the refund
      it('shows the transfer that came since the merchant was told of its request', async () => {
        const of = quasar();
        wallet = merchantWallet();
        const { adapter, store, flow } = await opened(of);
        const asked = { id: 'askother', refundId: 'rf_1', refundStatus: 'requested' };
        of.askWallet.mockRejectedValueOnce(of.refused('refund_asked_before', 409, { requests: [asked] }));
        await flow().send();
        expect(flow()).toMatchObject({ problem: 'askedBefore', foundTxKey: null });
        const sent = { ...asked, ...FOUND };
        of.askWallet.mockRejectedValueOnce(of.refused('refund_asked_before', 409, { requests: [sent] }));
        await flow().send();
        expect(of.askWallet.mock.lastCall?.[1].seen).toEqual(['askother']);
        expect(flow()).toMatchObject({ problem: 'askedBefore', foundTxKey: '0xfound', foundFrom: FOUND.from });
        await flow().send();
        expect(adapter.sendTransfer).not.toHaveBeenCalled();
        store.getState().reset();
      });

      // The same store shows one invoice after another, and the transfer may be just the refund of the next one
      it('says of the refund of another invoice nothing that was said of this one', async () => {
        const { of, store, flow } = await found();
        flow().dismissFound();
        store
          .getState()
          .resume({ ...(refund as object), id: 'rf_9', invoiceId: 'inv_9' } as never, instructions as never);
        await flow().send();
        expect(of.askWallet.mock.lastCall?.[0]).toBe('rf_9');
        expect(of.askWallet.mock.lastCall?.[1]).not.toHaveProperty('dismissed');
        store.getState().reset();
      });

      // An invoice refunded in parts, or a refund that was taken back: its money is not this refund's
      it('records that of another refund for the one it was sent for, and reads this one again', async () => {
        const { of, adapter, store, flow, get } = await found('rf_2');
        get.mockResolvedValue({ ...(refund as object), askedInWallet: [] } as never);
        of.submit.mockResolvedValueOnce({
          ...(refund as object),
          id: 'rf_2',
          status: 'submitted',
          txHash: '0xfound',
          askedInWallet: [],
        } as never);
        await flow().recordFound!();
        expect(of.submit.mock.calls).toEqual([['rf_2', { ...FOUND, requestId: 'askother' }]]);
        expect(get).toHaveBeenCalledWith('rf_1');
        // This one still waits: it is another part of the invoice
        expect(flow()).toMatchObject({ step: 'confirm', txKey: null, foundTxKey: null, problem: null });
        expect(adapter.sendTransfer).not.toHaveBeenCalled();
        store.getState().reset();
      });

      // Quasar refuses it for the one taken back, and gives it to the one that was asked for in its place
      it('goes on with the refund it paid in the place of one that was taken back', async () => {
        const { of, adapter, store, flow, get } = await found('rf_2');
        of.submit.mockRejectedValueOnce(of.refused('refund_not_submittable', 409));
        get.mockResolvedValue({
          ...(refund as object),
          status: 'submitted',
          txHash: '0xfound',
          askedInWallet: [],
        } as never);
        await flow().recordFound!();
        expect(flow()).toMatchObject({ step: 'confirming', txKey: '0xfound', refusedTxKey: null, problem: null });
        expect(adapter.sendTransfer).not.toHaveBeenCalled();
        store.getState().reset();
      });

      it.each(['rf_1', 'rf_2'])('says that the money left where Quasar does not take it for %s', async (refundId) => {
        const { of, adapter, flow, get } = await found(refundId);
        const askedInWallet =
          refundId === 'rf_1' ? [{ id: 'askother', at: '2026-12-25T10:00:00.000Z', actor: 'u' }] : [];
        get.mockResolvedValue({ ...(refund as object), askedInWallet } as never);
        of.submit.mockRejectedValueOnce(of.refused('transaction_already_used', 409));
        await flow().recordFound!();
        expect(flow()).toMatchObject({ step: 'confirm', refusedTxKey: '0xfound' });
        expect(adapter.sendTransfer).not.toHaveBeenCalled();
      });

      it('keeps it while Quasar does not answer', async () => {
        const { of, adapter, flow, get } = await found('rf_2');
        of.submit.mockRejectedValueOnce(new Error('Failed to fetch'));
        get.mockRejectedValueOnce(new Error('Failed to fetch'));
        await flow().recordFound!();
        expect(flow()).toMatchObject({ problem: 'unreachable', refusedTxKey: null, foundTxKey: '0xfound' });
        await flow().send();
        expect(adapter.sendTransfer).not.toHaveBeenCalled();
      });

      it('hands it over again after the connection broke, still without a wallet', async () => {
        const { of, adapter, store, flow } = await found();
        of.submit.mockRejectedValueOnce(new Error('Failed to fetch'));
        await soon(() => flow().recordFound!());
        // As with a transaction this wallet sent: there is one thing to do, and it sends no money
        expect(flow()).toMatchObject({ step: 'confirm', txKey: '0xfound', foundTxKey: null, refusedTxKey: null });
        await flow().send();
        expect(of.submit.mock.calls.map(([id, sent]) => [id, sent.txHash, sent.from])).toEqual([
          ['rf_1', '0xfound', FOUND.from],
          ['rf_1', '0xfound', FOUND.from],
        ]);
        expect(flow().step).toBe('confirming');
        expect(adapter.sendTransfer).not.toHaveBeenCalled();
        store.getState().reset();
      });

      // Its card would show the wallet connected now, which may have sent nothing
      it('does not record it while Quasar does not say which wallet it left', async () => {
        const { adapter, flow } = await found('rf_1', {}, { txHash: '0xfound' });
        expect(flow()).toMatchObject({ foundTxKey: '0xfound', foundFrom: null, recordFound: null });
        await flow().send();
        expect(adapter.sendTransfer).not.toHaveBeenCalled();
      });

      it('keeps no address of a wallet in the browser', async () => {
        const saved = new Map<string, string>();
        const handOverStorage = {
          getItem: (key: string) => saved.get(key) ?? null,
          setItem: (key: string, value: string) => void saved.set(key, value),
          removeItem: (key: string) => void saved.delete(key),
        };
        const { of, flow, store } = await found('rf_1', { handOverStorage } as never);
        expect(flow().foundFrom).toBe(FOUND.from);
        const nothingKept = () => expect([...saved.values()].join('\n')).not.toMatch(/0x5a1e|0xfound/i);
        nothingKept();
        of.submit.mockRejectedValueOnce(new Error('Failed to fetch'));
        await soon(() => flow().recordFound!());
        nothingKept();
        await flow().send();
        expect(flow().step).toBe('confirming');
        nothingKept();
        store.getState().reset();
      });
    });

    describe('of a request the refund came with, as from the card of its invoice', () => {
      const request = { id: 'askfirst', refundId: 'rf_1' };
      const continued = async (of: ReturnType<typeof quasar>) => {
        const context = setup(of);
        const askedInWallet = [{ id: request.id, at: '2026-12-25T10:00:00.000Z', actor: 'u' }];
        context.store.getState().resume({ ...(refund as object), askedInWallet } as never, instructions as never);
        context.flow();
        await tick();
        return context;
      };

      // Told by the window itself, the merchant never learnt that the money had left: Quasar looks at the network as it is asked
      it('shows the transaction found for it before the wallet is asked again', async () => {
        const of = quasar();
        wallet = merchantWallet();
        const { adapter, store, flow } = await continued(of);
        const requests = [{ ...request, txHash: '0xfound', from: MERCHANT }];
        of.askWallet.mockRejectedValueOnce(of.refused('refund_asked_before', 409, { requests }));
        await flow().send();
        expect(of.askWallet.mock.lastCall?.[1].seen).toEqual([]);
        expect(flow()).toMatchObject({ problem: 'askedBefore', foundTxKey: '0xfound' });
        await flow().send();
        expect(adapter.sendTransfer).not.toHaveBeenCalled();
        store.getState().reset();
      });

      it('has nobody look into the wallet once it was answered', async () => {
        const of = quasar();
        wallet = merchantWallet();
        const { adapter, store, flow } = await continued(of);
        await flow().send();
        expect(adapter.sendTransfer).toHaveBeenCalledOnce();
        expect(flow().step).toBe('confirming');
        store.getState().reset();
      });

      it('still says so where Quasar went back to a release without such requests', async () => {
        const of = quasar();
        wallet = merchantWallet();
        const { adapter, store, flow } = await continued(of);
        of.askWallet.mockRejectedValue(of.refused('not_found', 404));
        await flow().send();
        expect(flow().problem).toBe('askedBefore');
        expect(adapter.sendTransfer).not.toHaveBeenCalled();
        // Told once, the merchant sends it with the next press
        await flow().send();
        expect(adapter.sendTransfer).toHaveBeenCalledOnce();
        store.getState().reset();
      });
    });

    // Made by an earlier release of the window, which told nobody
    it('has the merchant look into the wallet for a request this browser alone knows of', async () => {
      const kept = { id: 'mfa1b2c3', refundId: 'rf_1', invoiceId: 'inv_1', at: Date.now() };
      const entries = new Map([['quasar-sdk:refundRequests', JSON.stringify([kept])]]);
      const handOverStorage = {
        getItem: (key: string) => entries.get(key) ?? null,
        setItem: (key: string, value: string) => void entries.set(key, value),
        removeItem: (key: string) => void entries.delete(key),
      };
      const of = quasar();
      wallet = merchantWallet();
      const { adapter, store, flow } = await opened(of, { handOverStorage });
      await flow().send();
      expect(flow().problem).toBe('askedBefore');
      expect(adapter.sendTransfer).not.toHaveBeenCalled();
      await flow().send();
      expect(adapter.sendTransfer).toHaveBeenCalledOnce();
      store.getState().reset();
    });

    it('tells Quasar that the wallet declined, and not of a wallet that failed without a reason', async () => {
      const of = quasar();
      wallet = merchantWallet();
      const { adapter, flow } = await opened(of);
      vi.mocked(adapter.sendTransfer).mockRejectedValueOnce(Object.assign(new Error('No'), { code: 4001 }));
      await flow().send();
      expect(flow().problem).toBe('declined');
      expect(of.open.size).toBe(0);

      vi.mocked(adapter.sendTransfer).mockRejectedValueOnce(new Error('Failed to fetch'));
      await flow().send();
      expect(flow().problem).toBe('askedBefore');
      const [unanswered] = of.open.keys();
      // Another request, not that one again: the wallet may have it still
      await flow().send();
      expect(of.askWallet.mock.lastCall?.[1]).toMatchObject({ seen: [unanswered] });
      expect(of.askWallet.mock.lastCall?.[1].id).not.toBe(unanswered);
      expect(flow().step).toBe('confirming');
    });

    it('asks the wallet nothing while Quasar does not answer, and asks Quasar the same at the next press', async () => {
      const of = quasar();
      // The network is switched by then: its step does not stay
      wallet = merchantWallet('eip155:1');
      const { adapter, store, flow } = await opened(of);
      of.askWallet.mockRejectedValueOnce(new Error('No network'));
      await flow().send();
      expect(adapter.sendTransfer).not.toHaveBeenCalled();
      expect(flow()).toMatchObject({ step: 'confirm', problem: 'unreachable', sending: false });
      await flow().send();
      expect(adapter.sendTransfer).toHaveBeenCalledOnce();
      const [first, second] = of.askWallet.mock.calls.map(([, { id }]) => id);
      expect(second).toBe(first);
      store.getState().reset();
    });

    it('says what Quasar refuses in the words for it, not that it does not answer', async () => {
      const of = quasar();
      wallet = merchantWallet();
      const { adapter, flow } = await opened(of);
      for (const code of ['refund_from_buyer', 'refund_operation_open']) {
        of.askWallet.mockRejectedValueOnce(of.refused(code, 409));
        await flow().send();
        expect(flow()).toMatchObject({ step: 'confirm', problem: null, error: { code } });
      }
      expect(adapter.sendTransfer).not.toHaveBeenCalled();
    });

    it('shows a refund priced again, and what became of one that waits no more', async () => {
      const of = quasar();
      wallet = merchantWallet();
      const { adapter, flow } = await opened(of);
      const now = { ...(refund as object), amountToSend: '15000000' };
      of.askWallet.mockRejectedValueOnce(of.refused('refund_repriced', 409, { refund: now }));
      await flow().send();
      expect(flow()).toMatchObject({ step: 'confirm', problem: null, error: { code: 'refund_repriced' } });
      expect(flow().amount).toBe('15.00 USDC');
      of.askWallet.mockRejectedValueOnce(
        of.refused('refund_not_waiting', 409, { refund: { ...(refund as object), status: 'withdrawn' } }),
      );
      await flow().send();
      expect(flow().step).toBe('failed');
      expect(adapter.sendTransfer).not.toHaveBeenCalled();
    });

    it('asks no wallet once the merchant closed the wait for Quasar, and tells it so', async () => {
      const of = quasar();
      wallet = merchantWallet();
      const { adapter, flow } = await opened(of);
      const answer = of.askWallet.getMockImplementation()!;
      let answers: () => void = () => undefined;
      of.askWallet.mockImplementationOnce(async (...args) => {
        await new Promise<void>((resolve) => (answers = resolve));
        return answer(...args);
      });
      const sending = flow().send();
      await tick();
      expect(flow()).toMatchObject({ step: 'confirm', sending: true });
      flow().dismiss();
      answers();
      await sending;
      expect(adapter.sendTransfer).not.toHaveBeenCalled();
      expect(of.open.size).toBe(0);
      expect(flow()).toMatchObject({ step: 'confirm', sending: false, problem: null });
    });

    it('goes on as before where Quasar does not know of such requests yet', async () => {
      const of = quasar();
      of.askWallet.mockRejectedValue(of.refused('not_found', 404));
      wallet = merchantWallet();
      const { adapter, store, flow, get, submit } = await opened(of);
      await flow().send();
      expect(get).toHaveBeenCalledOnce();
      expect(adapter.sendTransfer).toHaveBeenCalledOnce();
      expect(submit).toHaveBeenCalledWith('rf_1', { txHash: '0xrefund', from: MERCHANT });
      store.getState().reset();
    });
  });

  it('asks for two refunds in two tabs: one does not wait for the other', async () => {
    wallet = merchantWallet();
    const first = setup();
    await first.flow().start({ mode: 'exact_received' });
    vi.mocked(first.adapter.sendTransfer).mockImplementation(() => new Promise(() => undefined));
    void first.flow().send();
    await tick();
    unmount();
    const second = setup();
    second.request.mockResolvedValueOnce({ refund: { ...(refund as object), id: 'rf_2' } as never, instructions });
    second.get.mockResolvedValue({ ...(refund as object), id: 'rf_2' } as never);
    await second.flow().start({ mode: 'exact_received' });
    await second.flow().send();
    expect(second.adapter.sendTransfer).toHaveBeenCalledOnce();
    second.store.getState().reset();
  });

  // A wallet that lost its request never answers: ten minutes later the merchant sends the refund all the same
  it('holds the refund for other tabs no longer than a lost request holds it here', async () => {
    wallet = merchantWallet();
    vi.useFakeTimers();
    try {
      const { adapter, flow, store } = setup();
      await flow().start({ mode: 'exact_received' });
      vi.mocked(adapter.sendTransfer).mockImplementationOnce(() => new Promise(() => undefined));
      void flow().send();
      await vi.advanceTimersByTimeAsync(OPEN_REQUEST_MS - 1);
      await flow().send();
      expect(adapter.sendTransfer).toHaveBeenCalledOnce();
      await vi.advanceTimersByTimeAsync(1);
      // It may stand open in the wallet all the same: they look there first
      await flow().send();
      expect(adapter.sendTransfer).toHaveBeenCalledOnce();
      expect(flow().problem).toBe('askedBefore');
      await flow().send();
      expect(adapter.sendTransfer).toHaveBeenCalledTimes(2);
      store.getState().reset();
    } finally {
      vi.useRealTimers();
    }
  });

  // "The wallet did not send the refund. Try again" was said of a failure without a reason too: a wallet that lost its
  // network may have sent it all the same, and the next press sent it twice
  describe('when the wallet fails', () => {
    const failing = async (error: unknown) => {
      wallet = merchantWallet();
      const context = setup();
      vi.mocked(context.adapter.sendTransfer).mockRejectedValueOnce(error);
      await context.flow().start({ mode: 'exact_received' });
      await context.flow().send();
      return context;
    };

    it.each([
      ['it gave no reason', new Error('Failed to fetch')],
      ['it sent and nobody saw what came of it', new PaymentWalletError('sentUnconfirmed', 'Not confirmed yet')],
    ])('has the merchant look into it where %s, and sends the refund at the next press', async (_name, error) => {
      const { adapter, flow, store } = await failing(error);
      expect(flow()).toMatchObject({ step: 'confirm', problem: 'askedBefore', sending: false });
      expect(store.getState().unansweredRequests()).toHaveLength(1);
      await flow().send();
      expect(adapter.sendTransfer).toHaveBeenCalledTimes(2);
      store.getState().reset();
    });

    it.each([
      ['it may not ask the merchant', Object.assign(new Error('Not authorized'), { code: 4100 }), 'failed'],
      ['it has another request open', Object.assign(new Error('Pending'), { code: -32002 }), 'stillInWallet'],
      ['the adapter says so', new PaymentWalletError('failed', 'It expired in the wallet'), 'failed'],
    ])('says that nothing was sent where %s', async (_name, error, problem) => {
      const { flow, store } = await failing(error);
      expect(flow()).toMatchObject({ step: 'confirm', problem });
      expect(store.getState().unansweredRequests()).toEqual([]);
    });

    it('says so at the next press where the merchant had stopped waiting for it', async () => {
      wallet = merchantWallet();
      const { adapter, flow, store } = setup();
      let fail: () => void = () => undefined;
      vi.mocked(adapter.sendTransfer).mockImplementationOnce(
        () => new Promise((_, reject) => (fail = () => reject(new Error('Failed to fetch')))),
      );
      await flow().start({ mode: 'exact_received' });
      const asked = flow().send();
      await tick();
      flow().dismiss();
      fail();
      await asked;
      await flow().send();
      expect(adapter.sendTransfer).toHaveBeenCalledOnce();
      expect(flow().problem).toBe('askedBefore');
      await flow().send();
      expect(adapter.sendTransfer).toHaveBeenCalledTimes(2);
      store.getState().reset();
    });
  });

  it.each([
    ['a page without https, or an old browser', undefined],
    ['a page in a sandbox', { request: () => Promise.reject(new DOMException('No locks here', 'SecurityError')) }],
  ])('sends the refund where a browser gives no locks: %s', async (_page, locks) => {
    vi.stubGlobal('navigator', { locks });
    wallet = merchantWallet();
    const { adapter, flow, store } = setup();
    await flow().start({ mode: 'exact_received' });
    await flow().send();
    expect(adapter.sendTransfer).toHaveBeenCalledOnce();
    store.getState().reset();
  });

  // Asked for, a refund keeps its amount: a merchant who saw a wrong one could only send it or leave the window
  describe('goes back to what to refund', () => {
    const takesBack = () => vi.fn(async () => ({ ...(refund as object), status: 'withdrawn' }) as never);

    it('by taking back a refund that nobody sent, with a wallet and without one', async () => {
      for (const connected of [null, merchantWallet()]) {
        wallet = connected;
        const withdraw = takesBack();
        const { flow } = setup({ withdraw });
        await flow().start({ amount: '15.89' });
        expect(flow().step).toBe(connected ? 'confirm' : 'connect');
        await flow().back?.();
        expect(withdraw).toHaveBeenCalledExactlyOnceWith('rf_1');
        expect(flow()).toMatchObject({ step: 'amount', refund: null, error: null, back: null });
        unmount();
      }
    });

    it('from a refund whose wallet declined it or holds too little, and forgets that', async () => {
      const { adapter, flow } = setup({ withdraw: takesBack(), balance: 1n });
      wallet = merchantWallet();
      await flow().start({ amount: '15.89' });
      flow();
      await tick();
      await flow().send();
      expect(flow().problem).toBe('notEnough');
      await flow().back?.();
      expect(flow().step).toBe('amount');
      expect(adapter.sendTransfer).not.toHaveBeenCalled();
      await flow().start({ amount: '4.00' });
      expect(flow()).toMatchObject({ step: 'confirm', problem: null });
    });

    it('nowhere without the call of the app, or where the window did not ask what to refund', async () => {
      wallet = merchantWallet();
      const without = setup();
      await without.flow().start({ amount: '15.89' });
      expect(without.flow()).toMatchObject({ step: 'confirm', back: null });
      unmount();

      // The app worked the refund out: the window has no step with the amount
      const params = { amount: '15.89' };
      const workedOut = setup({ withdraw: takesBack() });
      workedOut.flow({ params });
      await tick();
      expect(workedOut.flow({ params })).toMatchObject({ step: 'confirm', back: null });
      unmount();

      // Asked for with an amount, what came in too much and a transfer tied to no invoice would be a refund of the invoice
      for (const options of [{ mode: 'excess' }, { unmatchedTransfer: 'ut_1' }]) {
        const { flow } = setup({ withdraw: takesBack(), ...options });
        await flow().start({});
        expect(flow()).toMatchObject({ step: 'confirm', back: null });
        unmount();
      }
    });

    it('nowhere once the wallet sent it, or while the wallet may still send it', async () => {
      wallet = merchantWallet();
      const sent = setup({
        withdraw: takesBack(),
        submit: async () => {
          throw new Error('Quasar did not answer');
        },
      });
      await sent.flow().start({ amount: '15.89' });
      await soon(() => sent.flow().send());
      expect(sent.flow()).toMatchObject({ step: 'confirm', txKey: '0xrefund', back: null });
      sent.store.getState().reset();
      unmount();

      let answer: (hash: string) => void = () => undefined;
      const open = setup({ withdraw: takesBack() });
      vi.mocked(open.adapter.sendTransfer).mockImplementation(() => new Promise((resolve) => (answer = resolve)));
      await open.flow().start({ amount: '15.89' });
      const sending = open.flow().send();
      await tick();
      expect(open.flow()).toMatchObject({ step: 'wallet', back: null });
      open.flow().dismiss();
      expect(open.flow()).toMatchObject({ step: 'confirm', problem: 'stillInWallet', back: null });
      // Nor with another wallet connected: the first one still has the request
      wallet = { ...merchantWallet(), address: PAYER };
      expect(open.flow()).toMatchObject({ step: 'confirm', problem: null, back: null });
      wallet = merchantWallet();
      answer('0xrefund');
      await sending;
      open.store.getState().reset();
      unmount();

      // It says nothing of what became of the request
      const failed = setup({ withdraw: takesBack() });
      vi.mocked(failed.adapter.sendTransfer).mockRejectedValue(new Error('Something else'));
      await failed.flow().start({ amount: '15.89' });
      await failed.flow().send();
      expect(failed.flow()).toMatchObject({ step: 'confirm', problem: 'askedBefore', back: null });
      wallet = { ...merchantWallet(), address: PAYER };
      expect(failed.flow()).toMatchObject({ step: 'confirm', problem: null, back: null });
    });

    // The merchant may still confirm it there: taken back and asked for anew, the refund would go out twice
    it('nowhere while its request stays in the wallet, however long', async () => {
      wallet = merchantWallet();
      const { adapter, store, flow } = setup({ withdraw: takesBack() });
      await flow().start({ amount: '15.89' });
      vi.useFakeTimers();
      try {
        vi.mocked(adapter.sendTransfer).mockImplementation(() => new Promise(() => undefined));
        void flow().send();
        await vi.advanceTimersByTimeAsync(1_000);
        flow().dismiss();
        await vi.advanceTimersByTimeAsync(OPEN_REQUEST_MS);
        expect(flow()).toMatchObject({ step: 'confirm', sending: false, problem: 'stillInWallet', back: null });
      } finally {
        vi.useRealTimers();
        store.getState().reset();
      }
    });

    it('again once the wallet declined a request the merchant had stopped waiting for', async () => {
      wallet = merchantWallet();
      const { adapter, flow } = setup({ withdraw: takesBack() });
      let decline: () => void = () => undefined;
      vi.mocked(adapter.sendTransfer).mockImplementation(
        () => new Promise((_, reject) => (decline = () => reject(Object.assign(new Error('No'), { code: 4001 })))),
      );
      await flow().start({ amount: '15.89' });
      const asked = flow().send();
      await tick();
      flow().dismiss();
      expect(flow().back).toBeNull();
      decline();
      await asked;
      expect(flow()).toMatchObject({ step: 'confirm', problem: null, sending: false });
      expect(flow().back).not.toBeNull();
    });

    // An app may take the window off the page as it closes: the wallet may have sent the refund all the same
    it('nowhere once the window is opened anew after a request that said nothing of what became of it', async () => {
      wallet = merchantWallet();
      const { adapter, flow } = setup({ withdraw: takesBack() });
      vi.mocked(adapter.sendTransfer).mockRejectedValue(new Error('Something else'));
      await flow().start({ amount: '15.89' });
      await flow().send();
      expect(flow().back).toBeNull();
      unmount();
      expect(flow()).toMatchObject({ step: 'confirm', back: null });
    });

    // Taken back here while the merchant confirms it there, the refund would be asked for anew and go out twice
    it('takes back nothing the wallet of another tab is asked about', async () => {
      wallet = merchantWallet();
      const first = setup();
      await first.flow().start({ amount: '15.89' });
      vi.mocked(first.adapter.sendTransfer).mockImplementation(() => new Promise(() => undefined));
      void first.flow().send();
      await tick();
      unmount();
      const withdraw = takesBack();
      const second = setup({ withdraw });
      await second.flow().start({ amount: '15.89' });
      await second.flow().back?.();
      expect(withdraw).not.toHaveBeenCalled();
      expect(second.flow()).toMatchObject({ step: 'confirm', problem: 'stillInWallet', goingBack: false });
    });

    // The merchant looked into the wallet, saw the first one on its way and declined the second: the first is out all the same
    it('nowhere after a request that said nothing, though the next one was declined', async () => {
      wallet = merchantWallet();
      const { adapter, flow } = setup({ withdraw: takesBack() });
      vi.mocked(adapter.sendTransfer).mockRejectedValueOnce(new Error('Something else'));
      await flow().start({ amount: '15.89' });
      await flow().send();
      expect(flow().back).toBeNull();
      vi.mocked(adapter.sendTransfer).mockRejectedValueOnce(
        Object.assign(new Error('User rejected the request.'), { code: 4001 }),
      );
      await flow().send();
      expect(flow()).toMatchObject({ step: 'confirm', problem: 'declined', back: null });
    });

    it('takes back nothing a tab asked its wallet about and closed, since the window was drawn', async () => {
      wallet = merchantWallet();
      const kept = new Map<string, string>();
      const handOverStorage = {
        getItem: (key: string) => kept.get(key) ?? null,
        setItem: (key: string, value: string) => void kept.set(key, value),
        removeItem: (key: string) => void kept.delete(key),
      };
      const withdraw = takesBack();
      const { flow } = setup({ withdraw, handOverStorage });
      await flow().start({ amount: '15.89' });
      const { back } = flow();
      const closed = setup({ handOverStorage });
      await closed.store.getState().start('inv_1', {});
      closed.store.getState().walletAsked();
      await back?.();
      expect(withdraw).not.toHaveBeenCalled();
      expect(flow()).toMatchObject({ step: 'confirm', problem: 'askedBefore', back: null });
    });

    it('asks the wallet nothing meanwhile, and takes nothing back while the wallet is asked', async () => {
      wallet = merchantWallet();
      let end: () => void = () => undefined;
      const withdraw = vi.fn(
        () =>
          new Promise<never>(
            (resolve) => (end = () => resolve({ ...(refund as object), status: 'withdrawn' } as never)),
          ),
      );
      const { adapter, flow } = setup({ withdraw });
      await flow().start({ amount: '15.89' });
      const { back, send } = flow();
      const leaving = back?.();
      expect(flow()).toMatchObject({ goingBack: true, sending: false });
      await send();
      await back?.();
      expect(adapter.sendTransfer).not.toHaveBeenCalled();
      expect(withdraw).toHaveBeenCalledOnce();
      end();
      await leaving;
      expect(flow()).toMatchObject({ step: 'amount', goingBack: false });
    });

    it('stays, and says why, when Quasar does not take it back', async () => {
      wallet = merchantWallet();
      const { flow } = setup({ withdraw: vi.fn().mockRejectedValue(new Error('network')) });
      await flow().start({ amount: '15.89' });
      await flow().back?.();
      expect(flow()).toMatchObject({ step: 'confirm', error: { code: 'request_failed' }, goingBack: false });
      expect(flow().back).not.toBeNull();
    });
  });

  it('keeps asking Quasar only while the window lives, and goes on when it comes back', async () => {
    const { flow, store, get } = setup();
    wallet = merchantWallet();
    await flow().start({ mode: 'exact_received' });
    await flow().send();
    expect(store.getState().phase).toBe('confirming');
    vi.useFakeTimers();
    try {
      unmount();
      get.mockClear();
      await vi.advanceTimersByTimeAsync(180_000);
      expect(get).not.toHaveBeenCalled();
      flow();
      await vi.advanceTimersByTimeAsync(60_000);
      expect(get).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
      store.getState().reset();
    }
  });

  it('cannot send a refund whose payer Quasar does not know', async () => {
    const { adapter, flow } = setup({ to: null });
    wallet = merchantWallet();
    await flow().start({ mode: 'exact_received' });
    expect(flow()).toMatchObject({ transfer: null, problem: 'noRecipient' });
    await flow().send();
    expect(adapter.sendTransfer).not.toHaveBeenCalled();
  });

  it('describes the refund of an unmatched transfer as going back to the sender of the transfer', async () => {
    const { adapter, flow, store } = setup({ unmatchedTransfer: 'ut_1' });
    settings.pulsar = { injectExternalPendingTxs: vi.fn(async () => undefined) };
    adapter.pulsarTransaction = vi.fn((params) => ({ txKey: params.txKey, title: params.title }) as never);
    wallet = merchantWallet();
    await flow().start({ mode: 'exact_received' });
    await flow().send();
    expect(adapter.pulsarTransaction).toHaveBeenCalledWith(
      expect.objectContaining({ description: '15.89 USDC to the sender of the transfer' }),
    );
    store.getState().reset();
  });

  // Quasar prepares no refund to a contract on its own, nor to an address a special measure or the list of the app
  // names
  describe('where the refund goes, when Quasar asks for it first', () => {
    const POOL = '0x1111111111111111111111111111111111111111';
    const BUYER = '0x3333333333333333333333333333333333333333';
    const asks = () =>
      Object.assign(new Error('Say where it goes'), {
        code: 'refund_destination_required',
        status: 409,
        details: { sender: POOL, reason: 'sender_is_contract' },
      });

    it('is asked until the refund is asked for with the answer, which the refund keeps', async () => {
      const { request, flow, store } = setup();
      request.mockRejectedValueOnce(asks());
      await flow().start({ mode: 'exact_received' });
      expect(flow()).toMatchObject({ step: 'amount', askedWith: null });
      expect(flow().question).toMatchObject({ sender: POOL, params: { mode: 'exact_received' } });

      const answer = { mode: 'exact_received', to: BUYER } as const;
      await flow().start(answer);
      expect(flow()).toMatchObject({ step: 'connect', question: null, askedWith: answer });
      store.getState().reset();
    });

    it('is asked of the refund the app worked out, which the window asks for by itself', async () => {
      const { request, flow } = setup();
      request.mockRejectedValueOnce(asks());
      const params = { amount: '15.89' };
      flow({ params });
      await tick();
      expect(flow({ params }).question).toMatchObject({ sender: POOL, params });
      expect(flow({ params }).step).toBe('amount');
      expect(request).toHaveBeenCalledOnce();
    });

    it('is left without asking for anything', async () => {
      const { request, flow } = setup();
      request.mockRejectedValueOnce(asks());
      await flow().start({ mode: 'exact_received' });
      flow().dropQuestion();
      expect(flow()).toMatchObject({ step: 'amount', question: null, error: null });
      expect(request).toHaveBeenCalledOnce();
    });

    // One store may serve a list of invoices: answered there, the question of one would refund another
    it('is asked on the invoice it is about alone', async () => {
      const { request, flow } = setup();
      request.mockRejectedValueOnce(asks());
      await flow().start({ mode: 'exact_received' });
      expect(flow({ invoiceId: 'inv_2' }).question).toBeNull();
      expect(flow().question).not.toBeNull();
    });

    it('is told by the toast as the merchant named it, not as the payer', async () => {
      const { adapter, flow, store } = setup();
      settings.pulsar = { injectExternalPendingTxs: vi.fn(async () => undefined) };
      adapter.pulsarTransaction = vi.fn((params) => ({ txKey: params.txKey, title: params.title }) as never);
      wallet = merchantWallet();
      await flow().start({ mode: 'exact_received', to: BUYER });
      await flow().send();
      expect(adapter.pulsarTransaction).toHaveBeenLastCalledWith(
        expect.objectContaining({ description: '15.89 USDC to the address you named' }),
      );
      store.getState().reset();

      await flow().start({ mode: 'exact_received', confirmReasons: ['fincen:example'] });
      await flow().send();
      expect(adapter.pulsarTransaction).toHaveBeenLastCalledWith(
        expect.objectContaining({ description: '15.89 USDC to the payer' }),
      );
      store.getState().reset();
    });

    it.each([
      ['by its address, for a transfer too, when the merchant named it', { to: BUYER }, ' to the address you named'],
      ['by the amount alone, when it was asked for elsewhere', undefined, ''],
    ])('is told by the toast %s', async (_, askedWith, to) => {
      const { adapter, flow, store } = setup();
      settings.pulsar = { injectExternalPendingTxs: vi.fn(async () => undefined) };
      adapter.pulsarTransaction = vi.fn((params) => ({ txKey: params.txKey, title: params.title }) as never);
      wallet = merchantWallet();
      const transfer = { ...(refund as object), unmatchedTransfer: 'ut_1' } as never;
      store.getState().resume(transfer, instructions, askedWith);
      await flow().send();
      expect(adapter.pulsarTransaction).toHaveBeenLastCalledWith(
        expect.objectContaining({ description: `15.89 USDC${to}` }),
      );
      store.getState().reset();
    });
  });

  it("gives the refund to the app's Pulsar store, which tracks it and shows its toast", async () => {
    const { adapter, flow, store } = setup();
    const injectExternalPendingTxs = vi.fn(async () => undefined);
    settings.pulsar = { injectExternalPendingTxs };
    adapter.pulsarTransaction = vi.fn((params) => ({ txKey: params.txKey, title: params.title }) as never);
    wallet = merchantWallet();
    await flow().start({ mode: 'exact_received' });
    await flow().send();
    expect(adapter.pulsarTransaction).toHaveBeenCalledWith(
      expect.objectContaining({ txKey: '0xrefund', title: 'Refund of INV-2026-7', payload: { quasarRefund: 'rf_1' } }),
    );
    expect(injectExternalPendingTxs).toHaveBeenCalledWith([{ txKey: '0xrefund', title: 'Refund of INV-2026-7' }]);
    store.getState().reset();
  });

  it('does not prompt the wallet if dismiss is called while recheck is still in flight', async () => {
    const { adapter, flow, get, store } = setup();
    let resolveRecheck!: (value: never) => void;
    get.mockImplementationOnce(() => new Promise((resolve) => (resolveRecheck = resolve)));
    wallet = merchantWallet();
    await flow().start({ mode: 'exact_received' });

    const sending = flow().send();
    flow().dismiss();
    resolveRecheck(refund);
    await sending;

    expect(adapter.sendTransfer).not.toHaveBeenCalled();
    store.getState().reset();
  });

  // Nothing was asked of the wallet yet, so nothing waits in it
  it('asks for no network either once the wait was closed while the refund was read again', async () => {
    const { adapter, flow, get, store } = setup();
    let resolveRecheck!: (value: never) => void;
    get.mockImplementationOnce(() => new Promise((resolve) => (resolveRecheck = resolve)));
    wallet = merchantWallet('eip155:1');
    await flow().start({ mode: 'exact_received' });

    const sending = flow().send();
    flow().dismiss();
    resolveRecheck(refund);
    await sending;

    expect(adapter.switchChain).not.toHaveBeenCalled();
    expect(adapter.sendTransfer).not.toHaveBeenCalled();
    expect(flow()).toMatchObject({ step: 'confirm', sending: false, problem: null });
    store.getState().reset();
  });

  describe('while the wallet switches to the network of the payment', () => {
    const switching = async () => {
      const context = setup();
      let switched!: () => void;
      vi.mocked(context.adapter.switchChain!).mockImplementationOnce(
        () => new Promise((resolve) => (switched = () => resolve(undefined))),
      );
      wallet = merchantWallet('eip155:1');
      await context.flow().start({ mode: 'exact_received' });
      const sending = context.flow().send();
      await vi.waitFor(() => expect(context.adapter.switchChain).toHaveBeenCalledOnce());
      expect(context.flow().step).toBe('switching');
      return { ...context, sending, switched: () => switched() };
    };

    it('asks for no transfer once the wait was closed, and no longer says that the wallet has a request', async () => {
      const { adapter, flow, sending, switched, store } = await switching();
      flow().dismiss();
      expect(flow().problem).toBe('stillInWallet');
      switched();
      await sending;
      expect(adapter.sendTransfer).not.toHaveBeenCalled();
      expect(flow()).toMatchObject({ step: 'confirm', sending: false, problem: null });
      store.getState().reset();
    });

    // The window of the next refund stayed on "switching the network" with nothing to press
    it('sends nothing for a refund the page left, and shows the step of the one it turned to', async () => {
      const { adapter, flow, request, sending, switched, store } = await switching();
      request.mockResolvedValueOnce({
        refund: { ...(refund as object), id: 'rf_2', invoiceId: 'inv_2' } as never,
        instructions,
      });
      await store.getState().start('inv_2', {});
      switched();
      await sending;
      expect(adapter.sendTransfer).not.toHaveBeenCalled();
      expect(flow()).toMatchObject({ step: 'confirm', sending: false, problem: null });
      store.getState().reset();
    });
  });

  it('submits the transaction to the original refund even if the store switched to another refund while signing', async () => {
    const { adapter, flow, request, submit, store } = setup();
    const otherRefund = { ...(refund as object), id: 'rf_2', invoiceId: 'inv_2' } as never;
    let resolveSend!: (hash: string) => void;
    vi.mocked(adapter.sendTransfer).mockImplementationOnce(
      () => new Promise<string>((resolve) => (resolveSend = resolve)),
    );
    wallet = merchantWallet();
    await flow().start({ mode: 'exact_received' });

    const sending = flow().send();
    await vi.waitFor(() => expect(adapter.sendTransfer).toHaveBeenCalledOnce());

    // Store switches to a different refund while the first wallet prompt is still open
    request.mockResolvedValueOnce({ refund: otherRefund, instructions });
    await store.getState().start('inv_2', {});
    expect(store.getState().refund?.id).toBe('rf_2');

    resolveSend('0xfirst_refund');
    await sending;

    expect(submit).toHaveBeenCalledWith('rf_1', { txHash: '0xfirst_refund', from: MERCHANT });
    expect(store.getState().refund?.id).toBe('rf_2');
    expect(store.getState().phase).toBe('awaitingTransfer');
    store.getState().reset();
  });

  it('keeps the original refund hand-over in storage when submitting after a store switch hits a transient error', async () => {
    const items = new Map<string, string>();
    const storage = {
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => void items.set(key, value),
      removeItem: (key: string) => void items.delete(key),
    };
    const { adapter } = setup();
    let resolveSend!: (hash: string) => void;
    vi.mocked(adapter.sendTransfer).mockImplementationOnce(
      () => new Promise<string>((resolve) => (resolveSend = resolve)),
    );
    const otherRefund = { ...(refund as object), id: 'rf_2', invoiceId: 'inv_2' } as never;
    const request = vi
      .fn()
      .mockResolvedValueOnce({ refund, instructions })
      .mockResolvedValueOnce({ refund: otherRefund, instructions });
    const submit = vi.fn().mockRejectedValueOnce(new Error('network error'));
    const store = createRefundStore({
      request,
      submit,
      get: vi.fn(async () => refund),
      handOverStorage: storage,
      pollMs: 60_000,
    });
    wallet = merchantWallet();
    const params = { store, invoiceId: 'inv_1', invoice: 'INV-7', labels: defaultLabels, locale: 'en' };
    await (render(useRefund, params) as ReturnType<typeof useRefund>).start({ mode: 'exact_received' });

    const sending = (render(useRefund, params) as ReturnType<typeof useRefund>).send();
    await vi.waitFor(() => expect(adapter.sendTransfer).toHaveBeenCalledOnce());
    await store.getState().start('inv_2', {});
    resolveSend('0xfirst_refund');
    await sending;

    // A later start for inv_1 restores 0xfirst_refund instead of issuing a second refund
    const freshRequest = vi.fn();
    const reloaded = createRefundStore({
      request: freshRequest,
      submit: vi.fn(),
      get: vi.fn(async () => refund),
      handOverStorage: storage,
      pollMs: 60_000,
    });
    expect(await reloaded.getState().start('inv_1', {})).toBe(true);
    expect(freshRequest).not.toHaveBeenCalled();
    expect(reloaded.getState().sentTransaction).toEqual({ txHash: '0xfirst_refund', from: MERCHANT });
    store.getState().reset();
    reloaded.getState().reset();
  });
});
