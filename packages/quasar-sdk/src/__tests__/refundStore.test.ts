import { afterEach, describe, expect, it, vi } from 'vitest';

import type { RefundWithRequests } from '../checkout';
import { answerRefundQuestion, createRefundStore, keptRefundHandOver, refundAction } from '../checkout';
import { QuasarSDKError } from '../core/errors';
import type { Refund, RefundStart } from '../modules/payments/types';

const refund = (status: Refund['status'], extra: Partial<RefundWithRequests> = {}): RefundWithRequests =>
  ({ id: 'ref_1', object: 'refund', invoiceId: 'inv_1', status, amount: '10.00', ...extra }) as RefundWithRequests;

const START: RefundStart = {
  refund: refund('requested'),
  instructions: {
    chainId: 'eip155:8453',
    assetId: 'eip155:8453/erc20:0x3',
    to: '0x1',
    amount: '10000000',
    decimals: 6,
    symbol: 'USDC',
  },
};

/** What handing a transaction over came to, with the reads after a lost answer gone by at once. */
const soon = async <T>(submitted: Promise<T>): Promise<T> => {
  vi.useFakeTimers();
  await vi.advanceTimersByTimeAsync(3_000);
  vi.useRealTimers();
  return submitted;
};

describe('createRefundStore', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  describe('a transaction the wallet sent', () => {
    const SENT = { txHash: '0xsent', from: '0xmerchant' };
    const memory = () => {
      const items = new Map<string, string>();
      return {
        getItem: (key: string) => items.get(key) ?? null,
        setItem: (key: string, value: string) => void items.set(key, value),
        removeItem: (key: string) => void items.delete(key),
      };
    };
    const noAnswer = () => vi.fn().mockRejectedValue(new Error('Quasar did not answer'));
    const refusal = (status: number, code: string) =>
      vi.fn().mockRejectedValue(Object.assign(new Error(code), { status, code }));
    const page = (
      handOverStorage: ReturnType<typeof memory>,
      calls: Partial<Parameters<typeof createRefundStore>[0]> = {},
    ) =>
      createRefundStore({
        request: vi.fn().mockResolvedValue(START),
        submit: noAnswer(),
        get: vi.fn().mockResolvedValue(refund('requested')),
        pollMs: 60_000,
        handOverStorage,
        ...calls,
      });

    it('is kept through a reload when Quasar did not answer, so the wallet is not asked again', async () => {
      const storage = memory();
      const first = page(storage);
      await first.getState().start('inv_1');
      expect(await soon(first.getState().submit(SENT))).toBe(false);
      expect(first.getState()).toMatchObject({ phase: 'awaitingTransfer', sentTransaction: SENT });

      const reloaded = page(storage);
      reloaded.getState().resume(refund('requested'), START.instructions);
      expect(reloaded.getState().sentTransaction).toEqual(SENT);
      // Quasar still says that the refund waits, and a wallet asked now would send it a second time
      expect(await reloaded.getState().recheck()).toBe(false);
      expect(reloaded.getState().phase).toBe('awaitingTransfer');
    });

    // Quasar had written it down, and the page said that it had not until somebody pressed the button
    describe('whose answer got lost', () => {
      const LOST = new Error('Failed to fetch');
      const RECORDED = refund('submitted', { txHash: '0xSENT' });
      const WAITING = refund('requested', { txHash: null });
      const failure = (status: number, code?: string) => Object.assign(new Error('It failed'), { status, code });
      /** A page whose wallet sent it: what handing it over throws, and what each read of the refund finds then. */
      const sent = async (error: Error, ...reads: Array<RefundWithRequests | Error>) => {
        vi.useFakeTimers();
        const storage = memory();
        const get = vi.fn(async () => {
          const read = reads.length > 1 ? reads.shift() : reads[0];
          if (read instanceof Error) throw read;
          return read!;
        });
        const store = page(storage, { submit: vi.fn().mockRejectedValue(error), get });
        await store.getState().start('inv_1');
        const { id: requestId } = store.getState().walletAsked();
        const submitted = store.getState().submit({ ...SENT, requestId });
        await vi.advanceTimersByTimeAsync(0);
        return { store, storage, get, submitted };
      };
      const UNRECORDED = {
        phase: 'awaitingTransfer',
        sentTransaction: SENT,
        error: { code: 'request_failed', message: LOST.message },
      };

      it.each([
        ['the network', LOST],
        ['a 503 of Quasar', failure(503, 'server_error')],
        ['a 502 of a proxy', failure(502)],
        ['a 404 of a proxy', failure(404)],
      ])('is found a second later where Quasar has it, and followed as after its answer (%s)', async (_by, error) => {
        const { store, storage, get, submitted } = await sent(error, RECORDED);
        await vi.advanceTimersByTimeAsync(999);
        expect(get).not.toHaveBeenCalled();
        expect(store.getState()).toMatchObject({ phase: 'submitting', error: null, sentTransaction: SENT });
        await vi.advanceTimersByTimeAsync(1);
        expect(await submitted).toBe(true);
        expect(store.getState()).toMatchObject({
          phase: 'confirming',
          refund: RECORDED,
          sentTransaction: null,
          error: null,
        });
        expect(keptRefundHandOver('ref_1', storage)).toBeNull();
        expect(store.getState().unansweredRequests()).toEqual([]);
        expect(get).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(60_000);
        expect(get).toHaveBeenCalledTimes(2);
        store.getState().reset();
      });

      it.each([
        ['waited still', WAITING],
        ['could not be read', LOST],
      ])('is found by a second look, where the refund %s at the first', async (_at, first) => {
        const { store, get, submitted } = await sent(LOST, first, RECORDED);
        await vi.advanceTimersByTimeAsync(2_999);
        expect(get).toHaveBeenCalledTimes(1);
        expect(store.getState()).toMatchObject({ phase: 'submitting', error: null });
        await vi.advanceTimersByTimeAsync(1);
        expect(await submitted).toBe(true);
        expect(store.getState()).toMatchObject({ phase: 'confirming', sentTransaction: null, error: null });
        store.getState().reset();
      });

      it.each([
        ['waits still', WAITING],
        ['cannot be read either', failure(503, 'server_error')],
        // Handed over again, Quasar says what becomes of the two: the page never calls another one its own
        ['has another transaction', refund('submitted', { txHash: '0xother' })],
      ])('is said to be unrecorded after two looks, and stays kept, where the refund %s', async (_still, read) => {
        const { store, storage, get, submitted } = await sent(LOST, read);
        await vi.advanceTimersByTimeAsync(3_000);
        expect(await submitted).toBe(false);
        expect(store.getState()).toMatchObject(UNRECORDED);
        expect(keptRefundHandOver('ref_1', storage)).toEqual(SENT);
        await vi.advanceTimersByTimeAsync(10 * 60_000);
        expect(get).toHaveBeenCalledTimes(2);
      });

      // A connection that went silent answers nothing for as long as the browser waits: the button came back minutes later
      it('is said to be unrecorded within seconds, where no read is answered at all', async () => {
        const { store, storage, get, submitted } = await sent(LOST, WAITING);
        get.mockImplementation(() => new Promise(() => {}));
        await vi.advanceTimersByTimeAsync(12_999);
        expect(store.getState()).toMatchObject({ phase: 'submitting', error: null });
        await vi.advanceTimersByTimeAsync(1);
        expect(await submitted).toBe(false);
        expect(store.getState()).toMatchObject(UNRECORDED);
        expect(keptRefundHandOver('ref_1', storage)).toEqual(SENT);
        expect(get).toHaveBeenCalledTimes(2);
        expect(vi.getTimerCount()).toBe(0);
      });

      it('is found by the second read, where the first is not answered at all', async () => {
        const { store, get, submitted } = await sent(LOST, RECORDED);
        get.mockImplementationOnce(() => new Promise(() => {}));
        await vi.advanceTimersByTimeAsync(8_000);
        expect(await submitted).toBe(true);
        expect(store.getState()).toMatchObject({ phase: 'confirming', refund: RECORDED, error: null });
        // The poll of the refund alone: no read of the search is waited for any more
        expect(vi.getTimerCount()).toBe(1);
        store.getState().reset();
      });

      it('is told of by why it was not taken, also where the read of the app breaks at once', async () => {
        const { store, get, submitted } = await sent(LOST, WAITING);
        get.mockImplementation(() => {
          throw new TypeError('The read broke');
        });
        await vi.advanceTimersByTimeAsync(3_000);
        expect(await submitted).toBe(false);
        expect(store.getState()).toMatchObject(UNRECORDED);
      });

      it('is looked for no more once the window went away, and handed over again when it is back', async () => {
        const { store, storage, get, submitted } = await sent(LOST, RECORDED);
        await vi.advanceTimersByTimeAsync(500);
        store.getState().stopFollowing();
        await vi.advanceTimersByTimeAsync(10 * 60_000);
        expect(await submitted).toBe(false);
        expect(get).not.toHaveBeenCalled();
        expect(store.getState()).toMatchObject(UNRECORDED);
        expect(keptRefundHandOver('ref_1', storage)).toEqual(SENT);
      });

      it('is looked for by nobody when the window went away before the answer got lost', async () => {
        vi.useFakeTimers();
        let lose: (error: Error) => void = () => {};
        const get = vi.fn().mockResolvedValue(RECORDED);
        const store = page(memory(), { submit: () => new Promise((_resolve, reject) => (lose = reject)), get });
        await store.getState().start('inv_1');
        const submitted = store.getState().submit(SENT);
        store.getState().stopFollowing();
        lose(LOST);
        await vi.advanceTimersByTimeAsync(0);
        expect(await submitted).toBe(false);
        expect(store.getState()).toMatchObject(UNRECORDED);
        await vi.advanceTimersByTimeAsync(10 * 60_000);
        expect(get).not.toHaveBeenCalled();
      });

      it('is looked for all the same where the window went away and came back', async () => {
        const { store, get, submitted } = await sent(LOST, RECORDED);
        await vi.advanceTimersByTimeAsync(500);
        store.getState().stopFollowing();
        store.getState().keepFollowing();
        await vi.advanceTimersByTimeAsync(500);
        expect(await submitted).toBe(true);
        expect(store.getState()).toMatchObject({ phase: 'confirming', sentTransaction: null, error: null });
        expect(get).toHaveBeenCalledTimes(1);
        store.getState().reset();
      });

      it('is looked for by a call made after the window went away too, until it goes away again', async () => {
        vi.useFakeTimers();
        for (const again of [false, true]) {
          const get = vi.fn().mockResolvedValue(RECORDED);
          const store = page(memory(), { get });
          await store.getState().start('inv_1');
          store.getState().stopFollowing();
          const submitted = store.getState().submit(SENT);
          await vi.advanceTimersByTimeAsync(500);
          if (again) store.getState().stopFollowing();
          await vi.advanceTimersByTimeAsync(500);
          expect(await submitted).toBe(!again);
          expect(store.getState().phase).toBe(again ? 'awaitingTransfer' : 'confirming');
          expect(get).toHaveBeenCalledTimes(again ? 0 : 1);
          store.getState().reset();
        }
      });

      it('is not followed when the window went away while the refund was read', async () => {
        const { store, get, submitted } = await sent(LOST, RECORDED);
        get.mockImplementationOnce(async () => {
          store.getState().stopFollowing();
          return RECORDED;
        });
        await vi.advanceTimersByTimeAsync(10 * 60_000);
        expect(await submitted).toBe(false);
        expect(get).toHaveBeenCalledTimes(1);
        expect(store.getState()).toMatchObject(UNRECORDED);
      });

      it('changes nothing of a page that is at another refund by then, or at none', async () => {
        const another = refund('requested', { id: 'ref_2', invoiceId: 'inv_2' });
        const { store, storage, get, submitted } = await sent(LOST, RECORDED);
        store.getState().resume(another, START.instructions);
        await vi.advanceTimersByTimeAsync(3_000);
        expect(await submitted).toBe(false);
        expect(store.getState()).toMatchObject({ phase: 'awaitingTransfer', refund: another, error: null });
        expect(store.getState().sentTransaction).toBeNull();
        expect(get).not.toHaveBeenCalled();
        expect(keptRefundHandOver('ref_1', storage)).toEqual(SENT);

        const closed = await sent(LOST, RECORDED);
        closed.store.getState().reset();
        await vi.advanceTimersByTimeAsync(3_000);
        expect(await closed.submitted).toBe(false);
        expect(closed.store.getState()).toMatchObject({ phase: 'idle', refund: null, error: null });
        expect(closed.get).not.toHaveBeenCalled();
      });

      // The window opened again within these seconds reads the refund itself, and the older answer came in over it
      it.each([
        ['is opened anew', (store: ReturnType<typeof page>) => store.getState().start('inv_1')],
        ['looks again', (store: ReturnType<typeof page>) => store.getState().recheck()],
      ])('leaves what the page learned meanwhile, where it %s', async (_when, learn) => {
        const { store, get, submitted } = await sent(LOST, RECORDED);
        await vi.advanceTimersByTimeAsync(500);
        await learn(store);
        expect(store.getState()).toMatchObject({ phase: 'confirming', sentTransaction: null, error: null });
        await vi.advanceTimersByTimeAsync(3_000);
        // Quasar has it: the merchant is not told of a transaction that was refused
        expect(await submitted).toBe(true);
        expect(store.getState()).toMatchObject({ phase: 'confirming', refund: RECORDED, error: null });
        expect(get).toHaveBeenCalledTimes(1);
        store.getState().reset();
      });

      it('leaves a refund that is shown again meanwhile as it is shown', async () => {
        const { store, get, submitted } = await sent(LOST, RECORDED);
        store.getState().resume(WAITING, START.instructions);
        await vi.advanceTimersByTimeAsync(3_000);
        expect(await submitted).toBe(false);
        expect(store.getState()).toMatchObject({ phase: 'awaitingTransfer', sentTransaction: SENT, error: null });
        expect(get).not.toHaveBeenCalled();
      });

      it('is looked for no more by a page that hands over another refund by then', async () => {
        const { store, get, submitted } = await sent(LOST, RECORDED);
        store.getState().resume(refund('requested', { id: 'ref_2', invoiceId: 'inv_2' }), START.instructions);
        const second = store.getState().submit({ txHash: '0xsecond', from: SENT.from });
        await vi.advanceTimersByTimeAsync(3_000);
        expect(await submitted).toBe(false);
        expect(await second).toBe(false);
        expect(get.mock.calls.flat()).toEqual(['ref_2', 'ref_2']);
        expect(store.getState()).toMatchObject({ refund: { id: 'ref_2' }, sentTransaction: { txHash: '0xsecond' } });
      });

      it.each([
        [401, 'unauthorized'],
        [429, 'rate_limited'],
        [409, 'refund_operation_open'],
      ])('is nothing of a %i of Quasar, which is told at once', async (status, code) => {
        const { store, get, submitted } = await sent(failure(status, code), RECORDED);
        expect(await submitted).toBe(false);
        expect(store.getState()).toMatchObject({ phase: 'awaitingTransfer', sentTransaction: SENT, error: { code } });
        await vi.advanceTimersByTimeAsync(10 * 60_000);
        expect(get).not.toHaveBeenCalled();
      });
    });

    // Paid from elsewhere or taken back meanwhile, the refund takes no transaction: the page went on offering to send it
    it('shows what became of a refund that Quasar did not accept it for', async () => {
      const paid = page(memory(), {
        submit: refusal(409, 'refund_not_submittable'),
        get: vi.fn().mockResolvedValue(refund('submitted', { txHash: '0xother' })),
      });
      await paid.getState().start('inv_1');
      expect(await paid.getState().submit(SENT)).toBe(false);
      expect(paid.getState()).toMatchObject({ phase: 'confirming', refund: { txHash: '0xother' }, error: null });
      paid.getState().reset();
    });

    it('was taken after all when the refund has it: the wallet sent it while the refund was taken back', async () => {
      const late = page(memory(), {
        submit: refusal(409, 'refund_not_submittable'),
        get: vi.fn().mockResolvedValue(refund('submitted', { txHash: '0xSENT' })),
      });
      await late.getState().start('inv_1');
      expect(await late.getState().submit(SENT)).toBe(true);
      expect(late.getState()).toMatchObject({ phase: 'confirming', error: null });
      late.getState().reset();
    });

    it('is forgotten once Quasar took it', async () => {
      const storage = memory();
      const first = page(storage, { submit: vi.fn().mockResolvedValue(refund('submitted')) });
      await first.getState().start('inv_1');
      expect(await first.getState().submit(SENT)).toBe(true);
      first.getState().reset();
      const reloaded = page(storage);
      reloaded.getState().resume(refund('requested'), START.instructions);
      expect(reloaded.getState().sentTransaction).toBeNull();
    });

    it('is forgotten when Quasar refused it for good, and the page says why', async () => {
      const storage = memory();
      const first = page(storage, { submit: refusal(409, 'refund_from_buyer') });
      await first.getState().start('inv_1');
      await first.getState().submit(SENT);
      expect(first.getState()).toMatchObject({ sentTransaction: null, error: { code: 'refund_from_buyer' } });
      const reloaded = page(storage);
      reloaded.getState().resume(refund('requested'), START.instructions);
      expect(reloaded.getState().sentTransaction).toBeNull();
    });

    it.each([401, 403, 408, 425, 429])(
      'stays kept on a %i, which says nothing about the transaction',
      async (status) => {
        const storage = memory();
        const first = page(storage, { submit: refusal(status, 'not_now') });
        await first.getState().start('inv_1');
        await first.getState().submit(SENT);
        expect(first.getState().sentTransaction).toEqual(SENT);
      },
    );

    it.each(['refund_may_have_landed', 'refund_operation_open'])(
      'keeps sentTransaction in state and storage on 409 %s so the wallet is not asked twice',
      async (code) => {
        const storage = memory();
        const first = page(storage, { submit: refusal(409, code) });
        await first.getState().start('inv_1');
        expect(await soon(first.getState().submit(SENT))).toBe(false);
        expect(first.getState()).toMatchObject({ sentTransaction: SENT, error: { code } });
        const reloaded = page(storage);
        reloaded.getState().resume(refund('requested'), START.instructions);
        expect(reloaded.getState().sentTransaction).toEqual(SENT);
      },
    );

    // A proxy in front of Quasar answers by itself while the engine restarts. A store that dropped the hash on its 404 had
    // the wallet asked for the refund a second time
    it.each([400, 404, 409])(
      'stays kept on a %i that names no code: something before Quasar answered',
      async (status) => {
        const storage = memory();
        const submit = vi.fn().mockRejectedValue(Object.assign(new Error('page not found'), { status }));
        const first = page(storage, { submit });
        await first.getState().start('inv_1');
        expect(await soon(first.getState().submit(SENT))).toBe(false);
        expect(first.getState()).toMatchObject({ sentTransaction: SENT, error: { code: 'request_failed', status } });
        const reloaded = page(storage);
        reloaded.getState().resume(refund('requested'), START.instructions);
        expect(reloaded.getState().sentTransaction).toEqual(SENT);
      },
    );

    it.each([
      ['stays kept, and no second refund is asked for, while its refund reads as a 404 that names no code', {}, false],
      ['stays kept while its refund reads as a 404 of something else', { code: 'not_found' }, false],
      ['is dropped once Quasar says that its refund does not exist', { code: 'refund_not_found' }, true],
    ])('%s', async (_name, named, asked) => {
      const storage = memory();
      const first = page(storage);
      await first.getState().start('inv_1');
      await soon(first.getState().submit(SENT));

      const request = vi.fn().mockResolvedValue(START);
      const get = vi.fn().mockRejectedValue(Object.assign(new Error('not found'), { status: 404, ...named }));
      const reloaded = page(storage, { request, get });
      expect(await reloaded.getState().start('inv_1')).toBe(asked);
      expect(request).toHaveBeenCalledTimes(asked ? 1 : 0);
      expect(keptRefundHandOver('ref_1', storage)).toEqual(asked ? null : SENT);
    });

    // Taken back in another tab while its transaction had not reached Quasar: the button read that it had ended and
    // forgot the hash, so nobody heard of the money that had left
    describe('for the refund on the page, which ended without it', () => {
      const ended = async (calls: Parameters<typeof page>[1]) => {
        const storage = memory();
        const store = page(storage, calls);
        await store.getState().start('inv_1');
        await soon(store.getState().submit(SENT));
        return { store, storage };
      };

      it.each(['withdrawn', 'failed'] as const)(
        'is handed over before the page says that the refund is over (%s)',
        async (status) => {
          const submit = vi
            .fn()
            .mockRejectedValueOnce(new Error('Quasar did not answer'))
            .mockResolvedValue(refund('submitted'));
          const get = vi.fn().mockResolvedValueOnce(refund(status)).mockResolvedValue(refund('submitted'));
          const { store, storage } = await ended({ submit, get });
          expect(await store.getState().recheck()).toBe(false);
          expect(submit).toHaveBeenLastCalledWith('ref_1', SENT);
          expect(store.getState()).toMatchObject({ phase: 'confirming', sentTransaction: null, error: null });
          expect(keptRefundHandOver('ref_1', storage)).toBeNull();
          store.getState().reset();
        },
      );

      it('stays kept while Quasar does not answer, and the page does not call the refund over', async () => {
        const submit = vi.fn().mockRejectedValue(new Error('Quasar did not answer'));
        const { store, storage } = await ended({ submit, get: vi.fn().mockResolvedValue(refund('withdrawn')) });
        expect(await store.getState().recheck()).toBe(false);
        expect(submit).toHaveBeenCalledTimes(2);
        expect(store.getState()).toMatchObject({
          phase: 'awaitingTransfer',
          sentTransaction: SENT,
          error: { code: 'request_failed' },
        });
        expect(keptRefundHandOver('ref_1', storage)).toEqual(SENT);
      });

      it('is dropped when Quasar refuses it, and the page shows what the refund reads as then', async () => {
        const submit = vi
          .fn()
          .mockRejectedValueOnce(new Error('Quasar did not answer'))
          .mockRejectedValue(Object.assign(new Error('no'), { status: 409, code: 'refund_not_submittable' }));
        const get = vi.fn().mockResolvedValue(refund('withdrawn', { failureReason: null }));
        const { store, storage } = await ended({ submit, get });
        // The two looks after the lost answer
        get.mockClear();
        expect(await store.getState().recheck()).toBe(false);
        expect(get).toHaveBeenCalledTimes(2);
        expect(store.getState()).toMatchObject({
          phase: 'failed',
          refund: { status: 'withdrawn' },
          sentTransaction: null,
        });
        expect(keptRefundHandOver('ref_1', storage)).toBeNull();
      });
    });

    it('comes back on a new start for the invoice, with no second refund asked for', async () => {
      const storage = memory();
      const first = page(storage);
      await first.getState().start('inv_1');
      await soon(first.getState().submit(SENT));

      const request = vi.fn();
      const reloaded = page(storage, { request });
      expect(await reloaded.getState().start('inv_1', { amount: '5.00' } as never)).toBe(true);
      expect(request).not.toHaveBeenCalled();
      expect(reloaded.getState()).toMatchObject({
        phase: 'awaitingTransfer',
        sentTransaction: SENT,
        instructions: START.instructions,
        refund: { id: 'ref_1' },
      });
    });

    it('follows a refund Quasar turns out to have taken, when the answer was lost', async () => {
      const storage = memory();
      const first = page(storage);
      await first.getState().start('inv_1');
      await soon(first.getState().submit(SENT));

      const request = vi.fn();
      const reloaded = page(storage, { request, get: vi.fn().mockResolvedValue(refund('submitted')) });
      await reloaded.getState().start('inv_1');
      expect(request).not.toHaveBeenCalled();
      expect(reloaded.getState().phase).toBe('confirming');
      reloaded.getState().reset();
    });

    it('asks for no second refund while Quasar does not say what became of the first', async () => {
      const storage = memory();
      const first = page(storage);
      await first.getState().start('inv_1');
      await soon(first.getState().submit(SENT));

      const request = vi.fn();
      const reloaded = page(storage, { request, get: noAnswer() });
      expect(await reloaded.getState().start('inv_1')).toBe(false);
      expect(request).not.toHaveBeenCalled();
      expect(reloaded.getState().error).not.toBeNull();
    });

    it('asks for a new refund once the kept one is over', async () => {
      const storage = memory();
      const first = page(storage);
      await first.getState().start('inv_1');
      await soon(first.getState().submit(SENT));

      const request = vi.fn().mockResolvedValue(START);
      const reloaded = page(storage, { request, get: vi.fn().mockResolvedValue(refund('confirmed')) });
      expect(await reloaded.getState().start('inv_1')).toBe(true);
      expect(request).toHaveBeenCalledOnce();
      expect(reloaded.getState().sentTransaction).toBeNull();
    });

    // This tab was open before the other one sent the refund, so it knows of no transaction: its wallet was asked to pay the
    // refund a second time
    it('is found by another tab before that one asks its wallet too', async () => {
      const storage = memory();
      const here = page(storage);
      const there = page(storage);
      await here.getState().start('inv_1');
      await there.getState().start('inv_1');
      await soon(there.getState().submit(SENT));
      expect(here.getState().sentTransaction).toBeNull();
      expect(await here.getState().recheck()).toBe(false);
      expect(here.getState()).toMatchObject({ phase: 'awaitingTransfer', sentTransaction: SENT });
    });

    // Its hash is in the browser and not in this store: taken back and asked for anew, the refund would go out twice
    it('keeps its refund from being taken back in another tab, which shows it as sent', async () => {
      const storage = memory();
      const withdraw = vi.fn();
      const here = page(storage, { withdraw });
      const there = page(storage);
      await here.getState().start('inv_1');
      await there.getState().start('inv_1');
      await soon(there.getState().submit(SENT));
      expect(here.getState().sentTransaction).toBeNull();
      expect(await here.getState().withdraw?.()).toBe(false);
      expect(withdraw).not.toHaveBeenCalled();
      expect(here.getState()).toMatchObject({ phase: 'awaitingTransfer', sentTransaction: SENT });
    });

    it('works without a storage: a full or blocked one only loses the reload', async () => {
      const blocked = {
        getItem: () => {
          throw new Error('blocked');
        },
        setItem: () => {
          throw new Error('blocked');
        },
        removeItem: () => {
          throw new Error('blocked');
        },
      };
      const first = page(blocked);
      await first.getState().start('inv_1');
      await soon(first.getState().submit(SENT));
      expect(first.getState().sentTransaction).toEqual(SENT);
    });

    // A tab closed before Quasar answered took its `sessionStorage` along: the refund window opened again in a new tab
    // asked the merchant's wallet to send the refund a second time
    it("is kept in the browser's localStorage by default, so the window opened again in another tab hands it over", async () => {
      vi.stubGlobal('localStorage', memory());
      vi.stubGlobal('sessionStorage', memory());
      try {
        const calls = {
          request: vi.fn().mockResolvedValue(START),
          submit: noAnswer(),
          get: noAnswer(),
          pollMs: 60_000,
        };
        const closedTab = createRefundStore(calls);
        await closedTab.getState().start('inv_1');
        expect(await soon(closedTab.getState().submit(SENT))).toBe(false);

        // The new tab has a `sessionStorage` of its own
        vi.stubGlobal('sessionStorage', memory());
        const request = vi.fn();
        const newTab = createRefundStore({ ...calls, request, get: vi.fn().mockResolvedValue(refund('requested')) });
        await newTab.getState().start('inv_1');
        expect(request).not.toHaveBeenCalled();
        expect(newTab.getState()).toMatchObject({ sentTransaction: SENT, instructions: START.instructions });
      } finally {
        vi.unstubAllGlobals();
      }
    });

    // Kept in the browser, not in the tab: an entry nobody can read must not break the refunds of every tab
    it('skips kept entries that are not refund transactions', async () => {
      const storage = memory();
      const kept = { refundId: 'ref_1', invoiceId: 'inv_1', instructions: START.instructions, ...SENT };
      storage.setItem(
        'quasar-sdk:refundHandOvers',
        JSON.stringify([null, 7, 'refund', { refundId: 'ref_2' }, { invoiceId: 'inv_1' }, kept]),
      );
      const request = vi.fn();
      const reloaded = page(storage, { request, get: vi.fn().mockResolvedValue(refund('requested')) });
      await expect(reloaded.getState().start('inv_1')).resolves.toBe(true);
      expect(request).not.toHaveBeenCalled();
      expect(reloaded.getState().sentTransaction).toEqual(SENT);
    });

    it('persists kept hand-over before submitting with targetRefundId after reset or switch so transient errors do not lose it', async () => {
      const storage = memory();
      const submit = vi.fn().mockRejectedValueOnce(new Error('network timeout'));
      const store = page(storage, { submit });
      await store.getState().start('inv_1');

      // Store resets (or switches to another invoice) while wallet prompt is open
      store.getState().reset();
      expect(await store.getState().submit(SENT, 'ref_1')).toBe(false);
      expect(submit).toHaveBeenCalledWith('ref_1', SENT);

      // Re-opening a refund for inv_1 restores the persisted sentTransaction instead of requesting a duplicate refund
      const request = vi.fn();
      const reloaded = page(storage, { request, get: vi.fn().mockResolvedValue(refund('requested')) });
      expect(await reloaded.getState().start('inv_1')).toBe(true);
      expect(request).not.toHaveBeenCalled();
      expect(reloaded.getState()).toMatchObject({
        phase: 'awaitingTransfer',
        refund: { id: 'ref_1' },
        sentTransaction: SENT,
        instructions: START.instructions,
      });
    });

    it('preserves kept sentTransaction and does not call request on start() when status is an unrecognized future value', async () => {
      const storage = memory();
      const first = page(storage);
      await first.getState().start('inv_1');
      await soon(first.getState().submit(SENT));

      const request = vi.fn();
      const reloaded = page(storage, { request, get: vi.fn().mockResolvedValue(refund('broadcasting' as never)) });
      expect(await reloaded.getState().start('inv_1')).toBe(true);
      expect(request).not.toHaveBeenCalled();
      expect(reloaded.getState()).toMatchObject({
        phase: 'awaitingTransfer',
        refund: { id: 'ref_1', status: 'broadcasting' },
        sentTransaction: SENT,
        instructions: START.instructions,
      });
      // Kept entry stays in storage so another reload still finds it
      expect(storage.getItem('quasar-sdk:refundHandOvers')).toContain('0xsent');
    });

    // The wallet signed a refund that had been taken back, after another was asked for in its place, and Quasar did not
    // hear of that transaction. The money left: the wallet must not send the other one before Quasar knows
    describe('for another refund of the same invoice', () => {
      const second = (status: Refund['status'] = 'requested', extra: Partial<Refund> = {}) =>
        refund(status, { id: 'ref_2', ...extra });
      /** A browser that keeps what the wallet sent for `ref_1`, and a page that shows `ref_2` of the same invoice. */
      const onSecond = async (calls: Partial<Parameters<typeof createRefundStore>[0]>) => {
        const storage = memory();
        const first = page(storage);
        await first.getState().start('inv_1');
        await soon(first.getState().submit(SENT));
        const store = page(storage, calls);
        store.getState().resume(second(), START.instructions);
        return { storage, store };
      };

      it('is handed over before the wallet is asked, and the wallet waits while Quasar does not answer', async () => {
        const get = vi.fn().mockResolvedValue(second());
        const { storage, store } = await onSecond({ submit: noAnswer(), get });
        expect(await store.getState().recheck()).toBe(false);
        expect(store.getState()).toMatchObject({ phase: 'awaitingTransfer', refund: { id: 'ref_2' } });
        expect(store.getState().error).toMatchObject({ code: 'request_failed' });
        expect(storage.getItem('quasar-sdk:refundHandOvers')).toContain('0xsent');
      });

      it('pays the one on the page when Quasar gives it the transaction, and the wallet is not asked', async () => {
        // Quasar refuses a transaction for a refund taken back, and gives it to the one asked for in its place
        const submit = refusal(409, 'refund_not_submittable');
        const get = vi.fn().mockResolvedValue(second('submitted', { txHash: SENT.txHash }));
        const { storage, store } = await onSecond({ submit, get });
        expect(await store.getState().recheck()).toBe(false);
        expect(submit).toHaveBeenCalledExactlyOnceWith('ref_1', SENT);
        expect(submit.mock.invocationCallOrder[0]).toBeLessThan(get.mock.invocationCallOrder[0]!);
        expect(store.getState()).toMatchObject({ phase: 'confirming', refund: { id: 'ref_2', txHash: SENT.txHash } });
        expect(storage.getItem('quasar-sdk:refundHandOvers')).toBeNull();
        store.getState().reset();
      });

      it('asks the wallet once Quasar has heard of it and the one on the page still waits', async () => {
        const submit = refusal(409, 'refund_not_submittable');
        const { store } = await onSecond({ submit, get: vi.fn().mockResolvedValue(second()) });
        expect(await store.getState().recheck()).toBe(true);
        // Heard of once, it is not told again
        expect(await store.getState().recheck()).toBe(true);
        expect(submit).toHaveBeenCalledOnce();
      });

      it('has nothing to do with a refund of another invoice', async () => {
        const submit = noAnswer();
        const other = second('requested', { invoiceId: 'inv_2' });
        const { store } = await onSecond({ submit, get: vi.fn().mockResolvedValue(other) });
        store.getState().resume(other, START.instructions);
        expect(await store.getState().recheck()).toBe(true);
        expect(submit).not.toHaveBeenCalled();
      });

      it('is read again at once when the wallet answers for it while the other one is on the page', async () => {
        const request = vi
          .fn()
          .mockResolvedValueOnce(START)
          .mockResolvedValueOnce({ ...START, refund: second() });
        const submit = refusal(409, 'refund_not_submittable');
        const get = vi.fn().mockResolvedValue(second('withdrawn', { failureReason: null }));
        const store = page(memory(), { request, submit, get });
        await store.getState().start('inv_1');
        store.getState().reset();
        await store.getState().start('inv_1');
        expect(store.getState().refund?.id).toBe('ref_2');

        expect(await store.getState().submit(SENT, 'ref_1')).toBe(false);
        // Quasar took the other one back: the page says so before anybody presses its button
        expect(store.getState()).toMatchObject({ phase: 'failed', refund: { id: 'ref_2', status: 'withdrawn' } });
      });
    });

    // Quasar knows that the refund was taken back, and nothing of the transaction the wallet sent for it after that
    describe.each(['withdrawn', 'failed'] as const)('for a refund that is %s, when another is asked for', (status) => {
      const kept = async (calls: Partial<Parameters<typeof createRefundStore>[0]>) => {
        const storage = memory();
        const first = page(storage);
        await first.getState().start('inv_1');
        await soon(first.getState().submit(SENT));
        return { storage, store: page(storage, { get: vi.fn().mockResolvedValue(refund(status)), ...calls }) };
      };

      it('is handed over first, and then the new refund is asked for', async () => {
        const submit = refusal(409, 'refund_not_submittable');
        const request = vi.fn().mockResolvedValue(START);
        const { storage, store } = await kept({ submit, request });
        expect(await store.getState().start('inv_1')).toBe(true);
        expect(submit).toHaveBeenCalledExactlyOnceWith('ref_1', SENT);
        expect(submit.mock.invocationCallOrder[0]).toBeLessThan(request.mock.invocationCallOrder[0]!);
        expect(storage.getItem('quasar-sdk:refundHandOvers')).toBeNull();
      });

      it('keeps the new refund from being asked for while Quasar does not answer', async () => {
        const request = vi.fn().mockResolvedValue(START);
        const { storage, store } = await kept({ submit: noAnswer(), request });
        expect(await store.getState().start('inv_1')).toBe(false);
        expect(request).not.toHaveBeenCalled();
        expect(store.getState()).toMatchObject({ phase: 'idle', error: { code: 'request_failed' } });
        expect(storage.getItem('quasar-sdk:refundHandOvers')).toContain('0xsent');
      });
    });
  });

  describe('a Server Action, which passes no fields of an error to the browser', () => {
    it('returns a refusal of Quasar, and the store takes it as thrown', async () => {
      const refused = new QuasarSDKError('Too much', 409, new Error('x'), { code: 'amount_exceeds_refundable' });
      const request = refundAction(async (): Promise<RefundStart> => {
        throw refused;
      });
      expect(await request()).toEqual({
        refused: { code: 'amount_exceeds_refundable', message: 'Too much', status: 409 },
      });
      const store = createRefundStore({ request, submit: vi.fn(), get: vi.fn(), handOverStorage: null });
      expect(await store.getState().start('inv_1')).toBe(false);
      expect(store.getState().error).toMatchObject({ code: 'amount_exceeds_refundable', status: 409 });
    });

    // @tuwaio/payments-sdk carries a copy of the class: a shop with the client of one package and this wrapper of the other
    // read "Quasar does not answer" for every refusal, and was never asked where the money should go
    it('returns a refusal thrown by another copy of the SDK', async () => {
      class QuasarSDKErrorOfAnotherCopy extends Error {
        readonly status = 409;
        readonly code = 'refund_destination_required';
        readonly details = { reasons: ['contract'] };
        constructor() {
          super('Where to');
          this.name = 'QuasarSDKError';
        }
      }
      const request = refundAction(async (): Promise<RefundStart> => {
        throw new QuasarSDKErrorOfAnotherCopy();
      });
      expect(await request()).toEqual({
        refused: {
          code: 'refund_destination_required',
          message: 'Where to',
          status: 409,
          details: { reasons: ['contract'] },
        },
      });
    });

    it('throws an error with a code that is no refusal of Quasar as it was', async () => {
      const lost = Object.assign(new Error('connect refused'), { code: 'ECONNREFUSED' });
      await expect(
        refundAction(async () => {
          throw lost;
        })(),
      ).rejects.toBe(lost);
    });

    it('throws any other error as it was: Quasar did not answer', async () => {
      const lost = new Error('network');
      await expect(
        refundAction(async () => {
          throw lost;
        })(),
      ).rejects.toBe(lost);
    });
  });

  describe('following a submitted refund', () => {
    const following = async (get: () => Promise<Refund>) => {
      vi.useFakeTimers();
      const store = createRefundStore({
        request: vi.fn().mockResolvedValue(START),
        submit: vi.fn().mockResolvedValue(refund('submitted')),
        get,
        pollMs: 5_000,
        handOverStorage: null,
      });
      await store.getState().start('inv_1');
      await store.getState().submit({ txHash: '0x1', from: '0x2' });
      return store;
    };

    it('reads calmly once the refund has been on its way for minutes: it can stay for days', async () => {
      const get = vi.fn(async () => refund('submitted'));
      const store = await following(get);
      await vi.advanceTimersByTimeAsync(5 * 60_000);
      const atFirst = get.mock.calls.length;
      expect(atFirst).toBeGreaterThanOrEqual(59);
      await vi.advanceTimersByTimeAsync(5 * 60_000);
      expect(get.mock.calls.length - atFirst).toBeLessThanOrEqual(10);
      store.getState().reset();
    });

    it.each([401, 403, 404])('stops on a %i: reading again cannot help', async (status) => {
      const get = vi.fn().mockRejectedValue(Object.assign(new Error('no'), { status, code: 'no' }));
      const store = await following(get);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(get).toHaveBeenCalledOnce();
      expect(store.getState().phase).toBe('confirming');
    });

    it.each([
      ['a read that failed for now', new Error('Quasar did not answer')],
      ['a 404 that names no code, which is not of Quasar', Object.assign(new Error('page not found'), { status: 404 })],
    ])('goes on after %s', async (_name, failure) => {
      const get = vi.fn().mockRejectedValueOnce(failure).mockResolvedValueOnce(refund('confirmed'));
      const store = await following(get);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(store.getState().phase).toBe('confirmed');
    });

    it('stops on stopFollowing and goes on with keepFollowing', async () => {
      const get = vi.fn(async () => refund('submitted'));
      const store = await following(get);
      store.getState().stopFollowing();
      await vi.advanceTimersByTimeAsync(60_000);
      expect(get).not.toHaveBeenCalled();
      store.getState().keepFollowing();
      await vi.advanceTimersByTimeAsync(5_000);
      expect(get).toHaveBeenCalledOnce();
      store.getState().reset();
    });

    // A page that asks something every few seconds would never have learned that the refund arrived
    it('reads when it was to, whatever the page calls meanwhile', async () => {
      const get = vi.fn(async () => refund('submitted'));
      const store = await following(get);
      await vi.advanceTimersByTimeAsync(4_000);
      store.getState().keepFollowing();
      await store.getState().preview('inv_1');
      await vi.advanceTimersByTimeAsync(1_000);
      expect(get).toHaveBeenCalledOnce();
      store.getState().reset();
    });

    it('keepFollowing starts nothing for a refund that is not on its way', async () => {
      const get = vi.fn(async () => refund('submitted'));
      vi.useFakeTimers();
      const store = createRefundStore({
        request: vi.fn().mockResolvedValue(START),
        submit: vi.fn(),
        get,
        handOverStorage: null,
      });
      await store.getState().start('inv_1');
      store.getState().keepFollowing();
      await vi.advanceTimersByTimeAsync(60_000);
      expect(get).not.toHaveBeenCalled();
    });
  });

  // Quasar was asked every few seconds for as long as the tab stayed open, with no window left to show the refund
  describe('a window that goes away while Quasar answers', () => {
    type Calls = Partial<Parameters<typeof createRefundStore>[0]>;
    type Store = ReturnType<typeof createRefundStore>;
    const SENT = { txHash: '0xsent', from: '0xmerchant' };
    const MINE = refund('submitted', { txHash: '0xsent' });
    const ELSEWHERE = refund('submitted', { txHash: '0xother' });
    const no = (status: number, code?: string, details?: object) =>
      Object.assign(new Error('No'), { status, code, details });
    const throws = (error: Error) => () => {
      throw error;
    };
    const waiting = async (calls: Calls) => {
      const store = createRefundStore({
        request: vi.fn().mockResolvedValue(START),
        submit: vi.fn(),
        get: vi.fn(),
        handOverStorage: null,
        ...calls,
      });
      await store.getState().start('inv_1');
      return store;
    };
    /** Storage of a browser that kept the transaction of the refund. */
    const keptStorage = () => {
      const kept = { ...SENT, refundId: 'ref_1', invoiceId: 'inv_1', instructions: START.instructions, at: Date.now() };
      const items = new Map([['quasar-sdk:refundHandOvers', JSON.stringify([kept])]]);
      return {
        getItem: (key: string) => items.get(key) ?? null,
        setItem: (key: string, value: string) => void items.set(key, value),
        removeItem: (key: string) => void items.delete(key),
      };
    };
    const submit = (store: Store) => store.getState().submit(SENT);
    const ask = (store: Store) => store.getState().askWallet!('0xmerchant');
    /** What Quasar answers to the call that is on its way, what the refund reads as, and the call. */
    const cases: Array<[string, Partial<Record<keyof Calls, () => unknown>>, (store: Store) => Promise<unknown>]> = [
      ['takes the transaction', { submit: () => MINE }, submit],
      [
        'refuses the transaction of a refund sent from elsewhere',
        { submit: throws(no(409, 'refund_not_submittable')), get: () => ELSEWHERE },
        submit,
      ],
      [
        'takes the transaction of the refund before this one',
        { submit: () => refund('submitted', { id: 'ref_0' }), get: () => ELSEWHERE },
        (store) => {
          store.getState().resume(refund('requested', { id: 'ref_0' }), START.instructions);
          store.getState().resume(START.refund, START.instructions);
          return store.getState().submit(SENT, 'ref_0');
        },
      ],
      ['says how the refund stands', { get: () => ELSEWHERE }, (store) => store.getState().recheck()],
      ['shows the refund as it is told of a wallet', { askWallet: () => ELSEWHERE }, ask],
      [
        'shows it with a refusal of that',
        { askWallet: throws(no(409, 'refund_not_waiting', { refund: ELSEWHERE })) },
        ask,
      ],
      [
        'refuses that, and the refund is read again',
        { askWallet: throws(no(409, 'refund_not_waiting')), get: () => ELSEWHERE },
        ask,
      ],
      ['knows no such call yet', { askWallet: throws(no(404)), get: () => ELSEWHERE }, ask],
      [
        'does not take the refund back',
        { withdraw: throws(no(409, 'refund_not_waiting')), get: () => ELSEWHERE },
        (store) => store.getState().withdraw!(),
      ],
    ];
    /** A store whose call waits for Quasar, and what lets Quasar answer. */
    const onItsWay = async (
      answers: Partial<Record<keyof Calls, () => unknown>>,
      call: (store: Store) => Promise<unknown>,
      before: (store: Store) => void = () => {},
    ) => {
      vi.useFakeTimers();
      let open = () => {};
      const opened = new Promise<void>((resolve) => (open = resolve));
      const calls = Object.fromEntries(
        Object.entries(answers).map(([name, answer]) => [
          name,
          vi.fn(async () => {
            await opened;
            return answer();
          }),
        ]),
      ) as Calls;
      const get = vi.fn((calls.get as () => Promise<never>) ?? (async () => MINE as never));
      const store = await waiting({ ...calls, get });
      before(store);
      const called = call(store);
      await vi.advanceTimersByTimeAsync(0);
      return {
        store,
        get,
        answered: async () => {
          open();
          await called;
          expect(store.getState().phase).toBe('confirming');
          get.mockClear();
        },
      };
    };

    describe.each(cases)('and it %s', (_what, answers, call) => {
      it('is read for no more, until it is back', async () => {
        const { store, get, answered } = await onItsWay(answers, call);
        store.getState().stopFollowing();
        await answered();
        await vi.advanceTimersByTimeAsync(60 * 60_000);
        expect(get).not.toHaveBeenCalled();
        store.getState().keepFollowing();
        await vi.advanceTimersByTimeAsync(5_000);
        expect(get).toHaveBeenCalledOnce();
        store.getState().reset();
      });

      it('is read for as before where it stays, or is back in time', async () => {
        for (const back of [false, true]) {
          const { store, get, answered } = await onItsWay(answers, call);
          if (back) {
            store.getState().stopFollowing();
            store.getState().keepFollowing();
          }
          await answered();
          await vi.advanceTimersByTimeAsync(5_000);
          expect(get, back ? 'back' : 'there').toHaveBeenCalledOnce();
          store.getState().reset();
        }
      });

      // An app may close its window with `stopFollowing` and open it with the next call alone
      it('is read for as before by a call made after it went away', async () => {
        const { store, get, answered } = await onItsWay(answers, call, (asked) => asked.getState().stopFollowing());
        await answered();
        await vi.advanceTimersByTimeAsync(5_000);
        expect(get).toHaveBeenCalledOnce();
        store.getState().reset();
      });

      it('is read for no more where that call opened it, and it went away again', async () => {
        const { store, get, answered } = await onItsWay(answers, call, (asked) => asked.getState().stopFollowing());
        store.getState().stopFollowing();
        await answered();
        await vi.advanceTimersByTimeAsync(60 * 60_000);
        expect(get).not.toHaveBeenCalled();
        store.getState().keepFollowing();
        await vi.advanceTimersByTimeAsync(5_000);
        expect(get).toHaveBeenCalledOnce();
        store.getState().reset();
      });
    });

    // The window was back, and stood on «confirming» for good: the answer that came last was of a call it had made before
    it.each<[string, (store: Store) => unknown, RefundWithRequests?]>([
      ['a look at the refund that finds it on its way', (store) => store.getState().recheck(), MINE],
      ['a look at the refund that comes too early', (store) => store.getState().recheck(), START.refund],
      ['the same refund', (store) => store.getState().resume(START.refund, START.instructions)],
      ['a look at the amounts', (store) => store.getState().preview!('inv_1', { amount: '5.00' })],
    ])('is read for where %s opened it again before the transaction was taken', async (_what, open, reads) => {
      vi.useFakeTimers();
      let take = () => {};
      const get = vi.fn(async () => reads ?? MINE);
      const store = await waiting({
        submit: () => new Promise((resolve) => (take = () => resolve(MINE))),
        preview: vi.fn(async () => ({}) as never),
        get,
      });
      const submitted = submit(store);
      store.getState().stopFollowing();
      await open(store);
      take();
      expect(await submitted).toBe(true);
      expect(store.getState().phase).toBe('confirming');
      get.mockClear();
      await vi.advanceTimersByTimeAsync(5_000);
      expect(get).toHaveBeenCalledOnce();
      store.getState().stopFollowing();
      await vi.advanceTimersByTimeAsync(60 * 60_000);
      expect(get).toHaveBeenCalledOnce();
    });

    // The transaction was taken with the window gone, and a call that reads nothing on by itself opened it again
    it.each<[string, (store: Store) => unknown]>([
      ['a look at the amounts', (store) => store.getState().preview!('inv_1', { amount: '5.00' })],
      ['a wallet that is not asked any more', ask],
      ['a refund that cannot be taken back any more', (store) => store.getState().withdraw!()],
      ['a look at the refund that fails', (store) => store.getState().recheck()],
    ])('is read for where %s opened it again after the transaction was taken', async (_what, open) => {
      vi.useFakeTimers();
      const get = vi.fn(async () => MINE);
      const calls = { preview: vi.fn(async () => ({}) as never), askWallet: vi.fn(), withdraw: vi.fn() };
      const store = await waiting({ submit: async () => MINE, get, ...calls });
      const submitted = submit(store);
      store.getState().stopFollowing();
      await submitted;
      get.mockRejectedValueOnce(new Error('Failed to fetch'));
      await open(store);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(store.getState().phase).toBe('confirming');
      expect(get.mock.calls.length).toBeGreaterThan(1);
      store.getState().reset();
    });

    // The browser kept the transaction of the refund: Quasar is asked how it stands before anything else
    describe.each<[string, (store: Store) => Promise<unknown>]>([
      ['a start', (store) => store.getState().start('inv_1')],
      [
        'a wallet about to be asked',
        (store) => {
          store.getState().resume(START.refund, START.instructions);
          return ask(store);
        },
      ],
    ])('and %s finds the refund on its way', (_who, call) => {
      const found = () => {
        vi.useFakeTimers();
        const get = vi.fn(async () => MINE);
        const askWallet = vi.fn();
        const calls = { request: vi.fn(), submit: vi.fn(), get, askWallet };
        return { get, askWallet, store: createRefundStore({ ...calls, handOverStorage: keptStorage() }) };
      };

      it('is read for no more, until it is back', async () => {
        const { store, get, askWallet } = found();
        const called = call(store);
        store.getState().stopFollowing();
        await called;
        expect(askWallet).not.toHaveBeenCalled();
        expect(store.getState().phase).toBe('confirming');
        await vi.advanceTimersByTimeAsync(60 * 60_000);
        expect(get).toHaveBeenCalledOnce();
        store.getState().keepFollowing();
        await vi.advanceTimersByTimeAsync(5_000);
        expect(get).toHaveBeenCalledTimes(2);
        store.getState().reset();
      });

      it('is read for as before by a call made after it went away', async () => {
        const { store, get } = found();
        store.getState().stopFollowing();
        await call(store);
        await vi.advanceTimersByTimeAsync(5_000);
        expect(get).toHaveBeenCalledTimes(2);
        store.getState().reset();
      });

      it('is read for no more where that call opened it, and it went away again', async () => {
        const { store, get } = found();
        store.getState().stopFollowing();
        const called = call(store);
        store.getState().stopFollowing();
        await called;
        expect(store.getState().phase).toBe('confirming');
        await vi.advanceTimersByTimeAsync(60 * 60_000);
        expect(get).toHaveBeenCalledOnce();
        store.getState().reset();
      });
    });
  });

  describe('recheck, before a wallet is asked', () => {
    const started = async (get: () => Promise<Refund>) => {
      const store = createRefundStore({
        request: vi.fn().mockResolvedValue(START),
        submit: vi.fn(),
        get,
        pollMs: 1_000,
      });
      await store.getState().start('inv_1');
      return store;
    };

    it('says yes while the refund still waits for its transaction', async () => {
      const store = await started(async () => refund('requested'));
      expect(await store.getState().recheck()).toBe(true);
      expect(store.getState().phase).toBe('awaitingTransfer');
    });

    // Another tab continued the refund and Quasar priced it again: the old amount would over- or under-refund the buyer
    it('says no to a refund priced again meanwhile, and shows the new amount', async () => {
      const store = await started(async () => refund('requested', { cryptoAmount: '12000000' }));
      expect(await store.getState().recheck()).toBe(false);
      expect(store.getState()).toMatchObject({
        phase: 'awaitingTransfer',
        instructions: { amount: '12000000' },
        error: { code: 'refund_repriced' },
      });
      expect(await store.getState().recheck()).toBe(true);
      expect(store.getState().error).toBeNull();
    });

    // The contract of such a token keeps a part of every transfer: the wallet sends more than what has to arrive
    describe('of a token that takes a fee on transfers', () => {
      const withFee = async (now: Partial<Refund>) => {
        const store = createRefundStore({
          request: vi.fn(),
          submit: vi.fn(),
          get: async () => refund('requested', now),
          pollMs: 1_000,
        });
        const instructions = { ...START.instructions, amount: '10100000' };
        store.getState().resume(refund('requested', { cryptoAmount: '10000000' }), instructions);
        return store;
      };

      it.each([
        ['an engine that says what is sent', { cryptoAmount: '10000000', amountToSend: '10100000' }],
        ['an engine that does not', { cryptoAmount: '10000000' }],
      ])('says yes while its price stands, and the wallet sends the fee too: %s', async (_engine, now) => {
        const store = await withFee(now);
        expect(await store.getState().recheck()).toBe(true);
        expect(store.getState()).toMatchObject({ error: null, instructions: { amount: '10100000' } });
      });

      it('says no once it is priced again, and shows what is sent now', async () => {
        const store = await withFee({ cryptoAmount: '12000000', amountToSend: '12120000' });
        expect(await store.getState().recheck()).toBe(false);
        expect(store.getState()).toMatchObject({
          instructions: { amount: '12120000' },
          error: { code: 'refund_repriced' },
        });
        expect(await store.getState().recheck()).toBe(true);
      });

      it('says no once the fee of the token changed alone', async () => {
        const store = await withFee({ cryptoAmount: '10000000', amountToSend: '10200000' });
        expect(await store.getState().recheck()).toBe(false);
        expect(store.getState().instructions).toMatchObject({ amount: '10200000' });
      });
    });

    it('says no to a refund withdrawn meanwhile, and shows why: a window left open would pay out money nobody asks for', async () => {
      const store = await started(async () => refund('failed', { failureReason: 'withdrawn' }));
      expect(await store.getState().recheck()).toBe(false);
      expect(store.getState()).toMatchObject({ phase: 'failed', refund: { failureReason: 'withdrawn' } });
    });

    // An engine with a status of its own for it sends `withdrawn` and no failure reason. The phase stays one a window knows:
    // a phase of its own showed an empty window, with the wallet's button gone and nothing said
    it('says no to a refund with the status withdrawn the same way, and the refund says that it was taken back', async () => {
      const store = await started(async () => refund('withdrawn', { failureReason: null }));
      expect(await store.getState().recheck()).toBe(false);
      expect(store.getState()).toMatchObject({
        phase: 'failed',
        refund: { status: 'withdrawn', failureReason: null },
        sentTransaction: null,
      });
    });

    it('says no to a refund another window already sent, and follows it', async () => {
      vi.useFakeTimers();
      const get = vi.fn().mockResolvedValue(refund('submitted', { txHash: '0xfeed' }));
      const store = await started(get);
      expect(await store.getState().recheck()).toBe(false);
      expect(store.getState().phase).toBe('confirming');

      get.mockResolvedValue(refund('confirmed'));
      await vi.advanceTimersByTimeAsync(1_000);
      expect(store.getState().phase).toBe('confirmed');
      store.getState().reset();
    });

    it('says no when Quasar does not answer: it cannot be known that the refund still waits', async () => {
      const store = await started(async () => {
        throw new Error('network');
      });
      expect(await store.getState().recheck()).toBe(false);
      expect(store.getState()).toMatchObject({ phase: 'awaitingTransfer', error: { code: 'request_failed' } });
    });

    it('says no without a refund', async () => {
      const store = createRefundStore({ request: vi.fn(), submit: vi.fn(), get: vi.fn() });
      expect(await store.getState().recheck()).toBe(false);
    });

    it('does not treat an unknown status as failed or forget sentTransaction', async () => {
      const storage = new Map<string, string>();
      const store = createRefundStore({
        request: vi.fn().mockResolvedValue(START),
        submit: vi.fn().mockRejectedValue(new Error('network')),
        get: vi.fn().mockResolvedValue(refund('broadcasting' as never)),
        pollMs: 1_000,
        handOverStorage: {
          getItem: (k) => storage.get(k) ?? null,
          setItem: (k, v) => void storage.set(k, v),
          removeItem: (k) => void storage.delete(k),
        },
      });
      await store.getState().start('inv_1');
      await soon(store.getState().submit({ txHash: '0xsent', from: '0xmerchant' }));
      expect(await store.getState().recheck()).toBe(false);
      expect(store.getState().phase).not.toBe('failed');
      expect(store.getState().sentTransaction).toEqual({ txHash: '0xsent', from: '0xmerchant' });
      expect(storage.size).toBeGreaterThan(0);
    });

    it('ignores recheck errors if the store reset or switched refunds while get() was in flight', async () => {
      let rejectGet!: (error: unknown) => void;
      const get = vi.fn().mockImplementationOnce(() => new Promise<Refund>((_resolve, reject) => (rejectGet = reject)));
      const store = createRefundStore({
        request: vi.fn().mockResolvedValue(START),
        submit: vi.fn(),
        get,
        pollMs: 1_000,
        handOverStorage: null,
      });
      await store.getState().start('inv_1');

      const checking = store.getState().recheck();
      store.getState().resume(refund('requested', { id: 'ref_2', invoiceId: 'inv_2' }), START.instructions);
      rejectGet(new Error('stale network failure'));
      expect(await checking).toBe(false);
      expect(store.getState().refund?.id).toBe('ref_2');
      expect(store.getState().error).toBeNull();
    });

    it('ignores a stale start response when superseded by another start or reset', async () => {
      let resolveFirst!: (v: RefundStart) => void;
      const secondStart: RefundStart = {
        ...START,
        refund: refund('requested', { id: 'ref_2', invoiceId: 'inv_2' }),
      };
      const request = vi
        .fn()
        .mockImplementationOnce(() => new Promise<RefundStart>((resolve) => (resolveFirst = resolve)))
        .mockResolvedValueOnce(secondStart);
      const store = createRefundStore({ request, submit: vi.fn(), get: vi.fn(), pollMs: 1_000 });

      const first = store.getState().start('inv_1');
      const second = store.getState().start('inv_2');
      expect(await second).toBe(true);
      expect(store.getState().refund?.id).toBe('ref_2');

      resolveFirst(START);
      expect(await first).toBe(false);
      expect(store.getState().refund?.id).toBe('ref_2');

      // Also ignored after reset
      let resolveThird!: (v: RefundStart) => void;
      request.mockImplementationOnce(() => new Promise<RefundStart>((resolve) => (resolveThird = resolve)));
      const third = store.getState().start('inv_3');
      store.getState().reset();
      resolveThird(START);
      expect(await third).toBe(false);
      expect(store.getState()).toMatchObject({ phase: 'idle', refund: null });
    });
  });

  // Closed while its wallet asked, a tab takes the hash along that the wallet gives later: nobody knew that the refund may
  // have left, and the next tab sent it again
  describe('a request to a wallet that nobody saw answered', () => {
    const KEY = 'quasar-sdk:refundRequests';
    const browser = () => {
      const items = new Map<string, string>();
      return {
        items,
        getItem: (key: string) => items.get(key) ?? null,
        setItem: (key: string, value: string) => void items.set(key, value),
        removeItem: (key: string) => void items.delete(key),
      };
    };
    const tab = async (
      handOverStorage: ReturnType<typeof browser> | null,
      calls: Partial<Parameters<typeof createRefundStore>[0]> = {},
    ) => {
      const store = createRefundStore({
        request: vi.fn().mockResolvedValue(START),
        submit: vi.fn().mockResolvedValue(refund('submitted')),
        get: vi.fn().mockResolvedValue(refund('requested')),
        withdraw: vi.fn().mockResolvedValue(refund('withdrawn')),
        pollMs: 60_000,
        handOverStorage,
        ...calls,
      });
      await store.getState().start('inv_1');
      return store;
    };

    it('is told to the other tabs of the browser, for the refunds of its invoice, with nothing of the wallet', async () => {
      const storage = browser();
      const whole = refund('requested', {
        to: '0x1',
        from: '0xmerchant',
        currency: 'USD',
        cryptoAmount: '10000000',
        assetId: START.instructions.assetId,
        chainId: START.instructions.chainId,
        reason: 'Order cancelled',
        createdAt: '2026-12-24T09:00:00.000Z',
      });
      const here = await tab(storage, { request: vi.fn().mockResolvedValue({ ...START, refund: whole }) });
      const { id } = here.getState().walletAsked();
      // The cookie policy of an app names what is kept here: these four, and never an address, an amount or a wallet
      expect(JSON.parse(storage.items.get(KEY) ?? '')).toStrictEqual([
        { id, refundId: 'ref_1', invoiceId: 'inv_1', at: expect.any(Number) },
      ]);
      const open = [{ id, refundId: 'ref_1' }];
      expect(here.getState().unansweredRequests()).toEqual(open);
      expect((await tab(storage)).getState().unansweredRequests()).toEqual(open);
      const another = { ...START, refund: refund('requested', { id: 'ref_2' }) };
      const next = await tab(storage, { request: vi.fn().mockResolvedValue(another) });
      expect(next.getState().unansweredRequests()).toEqual(open);
      const elsewhere = { ...START, refund: refund('requested', { id: 'ref_3', invoiceId: 'inv_2' }) };
      const other = await tab(storage, { request: vi.fn().mockResolvedValue(elsewhere) });
      expect(other.getState().unansweredRequests()).toEqual([]);
    });

    it('is over once the wallet answered it, and says nothing of another one', async () => {
      const storage = browser();
      const store = await tab(storage);
      const first = store.getState().walletAsked();
      const second = store.getState().walletAsked();
      second.answered();
      expect(store.getState().unansweredRequests()).toEqual([{ id: first.id, refundId: 'ref_1' }]);
      first.answered();
      expect(store.getState().unansweredRequests()).toEqual([]);
      expect(storage.items.has(KEY)).toBe(false);
    });

    it('is over once Quasar has the transaction of the refund', async () => {
      const storage = browser();
      const sent = await tab(storage);
      sent.getState().walletAsked();
      await sent.getState().submit({ txHash: '0xsent', from: '0xmerchant' });
      expect(storage.items.has(KEY)).toBe(false);
      sent.getState().reset();

      for (const status of ['submitted', 'confirmed'] as const) {
        const elsewhere = await tab(storage, { get: vi.fn().mockResolvedValue(refund(status)) });
        elsewhere.getState().walletAsked();
        await elsewhere.getState().recheck();
        expect(storage.items.has(KEY), status).toBe(false);
        elsewhere.getState().reset();
      }
    });

    // Taken back on another page, a refund says nothing of what the wallet answered: confirmed there after all, its
    // transfer would leave beside the one of the refund asked for in its place
    it.each(['withdrawn', 'failed'] as const)(
      'stays when its refund ended as %s: the wallet may send it yet',
      async (status) => {
        const storage = browser();
        const store = await tab(storage, { get: vi.fn().mockResolvedValue(refund(status)) });
        const { id } = store.getState().walletAsked();
        expect(await store.getState().recheck()).toBe(false);
        expect(store.getState().refund?.status).toBe(status);
        const instead = { ...START, refund: refund('requested', { id: 'ref_2' }) };
        const next = await tab(storage, { request: vi.fn().mockResolvedValue(instead) });
        expect(next.getState().unansweredRequests()).toEqual([{ id, refundId: 'ref_1' }]);
        // It is the request of another refund: this one can be taken back
        expect(await next.getState().withdraw?.()).toBe(true);
      },
    );

    // Of two requests the wallet answered one: the other can still send the refund a second time
    it('is over alone with the transaction that names it, whether or not Quasar takes that one', async () => {
      const storage = browser();
      const no = vi.fn().mockRejectedValue(Object.assign(new Error('No'), { status: 409, code: 'refund_from_buyer' }));
      for (const submit of [vi.fn().mockResolvedValue(refund('submitted')), no]) {
        const store = await tab(storage, { submit });
        const other = store.getState().walletAsked();
        const { id } = store.getState().walletAsked();
        await store.getState().submit({ txHash: '0xsent', from: '0xmerchant', requestId: id });
        // Of a request made in this browser alone Quasar is told nothing
        expect(submit).toHaveBeenLastCalledWith('ref_1', { txHash: '0xsent', from: '0xmerchant' });
        expect(store.getState().unansweredRequests()).toEqual([{ id: other.id, refundId: 'ref_1' }]);
        other.answered();
        store.getState().reset();
      }
    });

    // The page was reloaded before Quasar had the transaction: which request it answered is over by then, and another one is
    // not
    it('stays when a page that was reloaded hands over what the wallet sent for another one', async () => {
      const storage = browser();
      const other = (await tab(storage)).getState().walletAsked();
      const closed = await tab(storage, { submit: vi.fn().mockRejectedValue(new Error('No network')) });
      const { id } = closed.getState().walletAsked();
      await soon(closed.getState().submit({ txHash: '0xsent', from: '0xmerchant', requestId: id }));
      const reloaded = await tab(storage);
      expect(await soon(reloaded.getState().submit(reloaded.getState().sentTransaction!))).toBe(true);
      expect(reloaded.getState().unansweredRequests()).toEqual([{ id: other.id, refundId: 'ref_1' }]);
      reloaded.getState().reset();
    });

    it('stays while Quasar does not take the transaction: another request may have sent it too', async () => {
      const store = await tab(browser(), {
        submit: vi.fn().mockRejectedValue(Object.assign(new Error('No'), { status: 409, code: 'refund_from_buyer' })),
      });
      const { id } = store.getState().walletAsked();
      await store.getState().submit({ txHash: '0xsent', from: '0xmerchant' });
      expect(store.getState().unansweredRequests()).toEqual([{ id, refundId: 'ref_1' }]);
    });

    it('keeps its refund from being taken back', async () => {
      const withdraw = vi.fn().mockResolvedValue(refund('withdrawn'));
      const store = await tab(browser(), { withdraw });
      const { answered } = store.getState().walletAsked();
      expect(await store.getState().withdraw?.()).toBe(false);
      expect(withdraw).not.toHaveBeenCalled();
      expect(store.getState().phase).toBe('awaitingTransfer');
      answered();
      expect(await store.getState().withdraw?.()).toBe(true);
    });

    it('is forgotten after thirty days, and what is no such request at once', async () => {
      const storage = browser();
      const at = Date.now();
      const kept = { id: 'b', refundId: 'ref_1', invoiceId: 'inv_1', at: at - 29 * 864e5 };
      storage.items.set(KEY, JSON.stringify([{ ...kept, id: 'a', at: at - 31 * 864e5 }, kept, { id: 'c' }, null, 7]));
      const store = await tab(storage);
      expect(store.getState().unansweredRequests()).toEqual([{ id: 'b', refundId: 'ref_1' }]);
      storage.items.set(KEY, 'no JSON');
      expect(store.getState().unansweredRequests()).toEqual([]);
    });

    // Skipped alone, one that nobody answers lay in the browser until the next refund, past the thirty days it is kept for
    it('is gone from the browser too once it is read after thirty days, by any refund store', () => {
      const storage = browser();
      const at = Date.now();
      const kept = { id: 'b', refundId: 'ref_1', invoiceId: 'inv_1', at: at - 29 * 864e5 };
      storage.items.set(KEY, JSON.stringify([{ ...kept, id: 'a', at: at - 30 * 864e5 }, kept, { id: 'c' }]));
      const open = () =>
        createRefundStore({ request: vi.fn(), submit: vi.fn(), get: vi.fn(), handOverStorage: storage });
      open();
      expect(JSON.parse(storage.items.get(KEY) ?? '')).toEqual([kept]);
      storage.items.set(KEY, JSON.stringify([{ ...kept, at: at - 31 * 864e5 }]));
      open();
      expect(storage.items.has(KEY)).toBe(false);
      storage.items.set(KEY, 'no JSON');
      open();
      expect(storage.items.has(KEY)).toBe(false);
    });

    it('is kept in memory alone where the store keeps nothing in the browser, or the browser takes nothing', async () => {
      const full = {
        ...browser(),
        setItem: () => {
          throw new Error('full');
        },
      };
      for (const storage of [null, full]) {
        const store = await tab(storage);
        const { id, answered } = store.getState().walletAsked();
        expect(store.getState().unansweredRequests()).toEqual([{ id, refundId: 'ref_1' }]);
        answered();
        expect(store.getState().unansweredRequests()).toEqual([]);
      }
    });
  });

  // The browser knows of its own requests alone: a refund a closed tab had asked a phone to send was sent again from
  // another computer, without a word
  describe('a request to a wallet that Quasar is told of', () => {
    const KEY = 'quasar-sdk:refundRequests';
    const WALLET = '0xmerchant';
    const refused = (status: number, code?: string, details?: Record<string, unknown>) =>
      Object.assign(new Error(code ?? 'Not found'), { status, code, details });
    const browser = () => {
      const items = new Map<string, string>();
      return {
        items,
        getItem: (key: string) => items.get(key) ?? null,
        setItem: (key: string, value: string) => void items.set(key, value),
        removeItem: (key: string) => void items.delete(key),
      };
    };

    /** Quasar, as far as these requests go: what it writes down of each, what it refuses, and what it says of a refund. */
    const quasar = () => {
      const refunds = new Map([['ref_1', refund('requested', { amountToSend: '10000000' })]]);
      const events: { type: string; id?: string; refundId: string; from?: string; amount?: string }[] = [];
      const open = () =>
        events.filter(
          (asked) =>
            asked.type === 'asked' &&
            !events.some(
              ({ type, id, refundId }) =>
                type !== 'asked' && refundId === asked.refundId && (id === asked.id || (type === 'submitted' && !id)),
            ),
        );
      const requestsOf = (list: typeof events) =>
        list.map(({ id }) => ({ id, at: '2026-12-25T10:00:00.000Z', actor: 'u' }));
      const read = (refundId: string) => {
        const row = refunds.get(refundId);
        if (!row) throw refused(404, 'refund_not_found');
        return {
          ...row,
          askedInWallet: requestsOf(open().filter((asked) => asked.refundId === refundId)),
        } as RefundWithRequests;
      };
      const calls = {
        askWallet: vi.fn<NonNullable<Parameters<typeof createRefundStore>[0]['askWallet']>>(
          async (refundId, { id, seen, amount, from }) => {
            const now = read(refundId);
            if (now.status !== 'requested') throw refused(409, 'refund_not_waiting', { refund: now });
            if (now.amountToSend !== amount) throw refused(409, 'refund_repriced', { refund: now });
            const same = events.find((event) => event.type === 'asked' && event.id === id);
            const over = same && (same.from !== from || same.amount !== amount || !open().includes(same));
            if (over) throw refused(409, 'refund_request_used');
            const strange = open().filter((asked) => asked.id !== id && !seen.includes(asked.id!));
            if (strange.length > 0) {
              const requests = strange.map((asked) => ({ ...requestsOf([asked])[0], refundId: asked.refundId }));
              throw refused(409, 'refund_asked_before', { requests });
            }
            if (!same) events.push({ type: 'asked', id, refundId, from, amount });
            return read(refundId);
          },
        ),
        walletAnswered: vi.fn(async (refundId: string, id: string) => {
          events.push({ type: 'answered', id, refundId });
          return read(refundId);
        }),
        submit: vi.fn(async (refundId: string, params: { txHash: string; from: string; requestId?: string }) => {
          const now = read(refundId);
          if (now.status !== 'requested') throw refused(409, 'refund_not_submittable');
          events.push({ type: 'submitted', id: params.requestId, refundId });
          refunds.set(refundId, { ...refunds.get(refundId)!, status: 'submitted', txHash: params.txHash });
          return read(refundId);
        }),
        get: vi.fn(async (refundId: string) => read(refundId)),
      };
      return { refunds, events, open, calls, asked: () => events.filter(({ type }) => type === 'asked') };
    };
    type Calls = Partial<Parameters<typeof createRefundStore>[0]>;
    /** A window of one browser, on the refund of the invoice. */
    const page = (calls: Calls, handOverStorage: ReturnType<typeof browser> = browser(), of = START) => {
      const store = createRefundStore({
        request: vi.fn(),
        submit: vi.fn(),
        get: vi.fn(),
        withdraw: vi.fn(async () => refund('withdrawn')),
        pollMs: 60_000,
        handOverStorage,
        ...calls,
      });
      store.getState().resume(of.refund, of.instructions);
      return store;
    };
    /** Asks as a page does that told the merchant of the requests in `seen`. */
    const ask = (store: ReturnType<typeof page>, seen: string[] = [], from = WALLET) =>
      store.getState().askWallet!(from, seen);
    const idOf = (asked: Awaited<ReturnType<typeof ask>>) => {
      if (!asked || !('id' in asked)) throw new Error('The wallet was not to be asked');
      return asked.id;
    };

    it('is nothing the store can do unless the app gave it the call', () => {
      expect(page({}).getState().askWallet).toBeNull();
    });

    it('is written down once, with the wallet and what it is asked to send', async () => {
      const { calls, asked } = quasar();
      const store = page(calls);
      const id = idOf(await ask(store));
      expect(asked()).toEqual([{ type: 'asked', id, refundId: 'ref_1', from: WALLET, amount: '10000000' }]);
      // The answer is the refund as it is now: nothing else is read between the button and the wallet
      expect(calls.get).not.toHaveBeenCalled();
      expect(store.getState()).toMatchObject({ phase: 'awaitingTransfer', error: null });
      expect(store.getState().unansweredRequests()).toEqual([{ id, refundId: 'ref_1' }]);
    });

    it('is told to another browser, which asks its wallet once the merchant was told', async () => {
      const { calls, asked } = quasar();
      const first = idOf(await ask(page(calls)));
      const elsewhere = page(calls);
      expect(await ask(elsewhere)).toEqual({ askedBefore: [{ id: first, refundId: 'ref_1' }] });
      expect(asked()).toHaveLength(1);
      // Known from here on, also to the window that goes back to what to refund
      expect(elsewhere.getState().unansweredRequests()).toEqual([{ id: first, refundId: 'ref_1' }]);
      const second = idOf(await ask(elsewhere, [first]));
      expect(asked().map(({ id }) => id)).toEqual([first, second]);
      // Named by a refusal and by the refund, it is one request
      expect(elsewhere.getState().unansweredRequests()).toEqual(
        [first, second].map((id) => ({ id, refundId: 'ref_1' })),
      );
    });

    it('says which transfers of the other requests were other payments, where there are any', async () => {
      const { calls } = quasar();
      const store = page(calls);
      idOf(await store.getState().askWallet!(WALLET, [], []));
      expect(calls.askWallet.mock.lastCall?.[1]).not.toHaveProperty('dismissed');
      const elsewhere = page(calls);
      const [seen] = calls.askWallet.mock.calls.map(([, { id }]) => id);
      idOf(await elsewhere.getState().askWallet!(WALLET, [seen], ['0xother']));
      expect(calls.askWallet.mock.lastCall?.[1]).toMatchObject({ seen: [seen], dismissed: ['0xother'] });
    });

    it('is over everywhere once Quasar tells it no more, also in the browser that made it', async () => {
      const { calls } = quasar();
      const storage = browser();
      const closed = await ask(page(calls, storage));
      const here = page(calls, storage);
      const elsewhere = page(calls);
      await ask(elsewhere);
      for (const store of [here, elsewhere]) expect(store.getState().unansweredRequests()).toHaveLength(1);
      await calls.walletAnswered('ref_1', idOf(closed));
      for (const store of [here, elsewhere]) {
        expect(await store.getState().recheck()).toBe(true);
        expect(store.getState().unansweredRequests()).toEqual([]);
      }
    });

    it('is known to a page that had read the refund before it was made, with a transaction Quasar found for it', async () => {
      const { calls } = quasar();
      const before = { ...START, refund: refund('requested', { amountToSend: '10000000', askedInWallet: [] }) };
      const elsewhere = page(calls, browser(), before);
      const id = idOf(await ask(page(calls)));
      // With the wallet that sent it: whoever records the transaction names that one, not the one connected now
      const told = { id, refundId: 'ref_1', txHash: '0xfound', from: '0xanother', refundStatus: 'requested' };
      const found = { ...told, at: '2026-12-25T10:00:00.000Z', actor: 'u' };
      calls.askWallet.mockRejectedValueOnce(refused(409, 'refund_asked_before', { requests: [found, null, { id }] }));
      expect(await ask(elsewhere)).toEqual({ askedBefore: [told] });
      expect(elsewhere.getState().unansweredRequests()).toEqual([told]);
      expect(await elsewhere.getState().withdraw?.()).toBe(false);
    });

    it('names no wallet without the transaction it sent', async () => {
      const { calls } = quasar();
      const id = `ask${'1'.repeat(20)}`;
      const named = { id, refundId: 'ref_1', from: '0xanother' };
      calls.askWallet.mockRejectedValueOnce(refused(409, 'refund_asked_before', { requests: [named] }));
      expect(await ask(page(calls))).toEqual({ askedBefore: [{ id, refundId: 'ref_1' }] });
    });

    // It left another device maybe, from the wallet of a colleague, and Quasar finds it again: only what the wallet of this
    // page sent has no other record than the browser's
    it.each([
      ['the refund on the page', 'ref_1'],
      ['another refund of the invoice', 'ref_2'],
    ])('keeps no copy in the browser of a transaction Quasar found for %s', async (_, refundId) => {
      const { calls } = quasar();
      const storage = browser();
      const store = page(calls, storage);
      // The page knows of both: a transaction its wallet sent for either would be kept
      store.getState().resume(refund('requested', { id: 'ref_2' }) as never, START.instructions);
      store.getState().resume(refund('requested') as never, START.instructions);
      const id = `ask${'1'.repeat(20)}`;
      const named = { id, refundId, txHash: '0xF0und', from: '0xanother' };
      calls.askWallet.mockRejectedValueOnce(refused(409, 'refund_asked_before', { requests: [named] }));
      await ask(store);
      const kept = () => storage.getItem('quasar-sdk:refundHandOvers') ?? '';
      const sent = { txHash: '0xf0und', from: '0xanother', requestId: id };
      calls.submit.mockImplementationOnce(async () => {
        expect(kept()).not.toMatch(/0xf0und|0xanother/i);
        throw new Error('Failed to fetch');
      });
      expect(await soon(store.getState().submit(sent, refundId))).toBe(false);
      expect(kept()).not.toMatch(/0xf0und|0xanother/i);

      // The wallet of this page sent this one, and nobody else has its hash
      calls.submit.mockRejectedValueOnce(new Error('Failed to fetch'));
      await soon(store.getState().submit({ txHash: '0x5e17', from: '0xmerchant' }, refundId));
      expect(kept()).toMatch(/0x5e17/);
      store.getState().reset();
    });

    // The merchant recorded what Quasar found: no page goes on warning of the request it answers
    it('is over once its transaction is taken, also where Quasar tells of no requests with the answer', async () => {
      const { calls } = quasar();
      const store = page(calls);
      const id = `ask${'1'.repeat(20)}`;
      const named = { id, refundId: 'ref_1', txHash: '0xfound', from: '0xanother' };
      calls.askWallet.mockRejectedValueOnce(refused(409, 'refund_asked_before', { requests: [named] }));
      await ask(store);
      calls.submit.mockResolvedValueOnce(refund('submitted', { txHash: '0xfound' }) as never);
      expect(await store.getState().submit({ txHash: '0xfound', from: '0xanother', requestId: id })).toBe(true);
      expect(calls.submit).toHaveBeenLastCalledWith('ref_1', { txHash: '0xfound', from: '0xanother', requestId: id });
      expect(store.getState().unansweredRequests()).toEqual([]);
      store.getState().reset();
    });

    // Its refund was taken back, and the wallet can still send it beside the one asked for in its place
    it('of another refund of the invoice is still told once this one is sent', async () => {
      const of = quasar();
      of.refunds.set('ref_2', refund('requested', { id: 'ref_2', amountToSend: '10000000' }));
      const first = idOf(await ask(page(of.calls)));
      of.refunds.set('ref_1', refund('withdrawn'));
      const instead = page(of.calls, browser(), { ...START, refund: refund('requested', { id: 'ref_2' }) });
      expect(await ask(instead)).toEqual({ askedBefore: [{ id: first, refundId: 'ref_1' }] });
      const id = idOf(await ask(instead, [first]));
      expect(await instead.getState().submit({ txHash: '0xsent', from: WALLET, requestId: id })).toBe(true);
      expect(instead.getState().unansweredRequests()).toEqual([{ id: first, refundId: 'ref_1' }]);
      instead.getState().reset();
    });

    it('asks one wallet of two administrators who press at the same moment', async () => {
      const { calls, asked } = quasar();
      const answers = await Promise.all([ask(page(calls)), ask(page(calls))]);
      expect(answers.filter((answer) => answer && 'id' in answer)).toHaveLength(1);
      expect(asked()).toHaveLength(1);
    });

    it('is over once the wallet refused it: another browser is told nothing', async () => {
      const { calls, open } = quasar();
      const store = page(calls);
      const asked = await ask(store);
      if (!asked || !('id' in asked)) throw new Error('The wallet was not to be asked');
      asked.answered();
      // At once on this page, whether or not Quasar heard of it
      expect(store.getState().unansweredRequests()).toEqual([]);
      await vi.waitFor(() => expect(open()).toEqual([]));
      idOf(await ask(page(calls)));
    });

    it('does not hold the page while Quasar does not hear that the wallet refused', async () => {
      const { calls } = quasar();
      // No mock: one handles what it rejects with by itself
      const walletAnswered = async () => {
        throw new Error('No network');
      };
      const unhandled = vi.fn();
      process.once('unhandledRejection', unhandled);
      const store = page({ ...calls, walletAnswered });
      const asked = await ask(store);
      if (asked && 'id' in asked) asked.answered();
      await new Promise((done) => setTimeout(done, 5));
      process.off('unhandledRejection', unhandled);
      expect(unhandled).not.toHaveBeenCalled();
      expect(store.getState()).toMatchObject({ phase: 'awaitingTransfer', error: null });
    });

    // Both could leave: the second was sent on purpose, while the first is still open in the phone
    it('is over with the transaction it answered, and leaves another one of the refund open', async () => {
      const { calls, open } = quasar();
      const first = idOf(await ask(page(calls)));
      const store = page(calls);
      const second = idOf(await ask(store, [first]));
      expect(await store.getState().submit({ txHash: '0xsent', from: WALLET, requestId: second })).toBe(true);
      expect(calls.submit).toHaveBeenLastCalledWith('ref_1', { txHash: '0xsent', from: WALLET, requestId: second });
      expect(open().map(({ id }) => id)).toEqual([first]);
      expect(store.getState()).toMatchObject({ phase: 'confirming' });
      expect(store.getState().unansweredRequests()).toEqual([{ id: first, refundId: 'ref_1' }]);
      store.getState().reset();
    });

    it('is named again by a page that hands over what the closed one sent', async () => {
      const { calls, events } = quasar();
      const storage = browser();
      const closed = page({ ...calls, submit: vi.fn().mockRejectedValue(new Error('No network')) }, storage);
      const id = idOf(await ask(closed));
      expect(await soon(closed.getState().submit({ txHash: '0xsent', from: WALLET, requestId: id }))).toBe(false);
      // Nothing more is kept of the transaction than before
      expect(Object.keys(JSON.parse(storage.items.get('quasar-sdk:refundHandOvers')!)[0]).sort()).toEqual(
        ['from', 'instructions', 'invoiceId', 'refundId', 'txHash'].sort(),
      );
      const reloaded = page(calls, storage);
      expect(await soon(reloaded.getState().submit(reloaded.getState().sentTransaction!))).toBe(true);
      expect(events.at(-1)).toMatchObject({ type: 'submitted', id });
      expect(storage.items.has(KEY)).toBe(false);
      reloaded.getState().reset();
    });

    // Quasar tells of the other one, to every browser: what this one keeps names a request with the hash of a closed page
    it('leaves the browser once Quasar has the transaction of the refund, or refused it for good', async () => {
      const { calls, open } = quasar();
      const storage = browser();
      const first = idOf(await ask(page(calls, storage)));
      const store = page(calls, storage);
      const second = idOf(await ask(store, [first]));
      expect(JSON.parse(storage.items.get(KEY)!)).toHaveLength(2);
      calls.submit.mockRejectedValueOnce(refused(409, 'refund_from_buyer'));
      await store.getState().submit({ txHash: '0xrefused', from: WALLET, requestId: second });
      expect(JSON.parse(storage.items.get(KEY)!)).toMatchObject([{ id: first }]);
      // The money may have left all the same: Quasar goes on telling of it
      expect(open()).toHaveLength(2);
      const third = idOf(await ask(store, [first, second]));
      expect(await store.getState().submit({ txHash: '0xsent', from: WALLET, requestId: third })).toBe(true);
      expect(storage.items.has(KEY)).toBe(false);
      expect(store.getState().unansweredRequests()).toEqual([first, second].map((id) => ({ id, refundId: 'ref_1' })));
      store.getState().reset();
    });

    // Typed in from the wallet, the transaction is of the refund, and nobody says which request it answered
    it('closes every request of the refund when its transaction came another way', async () => {
      const { calls, open } = quasar();
      const [first] = [idOf(await ask(page(calls)))];
      const store = page(calls);
      await ask(store, [first]);
      expect(open()).toHaveLength(2);
      expect(await store.getState().submit({ txHash: '0xtyped', from: WALLET })).toBe(true);
      expect(calls.submit).toHaveBeenLastCalledWith('ref_1', { txHash: '0xtyped', from: WALLET });
      expect(open()).toEqual([]);
      expect(store.getState().unansweredRequests()).toEqual([]);
      store.getState().reset();
    });

    it('keeps its refund from being taken back in any browser', async () => {
      const { calls } = quasar();
      await ask(page(calls));
      const elsewhere = page(calls);
      await ask(elsewhere);
      expect(await elsewhere.getState().withdraw?.()).toBe(false);
    });

    describe('when Quasar did not answer', () => {
      const lost = (of: ReturnType<typeof quasar>, { heard }: { heard: boolean }) =>
        vi.fn(async (...args: Parameters<typeof of.calls.askWallet>) => {
          if (heard) await of.calls.askWallet(...args);
          throw new Error('No network');
        });

      it.each([true, false])(
        'asks no wallet, and says the same request once more on the next press (heard: %s)',
        async (heard) => {
          const of = quasar();
          const calls = { ...of.calls, askWallet: lost(of, { heard }) as (typeof of.calls)['askWallet'] };
          const store = page(calls);
          expect(await ask(store)).toBeNull();
          expect(store.getState()).toMatchObject({ phase: 'awaitingTransfer', error: { code: 'request_failed' } });
          const [[, { id }]] = calls.askWallet.mock.calls;
          calls.askWallet.mockImplementation(of.calls.askWallet);
          // Under a new ID Quasar would warn the merchant of a request no wallet ever saw
          expect(idOf(await ask(store))).toBe(id);
          expect(of.asked()).toHaveLength(1);
          expect(store.getState().error).toBeNull();
        },
      );

      it('is refused as anew when the refund was sent from elsewhere meanwhile', async () => {
        const of = quasar();
        const calls = { ...of.calls, askWallet: lost(of, { heard: true }) as (typeof of.calls)['askWallet'] };
        const store = page(calls);
        await ask(store);
        const [first] = of.asked();
        const elsewhere = page(of.calls);
        const second = idOf(await ask(elsewhere, [first.id!]));
        await elsewhere.getState().submit({ txHash: '0xother', from: WALLET, requestId: second });
        elsewhere.getState().reset();
        calls.askWallet.mockImplementation(of.calls.askWallet);
        expect(await ask(store)).toBeNull();
        expect(store.getState()).toMatchObject({ phase: 'confirming', refund: { txHash: '0xother' }, error: null });
        // No wallet has the request of this page: nobody is told to refuse it there
        expect(store.getState().unansweredRequests()).toEqual([]);
        await vi.waitFor(() => expect(of.open()).toEqual([]));
        store.getState().reset();
      });

      it('says that no wallet was asked when the page left the refund meanwhile', async () => {
        const of = quasar();
        const calls = { ...of.calls, askWallet: lost(of, { heard: true }) as (typeof of.calls)['askWallet'] };
        const store = page(calls);
        const asking = ask(store);
        store.getState().reset();
        expect(await asking).toBeNull();
        await vi.waitFor(() => expect(of.calls.walletAnswered).toHaveBeenCalledOnce());
        expect(of.open()).toEqual([]);
      });

      it('says of a request another browser made meanwhile, and keeps its own for the next press', async () => {
        const of = quasar();
        const calls = { ...of.calls, askWallet: lost(of, { heard: true }) as (typeof of.calls)['askWallet'] };
        const store = page(calls);
        await ask(store);
        const [own] = of.asked();
        const other = idOf(await ask(page(of.calls), [own.id!]));
        calls.askWallet.mockImplementation(of.calls.askWallet);
        expect(await ask(store)).toEqual({ askedBefore: [{ id: other, refundId: 'ref_1' }] });
        expect(idOf(await ask(store, [other]))).toBe(own.id);
        expect(of.asked()).toHaveLength(2);
      });

      // The search of Quasar would look for a transfer from the wallet of the first request
      it('closes the request no wallet saw when another wallet or another amount is asked next', async () => {
        const of = quasar();
        const calls = { ...of.calls, askWallet: lost(of, { heard: true }) as (typeof of.calls)['askWallet'] };
        const store = page(calls);
        await ask(store);
        const [first] = of.asked();
        calls.askWallet.mockImplementation(of.calls.askWallet);
        const second = idOf(await ask(store, [first.id!], '0xanother'));
        expect(second).not.toBe(first.id);
        expect(of.asked().at(-1)).toMatchObject({ id: second, from: '0xanother' });
        await vi.waitFor(() => expect(of.open().map(({ id }) => id)).toEqual([second]));
      });

      // The two calls travel side by side: Quasar would warn of the first request, and the merchant would look for it in vain
      it('has nobody look into a wallet for the request no wallet saw, when the word of it is late', async () => {
        const of = quasar();
        const calls = {
          ...of.calls,
          askWallet: lost(of, { heard: true }) as (typeof of.calls)['askWallet'],
          walletAnswered: vi.fn(() => new Promise<never>(() => {})),
        };
        const store = page(calls);
        await ask(store);
        const [first] = of.asked();
        calls.askWallet.mockImplementation(of.calls.askWallet);
        const second = idOf(await ask(store, [], '0xanother'));
        expect(of.asked().at(-1)).toMatchObject({ id: second, from: '0xanother' });
        expect(calls.walletAnswered).toHaveBeenCalledWith('ref_1', first.id);
      });
    });

    it('takes another ID where Quasar has an answer to this one already, in the same press', async () => {
      const of = quasar();
      let first = true;
      const askWallet = vi.fn(async (...args: Parameters<typeof of.calls.askWallet>) => {
        if (!first) return of.calls.askWallet(...args);
        first = false;
        throw refused(409, 'refund_request_used');
      });
      const id = idOf(await ask(page({ ...of.calls, askWallet })));
      const [[, { id: used }]] = askWallet.mock.calls;
      expect(id).not.toBe(used);
      expect(of.asked().map((asked) => asked.id)).toEqual([id]);
      // Never for ever: an engine that takes none is told as a refusal
      const never = page({ ...of.calls, askWallet: vi.fn().mockRejectedValue(refused(409, 'refund_request_used')) });
      expect(await ask(never)).toBeNull();
      expect(never.getState().error).toMatchObject({ code: 'refund_request_used' });
    });

    it('asks no wallet for an amount Quasar priced again, and shows the new one', async () => {
      const { calls, refunds, asked } = quasar();
      refunds.set('ref_1', refund('requested', { amountToSend: '9000000' }));
      const store = page(calls);
      expect(await ask(store)).toBeNull();
      expect(store.getState()).toMatchObject({
        phase: 'awaitingTransfer',
        error: { code: 'refund_repriced' },
        instructions: { amount: '9000000' },
      });
      expect(asked()).toEqual([]);
      idOf(await ask(store));
      expect(asked()).toMatchObject([{ amount: '9000000' }]);
      // Quasar wrote nothing of the first one down
      expect(calls.walletAnswered).not.toHaveBeenCalled();
    });

    it.each([
      ['withdrawn', 'failed'],
      ['submitted', 'confirming'],
      ['confirmed', 'confirmed'],
    ] as const)('asks no wallet for a refund that is %s, and shows it', async (status, phase) => {
      const { calls, refunds, asked } = quasar();
      refunds.set('ref_1', refund(status));
      const store = page(calls);
      expect(await ask(store)).toBeNull();
      expect(store.getState()).toMatchObject({ phase, refund: { status }, error: null });
      expect(asked()).toEqual([]);
      store.getState().reset();
    });

    it.each(['refund_not_waiting', 'refund_repriced'])('reads the refund where %s does not show it', async (code) => {
      const { calls } = quasar();
      calls.get.mockResolvedValue(refund('requested', { amountToSend: '9000000', askedInWallet: [] }));
      const store = page({ ...calls, askWallet: vi.fn().mockRejectedValue(refused(409, code)) });
      expect(await ask(store)).toBeNull();
      expect(store.getState()).toMatchObject({
        instructions: { amount: '9000000' },
        error: { code: 'refund_repriced' },
      });
    });

    it('says why Quasar keeps the wallet from being asked, and asks it nothing', async () => {
      const { calls } = quasar();
      const store = page({ ...calls, askWallet: vi.fn().mockRejectedValue(refused(409, 'refund_operation_open')) });
      expect(await ask(store)).toBeNull();
      expect(store.getState()).toMatchObject({ phase: 'awaitingTransfer', error: { code: 'refund_operation_open' } });
    });

    it('hands over what a wallet sent before, and asks no wallet then', async () => {
      const { calls, asked } = quasar();
      const storage = browser();
      const sent = { txHash: '0xsent', from: WALLET };
      const closed = page({ submit: vi.fn().mockRejectedValue(new Error('No network')) }, storage);
      const store = page(calls, storage);
      await soon(closed.getState().submit(sent));
      expect(await ask(store)).toBeNull();
      expect(store.getState().sentTransaction).toEqual(sent);
      expect(asked()).toEqual([]);
    });

    it('leaves alone a refund the store took meanwhile, and tells Quasar that no wallet was asked', async () => {
      const { calls, open } = quasar();
      const store = page(calls);
      const asking = ask(store);
      store.getState().reset();
      expect(await asking).toBeNull();
      expect(store.getState()).toMatchObject({ phase: 'idle', refund: null });
      await vi.waitFor(() => expect(open()).toEqual([]));
    });

    describe('where Quasar does not know of such requests yet', () => {
      // A dashboard refuses an action that is not on its list with a code of its own, and an engine a path it lacks with none
      it.each([undefined, 'not_found'])(
        'asks as before, and keeps the request in this browser (code: %s)',
        async (code) => {
          const storage = browser();
          const strict = vi.fn(async (_id: string, params: object) => {
            if ('requestId' in params) throw refused(400, 'invalid_request');
            return refund('submitted');
          });
          const old = {
            askWallet: vi.fn().mockRejectedValue(refused(404, code)),
            walletAnswered: vi.fn(),
            submit: strict,
            get: vi.fn().mockResolvedValue(refund('requested')),
          };
          const store = page(old, storage);
          const id = idOf(await ask(store));
          // Read again first, as nothing else says that the refund still waits
          expect(old.get).toHaveBeenCalledTimes(1);
          expect(store.getState().error).toBeNull();
          expect(JSON.parse(storage.items.get(KEY)!)).toMatchObject([{ id, refundId: 'ref_1' }]);
          const next = page(old, storage);
          expect(await ask(next)).toEqual({ askedBefore: [{ id, refundId: 'ref_1' }] });
          // The merchant looked: the wallet is asked with the next press, and declines
          const again = await ask(next, [id]);
          if (!again || !('answered' in again)) throw new Error('The wallet was to be asked');
          expect(again.id).not.toBe(id);
          again.answered();
          expect(await store.getState().submit({ txHash: '0xsent', from: WALLET, requestId: id })).toBe(true);
          expect(strict).toHaveBeenLastCalledWith('ref_1', { txHash: '0xsent', from: WALLET });
          expect(storage.items.has(KEY)).toBe(false);
          store.getState().reset();
        },
      );

      it('asks no wallet when the refund cannot be read either', async () => {
        const storage = browser();
        const store = page(
          { askWallet: vi.fn().mockRejectedValue(refused(404)), get: vi.fn().mockRejectedValue(new Error('No')) },
          storage,
        );
        expect(await ask(store)).toBeNull();
        expect(store.getState().error).toMatchObject({ code: 'request_failed' });
        expect(storage.items.has(KEY)).toBe(false);
      });

      it('takes a refund Quasar does not have for that, and not for an older Quasar', async () => {
        const get = vi.fn();
        const store = page({ askWallet: vi.fn().mockRejectedValue(refused(404, 'refund_not_found')), get });
        expect(await ask(store)).toBeNull();
        expect(store.getState().error).toMatchObject({ code: 'refund_not_found' });
        expect(get).not.toHaveBeenCalled();
      });

      // Refused for the ID alone, the hash of money that had left was forgotten with the refusal
      it('hands the transaction over without its request when Quasar went back to such a version meanwhile', async () => {
        const { calls } = quasar();
        const submit = vi.fn(async (_id: string, params: object) => {
          if ('requestId' in params) throw refused(400, 'invalid_request');
          return refund('submitted');
        });
        const store = page({ ...calls, submit });
        const id = idOf(await ask(store));
        expect(await store.getState().submit({ txHash: '0xsent', from: WALLET, requestId: id })).toBe(true);
        expect(submit.mock.calls.map(([, params]) => 'requestId' in params)).toEqual([true, false]);
        store.getState().reset();
      });
    });
  });

  // A dashboard answers an action it does not know with a 404 and a code of its own: the hash went with the refusal
  it('keeps what a wallet sent while a 404 does not say that the refund is gone', async () => {
    const answer = (code?: string) => vi.fn().mockRejectedValue(Object.assign(new Error('No'), { status: 404, code }));
    for (const code of [undefined, 'not_found']) {
      const store = createRefundStore({ request: vi.fn(), submit: answer(code), get: vi.fn(), handOverStorage: null });
      store.getState().resume(START.refund, START.instructions);
      expect(await soon(store.getState().submit({ txHash: '0xsent', from: '0xmerchant' }))).toBe(false);
      expect(store.getState().sentTransaction, code).toMatchObject({ txHash: '0xsent' });
    }
  });

  // A refund asked for holds its amount until it goes out: a window without this left the merchant with the amount they typed
  describe('withdraw, for another refund in its place', () => {
    const refusedWith = (code: string) => Object.assign(new Error(code), { status: 409, code });
    const started = async (calls: Partial<Parameters<typeof createRefundStore>[0]> = {}) => {
      const request = vi.fn().mockResolvedValue(START);
      const store = createRefundStore({
        request,
        submit: vi.fn().mockRejectedValue(new Error('Quasar did not answer')),
        get: vi.fn().mockResolvedValue(refund('requested')),
        withdraw: vi.fn().mockResolvedValue(refund('withdrawn')),
        pollMs: 60_000,
        handOverStorage: null,
        ...calls,
      });
      await store.getState().start('inv_1', { amount: '10.00' });
      return { store, request };
    };
    const NOTHING_HELD = { phase: 'idle', refund: null, instructions: null, askedWith: null, error: null };

    it('takes back the refund that waits, and another one can be asked for', async () => {
      const withdraw = vi.fn().mockResolvedValue(refund('withdrawn'));
      const { store, request } = await started({ withdraw });
      expect(await store.getState().withdraw?.()).toBe(true);
      expect(withdraw).toHaveBeenCalledExactlyOnceWith('ref_1');
      expect(store.getState()).toMatchObject(NOTHING_HELD);

      expect(await store.getState().start('inv_1', { amount: '4.00' })).toBe(true);
      expect(request).toHaveBeenLastCalledWith('inv_1', { amount: '4.00' });
    });

    it('is nothing the store can do unless the app gave it the call', async () => {
      const { store } = await started({ withdraw: undefined });
      expect(store.getState().withdraw).toBeNull();
    });

    it('takes back nothing the wallet has sent, and nothing that does not wait for its transaction', async () => {
      const withdraw = vi.fn();
      const sent = { txHash: '0xsent', from: '0xmerchant' };
      const { store } = await started({ withdraw });
      await soon(store.getState().submit(sent));
      expect(store.getState()).toMatchObject({ phase: 'awaitingTransfer', sentTransaction: sent });
      expect(await store.getState().withdraw?.()).toBe(false);
      store.getState().reset();
      expect(await store.getState().withdraw?.()).toBe(false);

      const taken = await started({ withdraw, submit: vi.fn().mockResolvedValue(refund('submitted')) });
      await soon(taken.store.getState().submit(sent));
      expect(taken.store.getState()).toMatchObject({ phase: 'confirming', sentTransaction: null });
      expect(await taken.store.getState().withdraw?.()).toBe(false);
      taken.store.getState().reset();
      expect(withdraw).not.toHaveBeenCalled();
    });

    it('stays with the refund and says why while Quasar does not answer', async () => {
      const { store } = await started({ withdraw: vi.fn().mockRejectedValue(new Error('network')) });
      expect(await store.getState().withdraw?.()).toBe(false);
      expect(store.getState()).toMatchObject({
        phase: 'awaitingTransfer',
        refund: { id: 'ref_1' },
        error: { code: 'request_failed' },
      });
    });

    it('stays with a refund Quasar keeps, and says why, through a Server Action too', async () => {
      for (const withdraw of [
        vi.fn().mockRejectedValue(refusedWith('refund_operation_open')),
        vi.fn().mockResolvedValue({ refused: { code: 'refund_operation_open', message: 'Under way', status: 409 } }),
      ]) {
        const { store } = await started({ withdraw });
        expect(await store.getState().withdraw?.()).toBe(false);
        expect(store.getState()).toMatchObject({
          phase: 'awaitingTransfer',
          refund: { id: 'ref_1' },
          error: { code: 'refund_operation_open' },
        });
      }
    });

    it('shows what became of a refund that no longer waits: sent from another tab, it is followed', async () => {
      const { store } = await started({
        withdraw: vi.fn().mockRejectedValue(refusedWith('refund_not_waiting')),
        get: vi.fn().mockResolvedValue(refund('submitted', { txHash: '0xfeed' })),
      });
      expect(await store.getState().withdraw?.()).toBe(false);
      expect(store.getState()).toMatchObject({ phase: 'confirming', refund: { txHash: '0xfeed' }, error: null });
      store.getState().reset();
    });

    // What the merchant wanted is done: "you took the refund back" would be one more screen with no way to the amount
    it.each([
      ['with a status of its own', refund('withdrawn')],
      ['as a failed one, by an engine without that status', refund('failed', { failureReason: 'withdrawn' })],
    ])('goes on when somebody else took it back first (%s)', async (_which, now) => {
      const { store } = await started({
        withdraw: vi.fn().mockRejectedValue(refusedWith('refund_not_waiting')),
        get: vi.fn().mockResolvedValue(now),
      });
      expect(await store.getState().withdraw?.()).toBe(true);
      expect(store.getState()).toMatchObject(NOTHING_HELD);
    });

    it('leaves alone a refund the store took meanwhile', async () => {
      for (const answer of [refund('withdrawn'), refusedWith('refund_operation_open')]) {
        let end: () => void = () => undefined;
        const { store } = await started({
          withdraw: () =>
            new Promise(
              (resolve, reject) => (end = () => (answer instanceof Error ? reject(answer) : resolve(answer))),
            ),
        });
        const asked = store.getState().withdraw?.();
        store.getState().resume(refund('requested', { id: 'ref_2' }), START.instructions);
        end();
        await asked;
        expect(store.getState()).toMatchObject({ phase: 'awaitingTransfer', refund: { id: 'ref_2' }, error: null });
      }
    });
  });

  it('asks for a refund, takes its transaction and follows it until confirmed', async () => {
    vi.useFakeTimers();
    const request = vi.fn().mockResolvedValue(START);
    const submit = vi.fn().mockResolvedValue(refund('submitted', { txHash: '0xfeed' }));
    const get = vi
      .fn()
      .mockResolvedValueOnce(refund('submitted'))
      .mockResolvedValueOnce(refund('confirmed', { creditNoteNumber: 'CN-2026-1' }));
    const store = createRefundStore({ request, submit, get, pollMs: 1_000 });
    expect(store.getState().phase).toBe('idle');

    expect(await store.getState().start('inv_1', { amount: '10.00', reason: 'Partial refund' })).toBe(true);
    expect(request).toHaveBeenCalledWith('inv_1', { amount: '10.00', reason: 'Partial refund' });
    expect(store.getState()).toMatchObject({ phase: 'awaitingTransfer', instructions: START.instructions });

    // The merchant's wallet sends instructions.amount of the token to instructions.to, then:
    expect(await store.getState().submit({ txHash: '0xfeed', from: '0x9' })).toBe(true);
    expect(submit).toHaveBeenCalledWith('ref_1', { txHash: '0xfeed', from: '0x9' });
    expect(store.getState().phase).toBe('confirming');

    await vi.advanceTimersByTimeAsync(1_000);
    expect(store.getState().phase).toBe('confirming');
    await vi.advanceTimersByTimeAsync(1_000);
    expect(store.getState()).toMatchObject({ phase: 'confirmed', refund: { creditNoteNumber: 'CN-2026-1' } });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(get).toHaveBeenCalledTimes(2);
  });

  it('picks up a refund still waiting for its transaction, and reports a failed one', async () => {
    vi.useFakeTimers();
    const get = vi.fn().mockResolvedValue(refund('failed', { failureReason: 'wrong_amount' }));
    const store = createRefundStore({
      request: vi.fn(),
      submit: vi.fn().mockResolvedValue(refund('submitted')),
      get,
      pollMs: 1_000,
    });
    store.getState().resume(refund('requested'), START.instructions);
    expect(store.getState().phase).toBe('awaitingTransfer');
    await store.getState().submit({ txHash: '0xfeed', from: '0x9' });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(store.getState()).toMatchObject({ phase: 'failed', refund: { failureReason: 'wrong_amount' } });
  });

  // `withdrawn` ends a refund like `failed` does: read as "not final yet", it would be asked for every few seconds for good
  it('stops reading a refund that reads as withdrawn', async () => {
    vi.useFakeTimers();
    const get = vi.fn().mockResolvedValue(refund('withdrawn'));
    const store = createRefundStore({
      request: vi.fn(),
      submit: vi.fn().mockResolvedValue(refund('submitted')),
      get,
      pollMs: 1_000,
    });
    store.getState().resume(refund('requested'), START.instructions);
    await store.getState().submit({ txHash: '0xfeed', from: '0x9' });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(store.getState()).toMatchObject({ phase: 'failed', refund: { status: 'withdrawn' } });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('passes on the other invoice a refusal names', async () => {
    const refusal = new QuasarSDKError('[Quasar SDK] Request Failed (409): Not refundable', 409, new Error('x'), {
      code: 'invoice_not_refundable',
      details: { invoice: 'inv_2' },
    });
    const store = createRefundStore({
      request: vi.fn().mockRejectedValue(refusal),
      submit: vi.fn(),
      get: vi.fn(),
    });
    expect(await store.getState().start('inv_1')).toBe(false);
    expect(store.getState()).toMatchObject({
      phase: 'idle',
      error: { code: 'invoice_not_refundable', status: 409, otherInvoice: 'inv_2' },
    });
  });

  // Quasar prepares no refund to a contract on its own, nor to an address a FinCEN special measure or the list of the
  // app names: it refuses with what it needs to know, and the merchant answers with the same refund
  describe('where a refund goes, when Quasar asks for it first', () => {
    const POOL = '0x1111111111111111111111111111111111111111';
    const LISTED = '0x4444444444444444444444444444444444444444';
    const BUYER = '0x3333333333333333333333333333333333333333';
    const asks = (details?: Record<string, unknown>) =>
      new QuasarSDKError('[Quasar SDK] Request Failed (409): Say where it goes', 409, new Error('x'), {
        code: 'refund_destination_required',
        details,
      });
    const fromContract = () => asks({ sender: POOL, reason: 'sender_is_contract' });
    const measure = (institution: unknown) => ({ version: 1, network: 'evm', measure: { id: 'example', institution } });
    const listed = (extra: Record<string, unknown> = {}) =>
      asks({
        reason: 'special_measure',
        destination: LISTED,
        reasons: ['fincen:example'],
        measures: [measure('Example Exchange')],
        ...extra,
      });
    const refusal = (code: string, status = 409) => new QuasarSDKError(code, status, new Error('x'), { code });
    const storeOf = (calls: Partial<Parameters<typeof createRefundStore>[0]>) =>
      createRefundStore({ request: vi.fn(), submit: vi.fn(), get: vi.fn(), handOverStorage: null, ...calls });
    const PARAMS = { amount: '5.00', mode: 'fiat_value', reason: 'Order cancelled' } as const;

    it('keeps what Quasar asks of a payment a contract sent, with the refund it was asked about', async () => {
      const store = storeOf({ request: vi.fn().mockRejectedValue(fromContract()) });
      expect(store.getState().question).toBeNull();
      expect(await store.getState().start('inv_1', PARAMS)).toBe(false);
      expect(store.getState()).toMatchObject({ phase: 'idle', error: { code: 'refund_destination_required' } });
      expect(store.getState().question).toEqual({
        invoiceId: 'inv_1',
        params: PARAMS,
        reason: 'sender_is_contract',
        sender: POOL,
        reasons: [],
        institutions: [],
      });
    });

    it('asks from a preview too, and says what there is to confirm for an address special measures list', async () => {
      const twice = {
        reasons: ['fincen:example', 'fincen:example-2', 7],
        measures: [measure('Example Exchange'), null, {}],
      };
      twice.measures.push(measure('Example Exchange'), measure('Another'));
      const store = storeOf({ preview: vi.fn().mockRejectedValue(listed(twice)) });
      expect(await store.getState().preview('inv_1', PARAMS)).toBeNull();
      expect(store.getState().question).toEqual({
        invoiceId: 'inv_1',
        params: PARAMS,
        reason: 'special_measure',
        destination: LISTED,
        reasons: ['fincen:example', 'fincen:example-2'],
        // One measure names one institution, and two may name the same one
        institutions: ['Example Exchange', 'Another'],
      });
    });

    it('says since when the list of the app holds the address', async () => {
      const own = {
        reason: 'merchant_list',
        reasons: ['merchant:listed'],
        measures: [],
        listedAt: '2026-12-01T09:30:00.000Z',
      };
      const store = storeOf({ request: vi.fn().mockRejectedValue(listed(own)) });
      await store.getState().start('inv_1');
      expect(store.getState().question).toMatchObject({
        reason: 'merchant_list',
        destination: LISTED,
        reasons: ['merchant:listed'],
        institutions: [],
        listedAt: '2026-12-01T09:30:00.000Z',
      });

      // A date nothing can read is none: a page that formats it would break on it
      const unread = storeOf({ request: vi.fn().mockRejectedValue(listed({ ...own, listedAt: 'last week' })) });
      await unread.getState().start('inv_1');
      expect(unread.getState().question).toMatchObject({ reason: 'merchant_list' });
      expect(unread.getState().question).not.toHaveProperty('listedAt');
    });

    // React passes the browser what an action returns and nothing of what it throws: without the details of the refusal
    // the page learned that Quasar refused, and not what it asked
    it('comes through a Server Action, with the other invoice a refusal names', async () => {
      const through = (error: QuasarSDKError) => {
        const action = refundAction(async (): Promise<RefundStart> => Promise.reject(error));
        return async () => JSON.parse(JSON.stringify(await action()));
      };
      const store = storeOf({ request: through(fromContract()) });
      await store.getState().start('inv_1');
      expect(store.getState().question).toMatchObject({ reason: 'sender_is_contract', sender: POOL });

      const named = new QuasarSDKError('x', 409, new Error('x'), {
        code: 'invoice_not_refundable',
        details: { invoice: 'inv_2' },
      });
      const replaced = storeOf({ request: through(named) });
      await replaced.getState().start('inv_1');
      expect(replaced.getState().error).toMatchObject({ code: 'invoice_not_refundable', otherInvoice: 'inv_2' });
    });

    it("comes from the app's own route, in the words the app gave", async () => {
      const told = Object.assign(new Error('Say where it goes'), {
        code: 'refund_destination_required',
        status: 409,
        text: 'In the language of the reader',
        details: { sender: POOL, reason: 'sender_is_contract' },
      });
      const store = storeOf({ request: vi.fn().mockRejectedValue(told) });
      await store.getState().start('inv_1');
      expect(store.getState().question).toMatchObject({ sender: POOL, text: 'In the language of the reader' });
    });

    it.each([
      ['a route that passes no details on', undefined],
      ['details that name no reason', { sender: POOL }],
    ])('asks nothing of %s: the refusal is all it knows', async (_, details) => {
      const store = storeOf({ request: vi.fn().mockRejectedValue(asks(details)) });
      await store.getState().start('inv_1');
      expect(store.getState()).toMatchObject({ question: null, error: { code: 'refund_destination_required' } });
    });

    // An address answers whatever Quasar asks: left without the question, a page made with an older version of this
    // package had nowhere to give one, and the refund could not go on
    it('asks for an address where it does not know the reason, and for nothing to confirm', async () => {
      const later = { reason: 'new_reason', sender: POOL, destination: LISTED, reasons: ['new:reason'] };
      const store = storeOf({ request: vi.fn().mockRejectedValue(asks(later)) });
      await store.getState().start('inv_1', PARAMS);
      expect(store.getState().question).toEqual({
        invoiceId: 'inv_1',
        params: PARAMS,
        reason: 'unknown',
        reasons: [],
        institutions: [],
      });
    });

    describe('of a payment that came from several wallets', () => {
      const several = (extra: Record<string, unknown> = {}) =>
        asks({
          reason: 'several_senders',
          accounts: 3,
          senders: [{ address: BUYER, amount: '30000000' }, { address: LISTED }, { address: POOL, contract: true }],
          symbol: 'USDC',
          decimals: 6,
          ...extra,
        });
      const askedBy = async (refusal: QuasarSDKError) => {
        const store = storeOf({ request: vi.fn().mockRejectedValue(refusal) });
        await store.getState().start('inv_1', PARAMS);
        return store.getState().question;
      };

      it('names the wallets, what each sent where Quasar knows it, and which one is a contract', async () => {
        expect(await askedBy(several())).toEqual({
          invoiceId: 'inv_1',
          params: PARAMS,
          reason: 'several_senders',
          accounts: 3,
          senders: [{ address: BUYER, amount: '30000000' }, { address: LISTED }, { address: POOL, contract: true }],
          symbol: 'USDC',
          decimals: 6,
          reasons: [],
          institutions: [],
        });
      });

      // The page formats an amount with the asset it is of: half of that breaks it, or shows another number
      it('leaves out what it cannot read, and never a wallet with it', async () => {
        const senders = [
          { address: BUYER, amount: '-1', contract: 'yes' },
          { address: LISTED, amount: 30 },
          null,
          { amount: '5' },
          { address: '' },
        ];
        expect((await askedBy(several({ senders })))?.senders).toEqual([{ address: BUYER }, { address: LISTED }]);
        for (const unread of [{ symbol: undefined }, { decimals: 1.5 }, { decimals: '6' }, { decimals: -1 }]) {
          const question = await askedBy(several(unread));
          expect(question?.senders?.map(({ address }) => address)).toEqual([BUYER, LISTED, POOL]);
          expect(question?.senders?.some((sender) => 'amount' in sender)).toBe(false);
          expect(question).not.toHaveProperty('symbol');
          expect(question).not.toHaveProperty('decimals');
        }
      });

      it.each([
        ['left out', undefined],
        ['less than the wallets it names', 1],
        ['no number', 'three'],
      ])('counts the wallets it names where their number is %s', async (_, accounts) => {
        expect(await askedBy(several({ accounts }))).toMatchObject({ accounts: 3 });
      });

      // One on review goes back whole: a page that says how to refund each address would promise what Quasar refuses
      it('says where the refund can only be of the whole payment', async () => {
        expect(await askedBy(several({ mustBeWhole: true }))).toMatchObject({ mustBeWhole: true });
        expect(await askedBy(several({ mustBeWhole: 'no' }))).not.toHaveProperty('mustBeWhole');
      });

      it('is answered with one of them as with any address', async () => {
        const question = await askedBy(several());
        expect(answerRefundQuestion(question!, LISTED)).toEqual({ ...PARAMS, to: LISTED });
      });
    });

    it('stays while its answer is refused for another reason, which the page shows on it', async () => {
      const request = vi.fn().mockRejectedValueOnce(fromContract());
      const preview = vi.fn().mockRejectedValueOnce(refusal('refund_destination_invalid', 400));
      const store = storeOf({ request, preview });
      await store.getState().start('inv_1', PARAMS);
      const { question } = store.getState();
      expect(question).toMatchObject({ reason: 'sender_is_contract' });
      const asked = store.getState().preview('inv_1', { ...PARAMS, to: 'not an address' });
      // Nor does it leave the page while Quasar looks at the answer
      expect(store.getState()).toMatchObject({ error: null });
      expect(store.getState().question).toBe(question);
      await asked;
      expect(store.getState().error?.code).toBe('refund_destination_invalid');
      expect(store.getState().question).toBe(question);

      request.mockRejectedValueOnce(refusal('sender_blocked'));
      await store.getState().start('inv_1', { ...PARAMS, to: BUYER });
      expect(store.getState().error?.code).toBe('sender_blocked');
      expect(store.getState().question).toBe(question);
    });

    it('asks anew of the address the merchant named, when that one needs an answer too', async () => {
      const request = vi.fn().mockRejectedValueOnce(fromContract()).mockRejectedValueOnce(listed());
      const store = storeOf({ request });
      await store.getState().start('inv_1', PARAMS);
      await store.getState().start('inv_1', { ...PARAMS, to: LISTED });
      expect(store.getState().question).toMatchObject({
        reason: 'special_measure',
        destination: LISTED,
        params: { ...PARAMS, to: LISTED },
      });
    });

    it('ends once the refund is asked for, and the refund keeps what it was asked for with', async () => {
      const request = vi.fn().mockRejectedValueOnce(fromContract()).mockResolvedValue(START);
      const store = storeOf({ request });
      await store.getState().start('inv_1', PARAMS);
      expect(store.getState().askedWith).toBeNull();
      const answer = { ...PARAMS, to: BUYER };
      expect(await store.getState().start('inv_1', answer)).toBe(true);
      expect(store.getState()).toMatchObject({ phase: 'awaitingTransfer', question: null, askedWith: answer });
      // Read again before its window opens, it is the same refund, with the same answer
      store.getState().resume(refund('requested'), START.instructions);
      expect(store.getState().askedWith).toEqual(answer);
      // One asked for elsewhere says nothing of what it was asked for with
      store.getState().resume(refund('requested', { id: 'ref_2' }), START.instructions);
      expect(store.getState().askedWith).toBeNull();
    });

    it('is told what a refund was asked for with, by the app that asked for it', () => {
      const store = storeOf({});
      store.getState().resume(refund('requested'), START.instructions, { to: BUYER });
      expect(store.getState().askedWith).toEqual({ to: BUYER });
      // What the app says now stands over what the store knew
      store.getState().resume(refund('requested'), START.instructions, {});
      expect(store.getState().askedWith).toEqual({});
    });

    it('ends when the refund sent before comes back instead of a new one', async () => {
      const kept = JSON.stringify([
        { refundId: 'ref_1', invoiceId: 'inv_1', txHash: '0xsent', from: '0x9', instructions: START.instructions },
      ]);
      const handOverStorage = { getItem: () => null as string | null, setItem: vi.fn(), removeItem: vi.fn() };
      const request = vi.fn().mockRejectedValue(fromContract());
      const store = storeOf({ request, get: vi.fn().mockResolvedValue(refund('requested')), handOverStorage });
      await store.getState().start('inv_1', PARAMS);
      expect(store.getState().question).not.toBeNull();
      handOverStorage.getItem = () => kept;
      expect(await store.getState().start('inv_1', { ...PARAMS, to: BUYER })).toBe(true);
      expect(store.getState()).toMatchObject({
        question: null,
        askedWith: null,
        sentTransaction: { txHash: '0xsent' },
      });
    });

    it('ends when Quasar had recorded the refund sent before after all, and follows that one', async () => {
      const handOverStorage = { getItem: () => null as string | null, setItem: vi.fn(), removeItem: vi.fn() };
      const request = vi.fn().mockRejectedValue(fromContract());
      const store = storeOf({ request, get: vi.fn().mockResolvedValue(refund('submitted')), handOverStorage });
      await store.getState().start('inv_1', PARAMS);
      expect(store.getState().question).not.toBeNull();
      handOverStorage.getItem = () =>
        JSON.stringify([
          { refundId: 'ref_1', invoiceId: 'inv_1', txHash: '0xsent', from: '0x9', instructions: START.instructions },
        ]);
      expect(await store.getState().start('inv_1', { ...PARAMS, to: BUYER })).toBe(true);
      expect(store.getState()).toMatchObject({ phase: 'confirming', question: null, askedWith: null });
      store.getState().stopFollowing();
    });

    it.each([
      ['another refund of the invoice', (store: ReturnType<typeof storeOf>) => store.getState().start('inv_1', PARAMS)],
      [
        'an answer about another invoice',
        (store: ReturnType<typeof storeOf>) => store.getState().start('inv_2', { ...PARAMS, to: BUYER }),
      ],
      ['a look at another refund', (store: ReturnType<typeof storeOf>) => store.getState().preview('inv_1', PARAMS)],
    ])('ends with %s, which answers nothing', async (_, ask) => {
      const request = vi
        .fn()
        .mockRejectedValueOnce(fromContract())
        .mockRejectedValue(refusal('amount_exceeds_refundable'));
      const store = storeOf({ request, preview: vi.fn().mockRejectedValue(refusal('amount_exceeds_refundable')) });
      await store.getState().start('inv_1', PARAMS);
      expect(store.getState().question).not.toBeNull();
      await ask(store);
      expect(store.getState()).toMatchObject({ question: null, error: { code: 'amount_exceeds_refundable' } });
    });

    it.each([
      ['dropQuestion', (store: ReturnType<typeof storeOf>) => store.getState().dropQuestion()],
      ['reset', (store: ReturnType<typeof storeOf>) => store.getState().reset()],
      [
        'resume',
        (store: ReturnType<typeof storeOf>) => store.getState().resume(refund('requested'), START.instructions),
      ],
    ])('ends with %s, and what was refused with it', async (_, leave) => {
      const store = storeOf({ request: vi.fn().mockRejectedValue(fromContract()) });
      await store.getState().start('inv_1', PARAMS);
      leave(store);
      expect(store.getState()).toMatchObject({ question: null, error: null });
    });

    it('leaves a failed refund where it is when its question is left', async () => {
      const store = storeOf({ preview: vi.fn().mockRejectedValue(fromContract()) });
      store.setState({ phase: 'failed', refund: refund('failed') });
      await store.getState().preview('inv_1', PARAMS);
      expect(store.getState()).toMatchObject({ phase: 'failed', question: { sender: POOL } });
      store.getState().dropQuestion();
      expect(store.getState()).toMatchObject({ phase: 'failed', refund: { id: 'ref_1' }, question: null });
    });

    // Confirmed for one address, a measure would be confirmed unseen for another one the same institution holds
    it('answers with another address and nothing confirmed before, or confirms the address it was asked about', async () => {
      const request = vi.fn().mockRejectedValue(listed({ reasons: ['fincen:example', 'merchant:listed'] }));
      const store = storeOf({ request });
      await store.getState().start('inv_1', { ...PARAMS, to: LISTED, confirmReasons: ['fincen:example'] });
      const question = store.getState().question!;
      expect(answerRefundQuestion(question, BUYER)).toEqual({ ...PARAMS, to: BUYER });
      expect(answerRefundQuestion(question)).toEqual({
        ...PARAMS,
        to: LISTED,
        confirmReasons: ['fincen:example', 'merchant:listed'],
      });
    });
  });

  it('shows what a refund would send without asking for it', async () => {
    const shown = {
      amount: '10.00',
      currency: 'EUR',
      cryptoAmount: '12000000',
      symbol: 'USDC',
      decimals: 6,
      received: '50000000',
      atPaymentRate: '10000000',
      exactPossible: true,
    };
    const preview = vi.fn().mockResolvedValue(shown);
    const request = vi.fn();
    const store = createRefundStore({ request, preview, submit: vi.fn(), get: vi.fn() });
    expect(await store.getState().preview('inv_1', { amount: '10.00', mode: 'fiat_value' })).toEqual(shown);
    expect(preview).toHaveBeenCalledWith('inv_1', { amount: '10.00', mode: 'fiat_value' });
    expect(request).not.toHaveBeenCalled();
    expect(store.getState()).toMatchObject({ phase: 'idle', refund: null });

    preview.mockRejectedValueOnce(
      new QuasarSDKError('The amount exceeds what is left', 400, new Error('x'), { code: 'amount_exceeds_refundable' }),
    );
    expect(await store.getState().preview('inv_1', { amount: '999.00' })).toBeNull();
    expect(store.getState().error?.code).toBe('amount_exceeds_refundable');

    const without = createRefundStore({ request, submit: vi.fn(), get: vi.fn() });
    expect(await without.getState().preview('inv_1')).toBeNull();
    expect(without.getState().error).toBeNull();
  });

  it('forgets an earlier refusal when asked to look again, even with no way to look first', async () => {
    const refused = new QuasarSDKError('Too much', 400, new Error('x'), { code: 'amount_exceeds_refundable' });
    const store = createRefundStore({ request: vi.fn().mockRejectedValue(refused), submit: vi.fn(), get: vi.fn() });
    expect(await store.getState().start('inv_1', { amount: '999.00' })).toBe(false);
    expect(store.getState().error?.code).toBe('amount_exceeds_refundable');
    expect(await store.getState().preview('inv_1', { amount: '9.00' })).toBeNull();
    expect(store.getState().error).toBeNull();
  });

  // An app's own route cannot throw this package's class: a refusal of the engine read as "Quasar does not answer"
  it("keeps the code, the status and the words of a refusal from the app's own route", async () => {
    const refused = Object.assign(new Error('The refund that failed may still land'), {
      code: 'refund_may_have_landed',
      status: 409,
      text: 'In the language of the reader',
    });
    const store = createRefundStore({
      request: vi.fn().mockRejectedValue(refused),
      submit: vi.fn(),
      get: vi.fn(),
    });
    await store.getState().start('inv_1');
    expect(store.getState().error).toEqual({
      code: 'refund_may_have_landed',
      message: 'The refund that failed may still land',
      status: 409,
      text: 'In the language of the reader',
    });
  });

  it('reads any other failure as Quasar not answering', async () => {
    const store = createRefundStore({
      request: vi.fn().mockRejectedValue(new Error('Failed to fetch')),
      submit: vi.fn(),
      get: vi.fn(),
    });
    await store.getState().start('inv_1');
    expect(store.getState().error).toEqual({ code: 'request_failed', message: 'Failed to fetch' });
  });

  it('keeps the refusal of the server and lets the merchant try again', async () => {
    const refusal = new QuasarSDKError('[Quasar SDK] Request Failed (409): Already used', 409, new Error('x'), {
      code: 'transaction_already_used',
    });
    const store = createRefundStore({
      request: vi.fn().mockResolvedValue(START),
      submit: vi.fn().mockRejectedValueOnce(refusal).mockResolvedValue(refund('submitted')),
      get: vi.fn().mockResolvedValue(refund('requested')),
    });
    await store.getState().start('inv_1');
    expect(await store.getState().submit({ txHash: '0xfeed', from: '0x9' })).toBe(false);
    expect(store.getState()).toMatchObject({
      phase: 'awaitingTransfer',
      error: { code: 'transaction_already_used', status: 409 },
    });
    store.getState().reset();
    expect(store.getState()).toMatchObject({ phase: 'idle', refund: null, error: null });
  });

  describe('keptRefundHandOver', () => {
    const memory = () => {
      const items = new Map<string, string>();
      return {
        getItem: (key: string) => items.get(key) ?? null,
        setItem: (key: string, value: string) => void items.set(key, value),
        removeItem: (key: string) => void items.delete(key),
      };
    };

    it('reads a saved hand-over by refund ID and returns null once Quasar records it', async () => {
      const storage = memory();
      const store = createRefundStore({
        request: vi.fn().mockResolvedValue(START),
        submit: vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(refund('submitted')),
        get: vi.fn().mockResolvedValue(refund('confirmed')),
        handOverStorage: storage,
      });

      expect(keptRefundHandOver('ref_1', storage)).toBeNull();
      await store.getState().start('inv_1');
      await soon(store.getState().submit({ txHash: '0xsent', from: '0xmerchant' }));

      expect(keptRefundHandOver('ref_1', storage)).toEqual({ txHash: '0xsent', from: '0xmerchant' });
      expect(keptRefundHandOver('ref_other', storage)).toBeNull();

      await soon(store.getState().submit({ txHash: '0xsent', from: '0xmerchant' }));
      expect(keptRefundHandOver('ref_1', storage)).toBeNull();
    });

    it('returns null when storage is null, empty or malformed', () => {
      const broken = {
        getItem: () => '{not-json',
        setItem: vi.fn(),
        removeItem: vi.fn(),
      };
      expect(keptRefundHandOver('ref_1', null)).toBeNull();
      expect(keptRefundHandOver('ref_1', broken)).toBeNull();
    });
  });

  it('submits to the explicit target refundId when the store switched to another refund while the wallet was open', async () => {
    const secondRefund = { ...refund('requested'), id: 'ref_2', invoiceId: 'inv_2' };
    const submit = vi.fn().mockResolvedValue(refund('submitted'));
    const store = createRefundStore({
      request: vi
        .fn()
        .mockResolvedValueOnce(START)
        .mockResolvedValueOnce({ ...START, refund: secondRefund }),
      submit,
      get: vi.fn().mockResolvedValue(refund('confirmed')),
      handOverStorage: null,
    });

    await store.getState().start('inv_1');
    await store.getState().start('inv_2');
    expect(store.getState().refund?.id).toBe('ref_2');

    const ok = await store.getState().submit({ txHash: '0xfirst', from: '0xmerchant' }, 'ref_1');
    expect(ok).toBe(true);
    expect(submit).toHaveBeenCalledWith('ref_1', { txHash: '0xfirst', from: '0xmerchant' });
    expect(store.getState().refund?.id).toBe('ref_2');
    expect(store.getState().phase).toBe('awaitingTransfer');
  });
});
