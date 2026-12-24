import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { forgetBatch, keepBatch, type KeptBatch, keptBatchOf } from './keptBatches';

const KEY = 'nova-payments:sponsoredBatches';

const memory = () => {
  const items = new Map<string, string>();
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  };
};

const batch = (invoiceId: string, at = Date.now()): KeptBatch => ({
  invoiceId,
  batchId: `batch-${invoiceId}`,
  account: '0x1111111111111111111111111111111111111111',
  instructions: {
    family: 'eip155',
    chainId: 84532,
    to: '0x2222222222222222222222222222222222222222',
    token: '0x036CbD53842c5426634e7929541eC2318f3dCF7e',
    amount: '89540000',
    decimals: 6,
    symbol: 'USDC',
  },
  connectorType: 'evm:metamask',
  at,
});

let storage: ReturnType<typeof memory>;
beforeEach(() => {
  storage = memory();
  vi.stubGlobal('localStorage', storage);
});
afterEach(() => vi.unstubAllGlobals());

// Kept in the browser, not in the tab: an entry nobody can read would break the checkout in every tab of the browser
// until the storage is cleared, where it once broke one tab
describe('kept sponsored batches', () => {
  it('skip entries that are not batches, and keep the ones that are', () => {
    const kept = batch('inv_1');
    storage.setItem(KEY, JSON.stringify([null, 7, 'batch', { invoiceId: 'inv_2', at: Date.now() }, kept]));
    expect(() => keptBatchOf('inv_1')).not.toThrow();
    expect(keptBatchOf('inv_1')).toEqual(kept);
    expect(keptBatchOf('inv_2')).toBeNull();

    // The next write leaves the batches of the other invoices
    keepBatch(batch('inv_3'));
    expect(JSON.parse(storage.getItem(KEY) ?? '[]').map((entry: KeptBatch) => entry.invoiceId)).toEqual([
      'inv_1',
      'inv_3',
    ]);
    forgetBatch('inv_1');
    expect(JSON.parse(storage.getItem(KEY) ?? '[]').map((entry: KeptBatch) => entry.invoiceId)).toEqual(['inv_3']);
  });

  it('read nothing from an entry that is not a list, and forget it', () => {
    storage.setItem(KEY, '{"invoiceId":"inv_1"}');
    expect(keptBatchOf('inv_1')).toBeNull();
    expect(storage.getItem(KEY)).toBeNull();
    storage.setItem(KEY, 'no JSON');
    expect(keptBatchOf('inv_1')).toBeNull();
    expect(storage.getItem(KEY)).toBeNull();
  });

  // Skipped alone, one whose hash never came lay in the browser until a batch was kept or forgotten again, past the time it
  // is kept for
  it('leave the browser once they are read after their time, whichever invoice is asked for', () => {
    const minutesAgo = (minutes: number) => Date.now() - minutes * 60_000;
    const kept = batch('inv_1', minutesAgo(34));
    storage.setItem(KEY, JSON.stringify([batch('inv_2', minutesAgo(35)), kept, { invoiceId: 'inv_3' }]));
    expect(keptBatchOf('inv_1')).toEqual(kept);
    expect(JSON.parse(storage.getItem(KEY) ?? '')).toEqual([kept]);
    storage.setItem(KEY, JSON.stringify([batch('inv_2', minutesAgo(36))]));
    expect(keptBatchOf('inv_1')).toBeNull();
    expect(storage.getItem(KEY)).toBeNull();
  });

  it('are read without an error in a browser that lets nothing be removed', () => {
    const kept = batch('inv_1');
    storage.setItem(KEY, JSON.stringify([kept, 7]));
    const refuse = () => {
      throw new Error('blocked');
    };
    vi.stubGlobal('localStorage', { ...storage, setItem: refuse, removeItem: refuse });
    expect(keptBatchOf('inv_1')).toEqual(kept);
    expect(keptBatchOf('inv_2')).toBeNull();
  });
});
