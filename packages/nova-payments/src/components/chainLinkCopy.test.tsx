import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it, vi } from 'vitest';

import type { CheckoutContextValue } from './checkoutContext';

vi.mock('react', async () => ({
  ...(await vi.importActual<object>('react')),
  ...(await import('../testing/hookHarness')).hooks,
}));

let ctx: CheckoutContextValue;
vi.mock('../hooks/useCheckoutContext', () => ({
  useCheckoutContext: () => ctx,
  useOptionalCheckoutContext: () => ctx,
}));
const Provider = vi.fn();
vi.mock('@tuwaio/nova-transactions/providers', () => ({
  NovaTransactionsLabelsProvider: Provider,
  useLabels: () => ({
    stepper: {},
    statuses: {},
    actions: { copy: 'Copy address', copyHash: 'Copy hash' },
    txError: {},
  }),
}));

const { render, unmount } = await import('../testing/hookHarness');
const fixture = await import('../testing/checkoutFixture');
const { ChainLink } = await import('./ScreenParts');
const { TxLabels } = await import('./TxLabels');
const { CHECKOUT_LOCALES, defaultLabels, loadLabels } = await import('../i18n');

/** What the copy labels of the link are set to (both `actions.copy` and `actions.copyHash`). */
function copyActions(props: Parameters<typeof ChainLink>[0]) {
  ctx = fixture.checkoutContextValue({});
  const link = fixture.ofType(render(ChainLink, props), TxLabels)[0];
  unmount();
  const provider = fixture.ofType(render(TxLabels, link.props as never), Provider)[0];
  return (provider.props.labels as { actions: { copy: string; copyHash?: string } }).actions;
}

afterEach(() => unmount());

// The copy button of an address must never inherit a transaction-hash copy label from the outer Nova Transactions provider
describe('the copy button of an address and of a transaction', () => {
  it('sets both actions.copy and actions.copyHash after what it copies', () => {
    expect(copyActions({ hash: '0xb8d9', chainId: 'eip155:8453' })).toMatchObject({
      copy: defaultLabels.pay.copyAddress,
      copyHash: defaultLabels.pay.copyAddress,
    });
    // The wallet that paid, its network unknown
    expect(copyActions({ hash: '0xb8d9', chainId: null })).toMatchObject({
      copy: defaultLabels.pay.copyAddress,
      copyHash: defaultLabels.pay.copyAddress,
    });
    // The refund window has the link of the address, not its network
    expect(
      copyActions({ hash: '0xb8d9', explorerUrl: 'https://x', labels: defaultLabels, address: true }),
    ).toMatchObject({
      copy: defaultLabels.pay.copyAddress,
      copyHash: defaultLabels.pay.copyAddress,
    });
    expect(copyActions({ hash: '0x55', explorerUrl: 'https://x', labels: defaultLabels })).toMatchObject({
      copy: defaultLabels.confirm.copyHash,
      copyHash: defaultLabels.confirm.copyHash,
    });
  });

  it('has a name of its own in every language and overrides actions.copyHash for addresses', async () => {
    for (const { code } of CHECKOUT_LOCALES) {
      const labels = await loadLabels(code);
      expect(labels.pay.copyAddress, code).not.toBe(labels.confirm.copyHash);
      if (code !== 'en') expect(labels.pay.copyAddress, code).not.toBe(defaultLabels.pay.copyAddress);
      expect(copyActions({ hash: '0xb8d9', chainId: 'eip155:8453', labels, address: true }), code).toMatchObject({
        copy: labels.pay.copyAddress,
        copyHash: labels.pay.copyAddress,
      });
    }
  });

  // Every screen that shows a wallet or recipient address names its copy button after an address, never a transaction hash
  it('passes address to ChainLink at every wallet and recipient address location', () => {
    const read = (file: string) => readFileSync(fileURLToPath(new URL(file, import.meta.url)), 'utf8');
    expect(read('./ConfirmWalletScreen.tsx')).toMatch(/<ChainLink\s+hash=\{wallet\.address\}[^>]*\baddress\b/);
    expect(read('./PayScreen.tsx')).toMatch(/<ChainLink\s+hash=\{quote\.instructions\.to\}[^>]*\baddress\b/);
    expect(read('./QrScreen.tsx')).toMatch(/<ChainLink\s+hash=\{instructions\.to\}[^>]*\baddress\b/);
    expect(read('./PaidScreen.tsx')).toMatch(/<ChainLink\s+hash=\{facts\.fromAddress\}[^>]*\baddress\b/);
    expect(read('./ConfirmScreen.tsx')).toMatch(/<ChainLink\s+hash=\{facts\.fromAddress\}[^>]*\baddress\b/);
    expect(read('./FailedScreen.tsx')).toMatch(/<ChainLink\s+hash=\{facts\.fromAddress\}[^>]*\baddress\b/);
    expect(read('./OutcomeScreen.tsx')).toMatch(/<ChainLink[\s\S]*?hash=\{payer\}[\s\S]*?\baddress\b/);
    expect(read('./RefundButton.tsx')).toMatch(/<ChainLink\s+hash=\{transfer\.to\}[^>]*\baddress\b/);
    expect(read('./RefundButton.tsx')).toMatch(/<ChainLink[\s\S]*?hash=\{flow\.wallet\.address\}[\s\S]*?\baddress\b/);
    expect(read('./PaidScreen.tsx')).not.toMatch(/<HashLink\s+hash=\{facts\.fromAddress\}/);
    expect(read('./ConfirmScreen.tsx')).not.toMatch(/<HashLink\s+hash=\{facts\.fromAddress\}/);
    expect(read('./FailedScreen.tsx')).not.toMatch(/<HashLink\s+hash=\{facts\.fromAddress\}/);
  });
});
