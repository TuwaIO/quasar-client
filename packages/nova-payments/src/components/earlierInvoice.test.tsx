import type { ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { EarlierInvoice } from '../hooks/useOpenedInvoice';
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
vi.mock('../hooks/useAsyncValue', () => ({ useAsyncValue: () => null, useRereadValue: () => null }));
const payment = { status: 'idle', problem: null, pay: vi.fn(), switchNetwork: vi.fn(), dismiss: vi.fn() };
vi.mock('../hooks/usePayment', () => ({ usePayment: () => payment }));
const proof = { step: 'idle', problem: null, request: null, confirm: vi.fn(), dismiss: vi.fn() };
vi.mock('../hooks/usePayerProof', () => ({ usePayerProof: () => proof }));
vi.mock('../hooks/useSolanaClusterSync', () => ({ useSolanaClusterSync: vi.fn() }));

const { render, unmount } = await import('../testing/hookHarness');
const fixture = await import('../testing/checkoutFixture');
const { CHECKOUT_LOCALES, loadLabels } = await import('../i18n');
const { ConfirmWalletScreen } = await import('./ConfirmWalletScreen');
const { EarlierInvoiceNotes } = await import('./EarlierInvoiceNotes');
const { CheckoutFrame, ScreenBody } = await import('./PaymentCheckout');
const { PayScreen } = await import('./PayScreen');
const { PrimaryButton } = await import('./ScreenParts');

afterEach(() => {
  unmount();
  vi.clearAllMocks();
});

const ASKS = 'Your wallet still asks for the payment of INV-0, which this invoice replaces. Reject that request.';
const PAID =
  'Already paid INV-0? The payment did not move to this invoice: Cosmos sees it and decides what happens to it.';
const CONTACT = 'Contact Cosmos before you pay again.';

const earlier = (open: Partial<EarlierInvoice>): EarlierInvoice => ({
  number: 'INV-0',
  asked: false,
  paid: null,
  ...open,
});
const show = (values: object, customization: object = {}) => {
  ctx = fixture.checkoutContextValue(customization as CheckoutContextValue['customization'], values);
};
/** The notes the frame draws, as the buyer reads them. */
const notes = () => {
  const frame = render(CheckoutFrame, { className: undefined, withDetails: false, leave: null });
  const drawn = fixture.ofType(frame, EarlierInvoiceNotes);
  expect(drawn).toHaveLength(1);
  const region = (drawn[0].type as (props: unknown) => ReactElement<Record<string, unknown>>)(drawn[0].props);
  // Read out as they come: the region is there before its first note
  expect(region.props.role).toBe('status');
  return fixture
    .elements(region)
    .filter((element) => element.type === 'p')
    .map((element) => fixture.text(element).trim());
};

const PAYABLE = ['buyer', 'method', 'confirmWallet', 'pay', 'qr', 'failed'] as const;

describe('what is open of the corrected invoice, on the page of the one that replaced it', () => {
  it.each(PAYABLE)('says over the step %s that the wallet still asks for its payment', (screen) => {
    show({ screen, earlierInvoices: [earlier({ asked: true })] });
    expect(notes()).toEqual([ASKS]);
  });

  it.each(PAYABLE)('says over the step %s where its payment is, and whom to ask before another one', (screen) => {
    show({ screen, earlierInvoices: [earlier({ paid: 'sent' })] });
    expect(notes()).toEqual([`${PAID} ${CONTACT}`]);
  });

  it('says the same after a QR code of it, which a phone may have paid', () => {
    show({ screen: 'pay', earlierInvoices: [earlier({ paid: 'perhaps' })] });
    expect(notes()).toEqual([`${PAID} ${CONTACT}`]);
  });

  // The buyer paid twice then: the first payment is told of, and nothing leads to a third
  it.each(['confirm', 'paid'] as const)('on the step %s says where the payment of it is, and no more', (screen) => {
    const status = screen === 'paid' ? 'paid' : 'processing';
    const values = {
      screen,
      checkout: { ...fixture.checkout, invoice: { ...fixture.checkout.invoice, status } } as typeof fixture.checkout,
    };
    show({ ...values, earlierInvoices: [earlier({ paid: 'sent' })] });
    expect(notes()).toEqual([PAID]);
    // Nobody knows that a phone paid it, and there is nothing left to warn of
    show({ ...values, earlierInvoices: [earlier({ paid: 'perhaps' })] });
    expect(notes()).toEqual([]);
    // Confirmed there now, it would be a second payment all the same
    show({ ...values, earlierInvoices: [earlier({ asked: true })] });
    expect(notes()).toEqual([ASKS]);
  });

  it('has a note for each thing that is open, of every invoice before', () => {
    show({
      earlierInvoices: [earlier({ asked: true, paid: 'perhaps' }), earlier({ number: 'INV-2026-41', asked: true })],
    });
    expect(notes()).toEqual([ASKS, `${PAID} ${CONTACT}`, ASKS.replace('INV-0,', 'INV-2026-41,')]);
  });

  it('is not said when nothing is open, nor before the invoice is read', () => {
    show({ earlierInvoices: [] });
    expect(notes()).toEqual([]);
    show({ screen: 'loading', checkout: null, earlierInvoices: [earlier({ asked: true })] });
    expect(notes()).toEqual([]);
  });

  it('stands over a step the page draws itself', () => {
    const Own = () => null;
    show({ screen: 'pay', earlierInvoices: [earlier({ asked: true })] }, { components: { screens: { pay: Own } } });
    expect((render(ScreenBody, {}) as ReactElement).type).toBe(Own);
    unmount();
    expect(notes()).toEqual([ASKS]);
  });

  it('is said in every language of the checkout, with both names in it', async () => {
    const said = new Set<string>();
    for (const { code } of CHECKOUT_LOCALES) {
      const labels = await loadLabels(code);
      show({ screen: 'pay', locale: code, labels, earlierInvoices: [earlier({ asked: true, paid: 'sent' })] });
      const [asks, paid] = notes();
      expect(asks, code).toContain('INV-0');
      expect(paid, code).toContain('INV-0');
      expect(paid.split('Cosmos'), code).toHaveLength(3);
      expect(`${asks}${paid}`, code).not.toMatch(/[{}]/);
      said.add(asks);
      unmount();
    }
    expect(said.size).toBe(6);
  });
});

const PAYER = '0x1111111111111111111111111111111111111111';
const wallet = {
  address: PAYER,
  chainId: 'eip155:8453',
  family: 'eip155',
  connectorType: 'evm:metamask',
  walletId: 'metamask',
  name: 'MetaMask',
};
const quote = {
  methodId: 'usdc-base',
  payer: `eip155:8453:${PAYER}`,
  cryptoAmountExpected: '2000000',
  amountToSend: '2000000',
  amountDue: '2000000',
  decimals: 6,
  symbol: 'USDC',
  expiresAt: null,
  rates: [],
  markupBps: 0,
  discountBps: 0,
  instructions: {
    family: 'eip155',
    chainId: 8453,
    to: '0x2222222222222222222222222222222222222222',
    token: '0x3333333333333333333333333333333333333333',
    amount: '2000000',
    decimals: 6,
    symbol: 'USDC',
  },
  gasless: null,
};
const state = { phase: 'awaitingPayment', checkout: fixture.checkout, methodId: 'usdc-base', quote, error: null };

/** The main button of a step. */
const button = (step: () => unknown) => {
  const [main] = fixture.ofType(render(step, {}), PrimaryButton);
  return main.props as { disabled?: boolean; onClick?: () => void; children: unknown };
};

// The wallet shows its requests one after another: asked for this payment next to the one of the old invoice, a buyer who confirmed
// both paid twice
describe('while the wallet still asks for the payment of the corrected invoice', () => {
  const steps: [string, () => unknown, object, ReturnType<typeof vi.fn>][] = [
    ['the payment', PayScreen, { state, wallet }, payment.pay],
    ['another network', PayScreen, { state, wallet: { ...wallet, chainId: 'eip155:1' } }, payment.switchNetwork],
    [
      'its confirmation before a transfer',
      PayScreen,
      { state: { ...state, payerProof: 'required' }, wallet },
      proof.confirm,
    ],
    [
      'its confirmation before the price',
      ConfirmWalletScreen,
      { state: { ...state, phase: 'selectMethod', quote: null, confirmedWallets: [] }, wallet },
      proof.confirm,
    ],
  ];

  it.each(steps)('it is not asked for %s, whatever button the page has', (_, step, values, asks) => {
    const adapterFor = () => ({ family: 'eip155', switchChain: vi.fn() }) as never;
    show({ screen: 'pay', adapterFor, ...values, walletBusy: true });
    const held = button(step);
    expect(held.disabled).toBe(true);
    // A button of the page that shows no difference
    held.onClick?.();
    expect(asks).not.toHaveBeenCalled();
    unmount();
    show({ screen: 'pay', adapterFor, ...values, walletBusy: false });
    const open = button(step);
    expect(open.disabled).toBeFalsy();
    open.onClick?.();
    expect(asks).toHaveBeenCalledOnce();
  });

  it('another wallet can be connected, and a new price asked for', () => {
    show({ screen: 'pay', state, wallet: null, walletBusy: true });
    const connect = button(PayScreen);
    expect(connect.disabled).toBeFalsy();
    connect.onClick?.();
    expect(ctx.connectWallet).toHaveBeenCalledOnce();
    unmount();
    const ended = { ...quote, expiresAt: new Date(Date.now() - 1000).toISOString() };
    show({ screen: 'pay', state: { ...state, quote: ended }, wallet, walletBusy: true, now: Date.now() });
    const renew = button(PayScreen);
    expect(renew.disabled).toBeFalsy();
    renew.onClick?.();
    expect(ctx.store.getState().requestQuote).toHaveBeenCalledOnce();
  });
});
