import type { ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { RefundFlow } from '../hooks/useRefund';

vi.mock('react', async () => ({
  ...(await vi.importActual<object>('react')),
  ...(await import('../testing/hookHarness')).hooks,
}));
vi.mock('../hooks/useCheckoutContext', () => ({
  useCheckoutContext: () => null,
  useOptionalCheckoutContext: () => null,
}));
// The window's hooks: the labels of the language, and the flow it asks `useRefund` for (the steps take a flow)
vi.mock('../hooks/usePaymentsLabels', async () => {
  const { defaultLabels } = await import('../i18n');
  return { usePaymentsLabels: () => defaultLabels };
});
const connectionLocale = vi.hoisted(() => ({ calls: [] as Array<string | null> }));
vi.mock('../hooks/useConnectionLocale', () => ({
  useConnectionLocale: (locale: string | null) => void connectionLocale.calls.push(locale),
}));
const refundHook = vi.hoisted(() => ({ params: [] as unknown[] }));
vi.mock('../hooks/useRefund', () => ({
  useRefund: (params: unknown) => {
    refundHook.params.push(params);
    return { step: 'connect', phase: 'awaitingTransfer', refund: null };
  },
}));

const { render, unmount } = await import('../testing/hookHarness');
const { defaultLabels, formatLabel } = await import('../i18n');
const fixture = await import('../testing/checkoutFixture');
const { ChainLink, CheckBox, PrimaryButton, SecondaryButton, ScreenContent, ScreenError } =
  await import('./ScreenParts');
const { RadioCards } = await import('./RadioCards');
const { isSlow, refusalText, AmountStep, ConfirmStep, FailedStep, FoundStep, RefundButton, RefundDialog, RefundSteps } =
  await import('./RefundButton');
const { refundRateMoved } = await import('../utils/outcome');

type Props = Record<string, unknown>;
const PAYER = '0x9c1e000000000000000000000000000000004f02';
const MERCHANT = '0x7a0b0000000000000000000000000000000077e1';

const flowOf = (extra: Partial<RefundFlow> = {}): RefundFlow => ({
  step: 'confirm',
  sending: false,
  dismiss: () => undefined,
  phase: 'awaitingTransfer',
  refund: {
    id: 'rf_1',
    mode: 'fiat_value',
    amount: '15.89',
    reason: 'Order cancelled',
    creditNoteNumber: null,
  } as never,
  error: null,
  question: null,
  askedWith: {},
  dropQuestion: vi.fn(),
  back: null,
  goingBack: false,
  refusedTxKey: null,
  foundTxKey: null,
  foundFrom: null,
  recordFound: null,
  dismissFound: vi.fn(),
  otherRequest: false,
  transfer: {
    family: 'eip155',
    chainId: 8453,
    to: PAYER,
    token: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
    amount: '15890000',
    decimals: 6,
    symbol: 'USDC',
  },
  transactionUrl: () => undefined,
  addressUrl: () => undefined,
  chainId: 'eip155:8453',
  network: 'Base',
  amount: '15.89 USDC',
  wallet: {
    address: MERCHANT,
    chainId: 'eip155:8453',
    family: 'eip155',
    connectorType: 'evm:metamask',
    walletId: 'metamask',
    name: 'MetaMask',
    connection: null,
  },
  wrongNetwork: false,
  balance: 4_210_000_000n,
  fee: null,
  problem: null,
  txKey: null,
  canConnect: true,
  connecting: false,
  preview: vi.fn(async () => null),
  start: vi.fn(async () => undefined),
  connect: vi.fn(),
  switchNetwork: vi.fn(async () => undefined),
  send: vi.fn(async () => undefined),
  ...extra,
});

/** Every text of the tree: children, headings and their subtitles. */
const textOf = (node: unknown): string =>
  fixture
    .elements(node)
    .flatMap((element) => [element.props.children, element.props.title, element.props.subtitle].flat())
    .filter((child): child is string => typeof child === 'string')
    .join(' ');
const button = (tree: unknown, type: unknown, index = 0) => fixture.ofType(tree, type)[index] as ReactElement<Props>;
const confirm = (flow: RefundFlow, extra: Props = {}) =>
  render(ConfirmStep, {
    flow,
    labels: defaultLabels,
    locale: 'en',
    values: { network: 'Base', symbol: 'USDC', amount: '15.89 USDC', wallet: 'MetaMask' },
    recordAction: extra.onRecord ? (
      <SecondaryButton onClick={extra.onRecord as () => void}>Record refund</SecondaryButton>
    ) : null,
    ...extra,
  });

afterEach(() => {
  unmount();
  refundHook.params.length = 0;
});

// What Quasar answers about a refund of 100.00 USD paid with 0.04 ETH
const PREVIEW = {
  amount: '100.00',
  currency: 'USD',
  symbol: 'ETH',
  decimals: 18,
  received: '40000000000000000',
  atPaymentRate: '40000000000000000',
  exactPossible: true,
};

// The steps of a refund from the merchant's wallet
describe('RefundButton', () => {
  // Counted from when it was asked for, the window said slow and offered to name a hash Quasar then refused as too soon
  // A refusal of the engine read as "Quasar does not answer", and the app's translated reason never reached the window
  it('says a refusal in the words of the app when it gave them, in its own otherwise', () => {
    const labels = defaultLabels.refund;
    expect(refusalText({ code: 'refund_may_have_landed', text: 'In the language of the reader' }, labels)).toBe(
      'In the language of the reader',
    );
    expect(refusalText({ code: 'refund_may_have_landed' }, labels)).toBe(labels.refusedMayHaveLanded);
    expect(refusalText({ code: 'request_failed' }, labels)).toBe(labels.unreachable);
    expect(refusalText({ code: 'something_new' }, labels)).toBe(labels.refusedOther);
  });

  // "Quasar refused this refund" left the merchant with nothing to do: the first says to name an amount, the second to wait
  it('says why everything received cannot go back, and that a screening did not answer', () => {
    const labels = defaultLabels.refund;
    expect(refusalText({ code: 'exact_refund_needs_whole_invoice' }, labels)).toBe(labels.refusedExact);
    expect(refusalText({ code: 'screening_unavailable' }, labels)).toBe(labels.refusedScreening);
    expect(new Set([labels.refusedExact, labels.refusedScreening, labels.refusedOther, undefined]).size).toBe(4);
  });

  // "Try again in a moment" sent the merchant to a button refused alike each time: the app lacks what reads the price
  it.each(['price_no_rpc', 'method_not_priced'])('says on %s what needs no price, and what to add', (code) => {
    const labels = defaultLabels.refund;
    expect(refusalText({ code }, labels)).toBe(
      'Quasar has no price for this payment method, so it cannot calculate the amount. If you can still choose "Everything received", it needs no price. If the app has no RPC endpoint for the network of the price feed, add one in its Settings.',
    );
    // An app that renamed the choice reads its own name of it
    expect(refusalText({ code }, { ...labels, modeExact: 'All of it' })).toContain('choose "All of it"');
  });

  it('asks for another try only where the price cannot be read for a moment', () => {
    expect(refusalText({ code: 'price_unavailable' }, defaultLabels.refund)).toBe(
      'The price cannot be read right now. Try again in a moment.',
    );
  });

  // A sanctions list on the wallet that sent the money keeps its refund from every address: read as a block of the address
  // the refund goes to, the merchant would only try another one
  it('says that a sanctions list on the wallet that sent the money keeps any refund of it', () => {
    const labels = defaultLabels.refund;
    expect(refusalText({ code: 'sender_sanctioned' }, labels)).toBe(labels.refusedSanctioned);
    expect(new Set([labels.refusedSanctioned, labels.refusedBlocked, labels.refusedOther, undefined]).size).toBe(4);
  });

  it('counts a refund as slow from when it last changed, not from when it was asked for', () => {
    const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
    expect(isSlow({ createdAt: ago(600), updatedAt: ago(1) } as never)).toBe(false);
    expect(isSlow({ createdAt: ago(600), updatedAt: ago(30) } as never)).toBe(true);
    expect(isSlow({ createdAt: ago(30) } as never)).toBe(true);
    expect(isSlow(null)).toBe(false);
  });

  it('asks what to refund: an amount of the invoice currency or everything received', async () => {
    const flow = flowOf({ step: 'amount' });
    let tree = render(AmountStep, {
      flow,
      labels: defaultLabels,
      locale: 'en',
      currency: 'USD',
      refundable: '20.00 USD',
    });
    const modes = button(tree, RadioCards).props.items as { title: string; hint: string }[];
    expect(modes.map((mode) => mode.title)).toEqual(['An amount', 'Everything received']);
    expect(modes[0].hint).toBe('In USD, converted at the rate of now');
    expect(textOf(tree)).toContain('Up to 20.00 USD');

    const amount = fixture.elements(tree).find((element) => element.props.inputMode === 'decimal')!;
    (amount.props.onChange as (event: unknown) => void)({ target: { value: '12,5' } });
    tree = render(AmountStep, { flow, labels: defaultLabels, locale: 'en', currency: 'USD' });
    (button(tree, PrimaryButton).props.onClick as () => void)();
    await vi.waitFor(() => expect(flow.start).toHaveBeenCalledWith({ mode: 'fiat_value', amount: '12.5' }));
    expect(flow.preview).toHaveBeenCalledWith({ mode: 'fiat_value', amount: '12.5' });
  });

  // The field is a required one: left empty, it asked for everything left to refund, and nobody had said so
  it.each(['', '  ', '0', '0.00', '-5', '1.234', 'all'])('does not go on with the amount "%s"', (typed) => {
    const flow = flowOf({ step: 'amount' });
    const props = { flow, labels: defaultLabels, locale: 'en', currency: 'USD', refundable: '20.00 USD' };
    let tree = render(AmountStep, props);
    const field = () => fixture.elements(tree).find((element) => element.props.inputMode === 'decimal')!;
    (field().props.onChange as (event: unknown) => void)({ target: { value: typed } });
    tree = render(AmountStep, props);
    expect(button(tree, PrimaryButton).props.disabled).toBe(true);
    // An empty field is not a wrong one: nobody typed anything yet
    expect(field().props['aria-invalid']).toBe(typed.trim() ? true : undefined);

    (button(tree, RadioCards).props.onChange as (key: string) => void)('exact_received');
    expect(button(render(AmountStep, props), PrimaryButton).props.disabled).toBe(false);
  });

  // An app that knows what the payment was worth (a discount of the method took some off) starts the field with it: the
  // merchant had to count it, and everything left is more than the buyer sent
  it('starts with the amount of the app, which the merchant may change', async () => {
    const flow = flowOf({ step: 'amount' });
    const dialog = render(RefundSteps, {
      flow,
      labels: defaultLabels,
      locale: 'en',
      close: () => undefined,
      defaultAmount: '4.75',
    });
    const step = fixture.ofType(dialog, AmountStep)[0];
    expect(step.props.defaultAmount).toBe('4.75');
    unmount();

    const props = { flow, labels: defaultLabels, locale: 'en', currency: 'USD', defaultAmount: '4.75' };
    let tree = render(AmountStep, props);
    const field = () => fixture.elements(tree).find((element) => element.props.inputMode === 'decimal')!;
    expect(field().props.value).toBe('4.75');
    (field().props.onChange as (event: unknown) => void)({ target: { value: '3' } });
    tree = render(AmountStep, props);
    (button(tree, PrimaryButton).props.onClick as () => void)();
    await vi.waitFor(() => expect(flow.start).toHaveBeenCalledWith({ mode: 'fiat_value', amount: '3' }));
  });

  // Once part of a payment went back, Quasar takes no refund of the tokens as they came: the window offered it all the same
  it('offers everything received only where the app says it can still go back', () => {
    const props = { flow: flowOf({ step: 'amount' }), labels: defaultLabels, locale: 'en', currency: 'USD' };
    const dialog = render(RefundSteps, { ...props, close: () => undefined, exactPossible: false });
    expect(fixture.ofType(dialog, AmountStep)[0].props.exactPossible).toBe(false);
    unmount();

    expect(fixture.ofType(render(AmountStep, props), RadioCards)).toHaveLength(1);
    unmount();
    const tree = render(AmountStep, { ...props, exactPossible: false });
    // One way is no choice: the amount stands alone
    expect(fixture.ofType(tree, RadioCards)).toHaveLength(0);
    expect(fixture.elements(tree).some((element) => element.props.inputMode === 'decimal')).toBe(true);
  });

  // The reason goes on the credit note as it was typed: an app may have to say what not to write there
  it('says under the reason what the app has to say of it, and nothing of its own', () => {
    const HINT = 'Write nothing that reveals an illness of the buyer.';
    const props = { flow: flowOf({ step: 'amount' }), labels: defaultLabels, locale: 'en', currency: 'USD' };
    const dialog = render(RefundSteps, { ...props, close: () => undefined, reasonHint: HINT });
    expect(fixture.ofType(dialog, AmountStep)[0].props.reasonHint).toBe(HINT);
    unmount();

    const reasonOf = (tree: ReturnType<typeof render>) =>
      fixture.elements(tree).find((element) => element.props.maxLength === 500)!.props;
    let tree = render(AmountStep, { ...props, reasonHint: HINT });
    const id = reasonOf(tree)['aria-describedby'];
    expect(id).toBeTruthy();
    expect(fixture.elements(tree).find((element) => element.props.id === id)!.props.children).toBe(HINT);
    // The name of the field stays the word of its label
    const label = fixture.elements(tree).find((element) => element.props.htmlFor === reasonOf(tree).id)!;
    expect(label.props.children).toBe(defaultLabels.refund.reason);
    unmount();
    tree = render(AmountStep, props);
    expect(reasonOf(tree)['aria-describedby']).toBeUndefined();
  });

  // In a row beside a text it shrank below its word, and "Refund" stood past the frame of the button
  it('is never narrower than its word, whatever stands beside it', () => {
    const tree = render(RefundButton, { store: {} as never, invoiceId: 'inv_1', currency: 'USD' });
    const button = fixture.elements(tree).find((element) => element.type === 'button')!;
    const classes = String(button.props.className).split(' ');
    expect(classes).toEqual(expect.arrayContaining(['novapay:w-auto', 'novapay:min-w-auto']));
    expect(classes).not.toContain('novapay:min-w-0');
  });

  // An app gives the hint to the button or to its window, and the field stands two components below
  it('hands the hint on from the button to the window, and from the window to its steps', () => {
    const HINT = 'Write nothing that reveals an illness of the buyer.';
    const props = { store: {} as never, invoiceId: 'inv_1', currency: 'USD', reasonHint: HINT };
    const button = render(RefundButton, props);
    expect(fixture.ofType(button, RefundDialog)[0].props.reasonHint).toBe(HINT);
    unmount();
    const dialog = render(RefundDialog, { ...props, open: true, onOpenChange: vi.fn() } as never);
    expect(fixture.ofType(dialog, RefundSteps)[0].props.reasonHint).toBe(HINT);
  });

  // Asking replaces the step with a wait: after a refusal it came back with the suggested amount, the other choice and no
  // reason, whatever the merchant had chosen and typed
  it('keeps what was chosen and typed when Quasar refuses the refund', () => {
    const at = (step: RefundFlow['step'], extra: Partial<RefundFlow> = {}) =>
      render(RefundSteps, {
        flow: flowOf({ step, ...extra }),
        labels: defaultLabels,
        locale: 'en',
        close: () => undefined,
        defaultAmount: '4.75',
      });
    const step = (tree: unknown) => fixture.ofType(tree, AmountStep)[0] as ReactElement<Props>;
    const typed = { mode: 'exact_received' as const, amount: '3', reason: 'Order cancelled' };
    (step(at('amount')).props.onDraft as (draft: unknown) => void)(typed);
    at('requesting');
    const back = step(at('amount', { error: { code: 'something_new', message: 'No' } as never }));
    expect(back.props.draft).toEqual(typed);
    unmount();

    const props = { flow: flowOf({ step: 'amount' }), labels: defaultLabels, locale: 'en', currency: 'USD' };
    let tree = render(AmountStep, {
      ...props,
      defaultAmount: '4.75',
      draft: { ...typed, mode: 'fiat_value' as const },
    });
    expect(fixture.elements(tree).find((element) => element.props.inputMode === 'decimal')!.props.value).toBe('3');
    expect(fixture.elements(tree).find((element) => element.props.maxLength === 500)!.props.value).toBe(typed.reason);
    unmount();
    tree = render(AmountStep, { ...props, defaultAmount: '4.75', draft: typed });
    expect(button(tree, RadioCards).props.value).toBe('exact_received');
    unmount();
    // A choice that can no longer be made is not kept
    tree = render(AmountStep, { ...props, defaultAmount: '4.75', draft: typed, exactPossible: false });
    expect(fixture.elements(tree).find((element) => element.props.inputMode === 'decimal')!.props.value).toBe('3');
    unmount();
    const onDraft = vi.fn();
    tree = render(AmountStep, { ...props, defaultAmount: '4.75', onDraft });
    const amount = fixture.elements(tree).find((element) => element.props.inputMode === 'decimal')!;
    (amount.props.onChange as (event: unknown) => void)({ target: { value: '2' } });
    expect(onDraft).toHaveBeenLastCalledWith({ mode: 'fiat_value', amount: '2', reason: '' });
  });

  describe('before a refund is asked for, since it then holds its amount', () => {
    const amountStep = (flow: ReturnType<typeof flowOf>) =>
      render(AmountStep, { flow, labels: defaultLabels, locale: 'en', currency: 'USD' });
    const proceed = (tree: unknown) => (button(tree as never, PrimaryButton).props.onClick as () => void)();

    it('shows how many tokens go out against what came in when the price moved, and goes on only when asked', async () => {
      const flow = flowOf({
        step: 'amount',
        preview: vi.fn(async () => ({ ...PREVIEW, cryptoAmount: '52000000000000000' })),
      });
      proceed(amountStep(flow));
      await vi.waitFor(() => expect(flow.preview).toHaveBeenCalled());
      await Promise.resolve();
      expect(flow.start).not.toHaveBeenCalled();
      const tree = amountStep(flow);
      expect(textOf(tree)).toContain(defaultLabels.refund.movedTitle);
      expect(textOf(tree)).toContain('0.052 ETH');
      expect(textOf(tree)).toContain('0.04 ETH');
      proceed(tree);
      await vi.waitFor(() => expect(flow.start).toHaveBeenCalledOnce());
    });

    // What the wallet asks for next: for a token that takes a fee on transfers it is more than what has to arrive
    it('names what the wallet sends, with the fee a token takes on transfers', async () => {
      const flow = flowOf({
        step: 'amount',
        preview: vi.fn(async () => ({
          ...PREVIEW,
          cryptoAmount: '52000000000000000',
          amountToSend: '53000000000000000',
        })),
      });
      proceed(amountStep(flow));
      await vi.waitFor(() => expect(textOf(amountStep(flow))).toContain(defaultLabels.refund.movedTitle));
      expect(textOf(amountStep(flow))).toContain('0.053 ETH');
      expect(textOf(amountStep(flow))).not.toContain('0.052 ETH');
    });

    it('prices it again before it goes on: a price that moved meanwhile shows its new amount first', async () => {
      const preview = vi
        .fn()
        .mockResolvedValueOnce({ ...PREVIEW, cryptoAmount: '52000000000000000' })
        .mockResolvedValueOnce({ ...PREVIEW, cryptoAmount: '60000000000000000' })
        .mockResolvedValueOnce({ ...PREVIEW, cryptoAmount: '60000000000000000' });
      const flow = flowOf({ step: 'amount', preview });
      proceed(amountStep(flow));
      await vi.waitFor(() => expect(preview).toHaveBeenCalledTimes(1));
      await Promise.resolve();
      proceed(amountStep(flow));
      await vi.waitFor(() => expect(preview).toHaveBeenCalledTimes(2));
      await Promise.resolve();
      expect(flow.start).not.toHaveBeenCalled();
      const tree = amountStep(flow);
      expect(textOf(tree)).toContain('0.06 ETH');
      proceed(tree);
      await vi.waitFor(() => expect(flow.start).toHaveBeenCalledOnce());
    });

    it('asks for nothing when the window closed while it looked: nothing could cancel the refund', async () => {
      let answer: (preview: unknown) => void = () => undefined;
      const preview = vi.fn(() => new Promise((resolve) => (answer = resolve)));
      const flow = flowOf({ step: 'amount', preview: preview as never });
      proceed(amountStep(flow));
      unmount();
      answer({ ...PREVIEW, cryptoAmount: '40100000000000000' });
      await Promise.resolve();
      await Promise.resolve();
      expect(flow.start).not.toHaveBeenCalled();
    });

    it('offers the tokens as they came only while nothing was refunded: the engine refuses them after that', async () => {
      const flow = flowOf({
        step: 'amount',
        preview: vi.fn(async () => ({ ...PREVIEW, cryptoAmount: '52000000000000000', exactPossible: false })),
      });
      proceed(amountStep(flow));
      await vi.waitFor(() => expect(flow.preview).toHaveBeenCalled());
      await Promise.resolve();
      expect(textOf(amountStep(flow))).not.toContain(defaultLabels.refund.modeExact);
    });

    it('holds the fields while it looks: what is asked for is what was typed', async () => {
      let answer: (preview: unknown) => void = () => undefined;
      const flow = flowOf({
        step: 'amount',
        preview: vi.fn(() => new Promise((resolve) => (answer = resolve))) as never,
      });
      proceed(amountStep(flow));
      const fieldset = fixture.elements(amountStep(flow)).find((element) => element.type === 'fieldset');
      expect(fieldset?.props.disabled).toBe(true);
      answer(null);
    });

    it('goes back only when nothing is being asked: a look under way would ask for what was left behind', async () => {
      let answer: (preview: unknown) => void = () => undefined;
      const preview = vi
        .fn()
        .mockResolvedValueOnce({ ...PREVIEW, cryptoAmount: '52000000000000000' })
        .mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
      const flow = flowOf({ step: 'amount', preview });
      proceed(amountStep(flow));
      await vi.waitFor(() => expect(preview).toHaveBeenCalledTimes(1));
      await Promise.resolve();
      proceed(amountStep(flow));
      await vi.waitFor(() => expect(preview).toHaveBeenCalledTimes(2));
      expect(button(amountStep(flow), SecondaryButton).props.disabled).toBe(true);
      answer({ ...PREVIEW, cryptoAmount: '52000000000000000' });
    });

    it('says why when Quasar refused what was asked after the look', async () => {
      const flow = flowOf({
        step: 'amount',
        preview: vi.fn(async () => ({ ...PREVIEW, cryptoAmount: '52000000000000000' })),
        error: { code: 'refund_may_have_landed', message: 'Check the wallet first' } as never,
      });
      proceed(amountStep(flow));
      await vi.waitFor(() => expect(flow.preview).toHaveBeenCalled());
      await Promise.resolve();
      expect(textOf(amountStep(flow))).toContain(defaultLabels.refund.refusedMayHaveLanded);
      expect(textOf(amountStep(flow))).not.toContain('Check the wallet first');
    });

    it('asks nothing when the price stayed: a stablecoin at par goes straight on', async () => {
      const flow = flowOf({
        step: 'amount',
        preview: vi.fn(async () => ({ ...PREVIEW, cryptoAmount: '40100000000000000' })),
      });
      proceed(amountStep(flow));
      await vi.waitFor(() => expect(flow.start).toHaveBeenCalledOnce());
    });

    it('asks for nothing when Quasar would refuse it: the error shows', async () => {
      const flow = flowOf({ step: 'amount', preview: vi.fn(async () => 'refused' as const) });
      proceed(amountStep(flow));
      await vi.waitFor(() => expect(flow.preview).toHaveBeenCalled());
      await Promise.resolve();
      expect(flow.start).not.toHaveBeenCalled();
    });

    it('takes half a percent as a move', () => {
      // More goes out than came in, whatever the rate says: the discount of a method, an accepted underpayment
      expect(refundRateMoved({ cryptoAmount: '1000', atPaymentRate: '1000', received: '980' })).toBe(true);
      expect(refundRateMoved({ cryptoAmount: '980', atPaymentRate: '980', received: '980' })).toBe(false);
      expect(refundRateMoved({ cryptoAmount: '1005', atPaymentRate: '1000' })).toBe(true);
      expect(refundRateMoved({ cryptoAmount: '995', atPaymentRate: '1000' })).toBe(true);
      expect(refundRateMoved({ cryptoAmount: '1004', atPaymentRate: '1000' })).toBe(false);
      expect(refundRateMoved({ cryptoAmount: '1000', atPaymentRate: null })).toBe(false);
    });
  });

  it("connects the wallet through the app's handler, for apps without Nova Connect", () => {
    const onConnectWallet = vi.fn();
    const store = {} as never;
    const tree = render(RefundButton, { store, invoiceId: 'inv_1', onConnectWallet });
    const dialog = fixture.ofType(tree, RefundDialog)[0] as ReactElement<Props>;
    expect(dialog.props.onConnectWallet).toBe(onConnectWallet);
    unmount();

    render(RefundDialog, { ...dialog.props, open: true, onOpenChange: vi.fn() } as never);
    expect(refundHook.params.at(-1)).toMatchObject({ store, invoiceId: 'inv_1', onConnectWallet });
  });

  // Nova's own connect modal spoke English on a Ukrainian page
  it("has Nova's own connect modal speak the language of the window while it shows", () => {
    const props = { store: {} as never, invoiceId: 'inv_1', locale: 'uk', onOpenChange: vi.fn() };
    render(RefundDialog, { ...props, open: true } as never);
    expect(connectionLocale.calls.at(-1)).toBe('uk');
    unmount();
    render(RefundDialog, { ...props, open: false } as never);
    expect(connectionLocale.calls.at(-1)).toBeNull();
  });

  it('has the merchant connect a wallet of the network of the payment', () => {
    const flow = flowOf({ step: 'connect', wallet: null });
    const tree = render(RefundSteps, { flow, labels: defaultLabels, locale: 'en', close: vi.fn() });
    const content = button(tree, ScreenContent);
    expect(content.props.title).toBe('Connect a wallet');
    expect(content.props.subtitle).toBe(
      'The refund goes out on Base, the network of the payment. Any wallet that holds USDC there can send it.',
    );
    (button(tree, PrimaryButton).props.onClick as () => void)();
    expect(flow.connect).toHaveBeenCalled();
  });

  // The amount was asked for with "Continue": the steps after it could only send the refund or leave the window
  describe('has a way back to what to refund', () => {
    const steps = (flow: RefundFlow, extra: Props = {}) =>
      render(RefundSteps, { flow, labels: defaultLabels, locale: 'en', close: vi.fn(), ...extra });
    const backOf = (tree: unknown) =>
      fixture
        .ofType(tree, SecondaryButton)
        .find((element) => element.props.children === defaultLabels.refund.movedBack);
    const shown = (step: 'connect' | 'confirm', flow: Partial<RefundFlow>) => {
      const all = flowOf({ step, ...(step === 'connect' && { wallet: null }), ...flow });
      return step === 'connect' ? steps(all) : confirm(all);
    };

    it.each(['connect', 'confirm'] as const)('on the step "%s", where the refund can be taken back', (step) => {
      const back = vi.fn(async () => undefined);
      const button = backOf(shown(step, { back }));
      expect(button?.props.disabled).toBeFalsy();
      (button?.props.onClick as () => void)();
      expect(back).toHaveBeenCalledOnce();
      unmount();
      expect(backOf(shown(step, { back: null }))).toBeUndefined();
    });

    it('and sends nothing while it goes back', () => {
      const back = vi.fn(async () => undefined);
      const tree = shown('confirm', { back, goingBack: true });
      expect(backOf(tree)?.props.disabled).toBe(true);
      expect(button(tree, PrimaryButton).props).toMatchObject({ disabled: true, busy: false });
    });

    // Continued from the page of the app, the window never had the step with the amount: it started with another one
    it.each([
      ['fiat_value', { mode: 'fiat_value', amount: '15.89', reason: 'Order cancelled' }],
      ['exact_received', { mode: 'exact_received', amount: '15.89', reason: 'Order cancelled' }],
    ])('with what a refund asked for elsewhere was asked for (%s)', async (mode, draft) => {
      const back = vi.fn(async () => undefined);
      const refund = { id: 'rf_1', mode, amount: '15.89', reason: 'Order cancelled' } as never;
      const props = { defaultAmount: '20.00' };
      const step = fixture.ofType(steps(flowOf({ back, refund }), props), ConfirmStep)[0] as ReactElement<Props>;
      await (step.props.flow as RefundFlow).back?.();
      expect(back).toHaveBeenCalledOnce();
      const amount = fixture.ofType(steps(flowOf({ step: 'amount', refund: null }), props), AmountStep)[0];
      expect((amount as ReactElement<Props>).props).toMatchObject({ draft, defaultAmount: '20.00' });
    });

    it('with what was typed in this window, whatever Quasar answered', async () => {
      const typed = { mode: 'fiat_value', amount: '15.8', reason: '' };
      const asked = fixture.ofType(steps(flowOf({ step: 'amount', refund: null })), AmountStep)[0];
      ((asked as ReactElement<Props>).props.onDraft as (draft: object) => void)(typed);
      const step = fixture.ofType(steps(flowOf({ back: vi.fn(async () => undefined) })), ConfirmStep)[0];
      await ((step as ReactElement<Props>).props.flow as RefundFlow).back?.();
      const again = fixture.ofType(steps(flowOf({ step: 'amount', refund: null })), AmountStep)[0];
      expect((again as ReactElement<Props>).props.draft).toEqual(typed);
    });

    it('and says on each of them why Quasar did not take the refund back', () => {
      for (const step of ['connect', 'confirm'] as const) {
        const error = { code: 'request_failed', message: 'network' };
        expect(textOf(shown(step, { back: vi.fn(), error }))).toContain(defaultLabels.refund.unreachable);
        unmount();
      }
    });
  });

  it('shows what goes where before the wallet asks, with the rows of the app', () => {
    const flow = flowOf({ fee: { amount: 12_000_000_000_000n, decimals: 18, symbol: 'ETH' } });
    const tree = confirm(flow, { details: <span>Frozen 7,950 units</span> });
    const text = textOf(tree);
    expect(button(tree, ScreenContent).props.title).toBe('Confirm the refund');
    expect(text).toContain('15.89 USDC Base');
    expect(text).toContain('the payer');
    expect(text).toContain('Holds 4,210.00 USDC');
    expect(text).toContain('≈ 0.000012 ETH · from your wallet');
    expect(text).toContain('Frozen 7,950 units');
    (button(tree, PrimaryButton).props.onClick as () => void)();
    expect(flow.send).toHaveBeenCalled();
  });

  it('names the sender of an unmatched transfer as the one its refund goes back to', () => {
    const flow = flowOf({ refund: { ...(flowOf().refund as object), unmatchedTransfer: 'ut_1' } as never });
    const text = textOf(confirm(flow));
    expect(text).toContain('the sender of this transfer');
    expect(text).not.toContain('the payer');
  });

  it('asks a wallet on another network to switch first, as the checkout does', () => {
    const flow = flowOf({ wrongNetwork: true });
    const tree = confirm(flow);
    expect(fixture.text(button(tree, PrimaryButton).props.children)).toBe('Switch to Base');
    (button(tree, PrimaryButton).props.onClick as () => void)();
    expect(flow.switchNetwork).toHaveBeenCalled();
    expect(flow.send).not.toHaveBeenCalled();
  });

  it('says why a refund was not sent, and offers to send it again or record it', () => {
    const onRecord = vi.fn();
    const tree = confirm(flowOf({ problem: 'notEnough', balance: 1_000_000n }), { onRecord });
    expect(button(tree, ScreenContent).props.title).toBe('Not sent');
    expect(textOf(button(tree, ScreenError))).toBe('Not enough USDC on 0x7a0b…77e1: it holds 1.00 USDC.');
    expect(button(tree, PrimaryButton).props.children).toBe('Send refund');
    (button(tree, SecondaryButton).props.onClick as () => void)();
    expect(onRecord).toHaveBeenCalled();
  });

  it('sends the transaction of a sent refund to Quasar again instead of sending the refund twice', () => {
    const tree = confirm(flowOf({ txKey: '0xrefund', error: { code: 'request_failed', message: 'x' } }));
    expect(button(tree, PrimaryButton).props.children).toBe('Send to Quasar again');
    expect(textOf(tree)).toContain('Quasar has not recorded its transaction yet');
  });

  // Opened again in another tab, a refund its wallet had sent said "Confirm the refund", without its hash or a word
  // that it was sent: the line that says so stood only in the window where handing it over failed
  // Quasar refused the transaction of a transfer that had left: "Nothing was sent" asked for another one, and its hash was
  // gone from the only page that knew it
  describe('of a transfer that left and Quasar did not count', () => {
    const HASH = '0x41be00000000009a07';
    const window = (flow: Partial<RefundFlow>) =>
      render(RefundSteps, {
        flow: flowOf({ refusedTxKey: HASH, ...flow }),
        labels: defaultLabels,
        locale: 'en',
        close: vi.fn(),
        onRecord: vi.fn(),
      });

    it.each([
      ['still waits', { step: 'confirm', error: { code: 'refund_not_submittable', message: '' } }],
      [
        'waits, with no wallet now',
        { step: 'connect', wallet: null, error: { code: 'refund_not_waiting', message: '' } },
      ],
      ['was paid from another tab', { step: 'confirming', phase: 'confirming' }],
      ['is confirmed with another transaction', { step: 'confirmed', phase: 'confirmed' }],
      ['was taken back', { step: 'failed', phase: 'failed' }],
    ] as const)('says that it left, with its hash, and offers to send no other: its refund %s', (_what, flow) => {
      const tree = window(flow);
      expect(button(tree, ScreenContent).props.title).toBe(defaultLabels.refund.sentTitle);
      expect(textOf(tree)).toContain(defaultLabels.refund.sentRefused);
      expect(textOf(tree)).not.toMatch(/nothing was sent/i);
      expect(button(tree, ChainLink).props.hash).toBe(HASH);
      const [main, ...others] = fixture.ofType(tree, PrimaryButton);
      expect(main.props.children).toBe(defaultLabels.refund.close);
      expect(others).toEqual([]);
    });

    it('but to the wallet it came from: it says why, and sends it again from another one', () => {
      const flow = { step: 'confirm', error: { code: 'refund_from_buyer', message: '' } } as const;
      expect(fixture.ofType(window(flow), ConfirmStep)).toHaveLength(1);
      unmount();
      const tree = confirm(flowOf({ refusedTxKey: HASH, ...flow }));
      expect(textOf(tree)).toContain(defaultLabels.refund.failedFromBuyer);
      expect(textOf(tree)).toContain(defaultLabels.refund.sendRefund);
      expect(fixture.ofType(tree, ChainLink).map((link) => link.props.hash)).toContain(HASH);
    });
  });

  // "Not sent" is what nobody knows here: the transfer may be on its way. Nor whether the wallet connected now is the one
  // that was asked, so the text names none
  it('sends the merchant to the wallet that was asked before, to record the refund or send it', () => {
    const tree = confirm(flowOf({ problem: 'askedBefore' }), { onRecord: vi.fn() });
    expect(button(tree, ScreenContent).props.title).toBe(defaultLabels.refund.askedBeforeTitle);
    expect(textOf(tree)).toContain(defaultLabels.refund.askedBefore);
    expect(defaultLabels.refund.askedBefore).not.toContain('{');
    expect(textOf(tree)).not.toMatch(/not sent|nothing was sent/i);
    expect(textOf(tree)).toContain(defaultLabels.refund.sendRefund);
    expect(textOf(tree)).toContain('Record refund');
  });

  // The money had left, the window showed the transaction, and its main button sent the refund once more
  describe('with the transfer Quasar found for that request', () => {
    const HASH = '0x41be00000000009a07';
    const FROM = '0x5a1e000000000000000000000000000000000b0b';
    const { refund: text } = defaultLabels;
    const found = (extra: Partial<RefundFlow> = {}) =>
      flowOf({ foundTxKey: HASH, foundFrom: FROM, recordFound: vi.fn(async () => undefined), ...extra });
    const window = (flow: RefundFlow, more: object = {}) =>
      render(RefundSteps, { flow, labels: defaultLabels, locale: 'en', close: vi.fn(), ...more });
    const screen = (flow: RefundFlow, more: object = {}) =>
      render(FoundStep, { flow, labels: defaultLabels, values: { network: 'Base', wallet: 'MetaMask' }, ...more });
    const press = (tree: unknown, type: unknown) => (button(tree, type).props.onClick as () => void)();

    it.each(['confirm', 'connect'] as const)('stands in place of the step "%s"', (step) => {
      const onRecord = vi.fn();
      const [shown] = fixture.ofType(window(found({ step }), { onRecord }), FoundStep);
      expect((shown.props as Props).onRecord).toBe(onRecord);
      unmount();
      expect(fixture.ofType(window(flowOf({ step })), FoundStep)).toHaveLength(0);
      unmount();
      // Handed over, and not recorded yet: that step hands the same transaction over again
      expect(fixture.ofType(window(flowOf({ step, txKey: HASH })), FoundStep)).toHaveLength(0);
    });

    it('records it with the main button, and asks no wallet', () => {
      const flow = found({ problem: 'askedBefore' });
      const tree = screen(flow);
      expect(button(tree, PrimaryButton).props.children).toBe(text.record);
      expect(fixture.ofType(tree, PrimaryButton)).toHaveLength(1);
      press(tree, PrimaryButton);
      expect(flow.recordFound).toHaveBeenCalledOnce();
      expect(flow.send).not.toHaveBeenCalled();
      expect(textOf(tree)).toContain(text.found);
      expect(fixture.ofType(tree, ChainLink).map((link) => (link.props as Props).hash)).toEqual([HASH, FROM]);
    });

    it('sends the refund quietly, and only on the word that it was another payment', () => {
      const flow = found();
      const quiet = () => button(screen(flow), SecondaryButton).props;
      expect(quiet()).toMatchObject({ children: text.sendRefund, disabled: true });
      expect(textOf(screen(flow))).toContain(text.foundOther);
      const tick = (checked: boolean) =>
        (button(screen(flow), CheckBox).props.onChange as (event: object) => void)({ target: { checked } });
      tick(true);
      expect(quiet().disabled).toBe(false);
      tick(false);
      expect(quiet().disabled).toBe(true);
      tick(true);
      (quiet().onClick as () => void)();
      expect(flow.dismissFound).toHaveBeenCalledBefore(flow.send as never);
      expect(flow.send).toHaveBeenCalledOnce();
      expect(flow.recordFound).not.toHaveBeenCalled();
    });

    it('goes on to connect a wallet where none is', () => {
      const flow = found({ step: 'connect', wallet: null });
      (button(screen(flow), CheckBox).props.onChange as (event: object) => void)({ target: { checked: true } });
      press(screen(flow), SecondaryButton);
      expect(flow.dismissFound).toHaveBeenCalledOnce();
      expect(flow.send).not.toHaveBeenCalled();
    });

    it('has the merchant record it by hand while nobody says which wallet it left', () => {
      const onRecord = vi.fn();
      const flow = found({ foundFrom: null, recordFound: null });
      press(screen(flow, { onRecord }), PrimaryButton);
      expect(onRecord).toHaveBeenCalledWith();
      unmount();
      expect(fixture.ofType(screen(flow), PrimaryButton)).toHaveLength(0);
    });

    it('is busy while it records, with nothing else to press, and says when Quasar does not answer', () => {
      const busy = screen(found({ sending: true }));
      expect(button(busy, PrimaryButton).props.busy).toBe(true);
      expect(button(busy, SecondaryButton).props.disabled).toBe(true);
      expect(button(busy, CheckBox).props.disabled).toBe(true);
      unmount();
      // Ticked before the press, too
      (button(screen(found()), CheckBox).props.onChange as (event: object) => void)({ target: { checked: true } });
      expect(button(screen(found({ sending: true })), SecondaryButton).props.disabled).toBe(true);
      unmount();
      expect(textOf(screen(found({ problem: 'unreachable' })))).toContain(text.unreachable);
      unmount();
      const asked = formatLabel(defaultLabels.walletPrompt.stillWaiting, { wallet: 'MetaMask' });
      expect(textOf(screen(found({ problem: 'stillInWallet' })))).toContain(asked);
    });
  });

  // The other one stands in a phone still: confirmed there after this refund went out, it pays the buyer twice
  it.each(['confirming', 'confirmed'] as const)('says to refuse another request once the refund is %s', (step) => {
    const words = defaultLabels.refund.otherRequest;
    const shown = (otherRequest: boolean) => {
      const flow = flowOf({ step, phase: step, otherRequest });
      const tree = render(RefundSteps, { flow, labels: defaultLabels, locale: 'en', close: vi.fn() });
      unmount();
      return textOf(tree);
    };
    expect(shown(true)).toContain(words);
    expect(shown(false)).not.toContain(words);
  });

  it('says that a refund it holds the transaction of was sent, with its hash, before anything fails', () => {
    const tree = confirm(flowOf({ txKey: '0x41be00000000009a07' }));
    expect(button(tree, ScreenContent).props.title).toBe('Refund sent');
    expect(fixture.ofType(tree, ChainLink).map((link) => (link.props as Props).hash)).toContain('0x41be00000000009a07');
    expect(textOf(tree)).toContain('Quasar has not recorded its transaction yet');
    // Not an error until sending it to Quasar fails
    expect(fixture.ofType(tree, ScreenError)).toHaveLength(0);
    expect(button(tree, PrimaryButton).props.children).toBe('Send to Quasar again');
  });

  it('follows the refund, then shows its credit note and the rows of the app', () => {
    const close = vi.fn();
    const confirming = render(RefundSteps, {
      flow: flowOf({ step: 'confirming', txKey: '0x41be00000000009a07' }),
      labels: defaultLabels,
      locale: 'en',
      close,
    });
    expect(button(confirming, ScreenContent).props.title).toBe('On its way');
    expect(textOf(confirming)).toContain('Base · waiting for confirmation');

    const refund = { id: 'rf_1', creditNoteNumber: 'CN-2026-000004', txHash: '0x41be00000000009a07' } as never;
    const done = render(RefundSteps, {
      flow: flowOf({ step: 'confirmed', phase: 'confirmed', refund }),
      labels: defaultLabels,
      locale: 'en',
      close,
      details: { done: <span>Removed 7,950 units</span> },
    });
    expect(button(done, ScreenContent).props.title).toBe('Refunded');
    expect(textOf(done)).toContain('CN-2026-000004');
    expect(textOf(done)).toContain('Removed 7,950 units');
    (button(done, PrimaryButton).props.onClick as () => void)();
    expect(close).toHaveBeenCalled();
  });

  describe('after its transaction failed on-chain', () => {
    const failed = (flow: RefundFlow) =>
      render(FailedStep, { flow, labels: defaultLabels, locale: 'en', values: {}, recordAction: null, close: vi.fn() });

    it("sends an unmatched transfer's refund back to its row: asked again here it would refund the whole invoice", () => {
      const flow = flowOf({
        step: 'failed',
        phase: 'failed',
        refund: { id: 'rf_2', mode: 'exact_received', unmatchedTransfer: 'ut_1', creditNoteNumber: null } as never,
      });
      const close = vi.fn();
      const tree = render(FailedStep, {
        flow,
        labels: defaultLabels,
        locale: 'en',
        values: {},
        recordAction: 'record',
        close,
      });
      expect(textOf(tree)).toContain(defaultLabels.refund.failedUnmatchedNote);
      expect(fixture.ofType(tree, SecondaryButton)).toHaveLength(0);
      (button(tree, PrimaryButton).props.onClick as () => void)();
      expect(close).toHaveBeenCalledOnce();
      expect(flow.start).not.toHaveBeenCalled();
      expect(flow.preview).not.toHaveBeenCalled();
    });

    it('tells a refund that arrived short in words, and asks for the same refund: the engine sends only the rest', () => {
      const flow = flowOf({
        step: 'failed',
        phase: 'failed',
        refund: {
          id: 'rf_3',
          mode: 'fiat_value',
          amount: '30.00',
          failureReason: 'amount_short',
          creditNoteNumber: null,
        } as never,
      });
      const tree = render(FailedStep, {
        flow,
        labels: defaultLabels,
        locale: 'en',
        values: {},
        recordAction: 'record',
        close: vi.fn(),
      });
      expect(textOf(tree)).toContain(defaultLabels.refund.failedShort);
      expect(textOf(tree)).not.toContain('amount_short');
    });

    // Asked for by its amount, what came in too much became a new refund of the invoice: its whole value went out again
    it.each([
      ['excess', 'the excess', { mode: 'excess' }],
      ['fiat_value', 'its amount', { mode: 'fiat_value', amount: '30.00' }],
      ['exact_received', 'its amount', { mode: 'fiat_value', amount: '30.00' }],
    ] as const)('asks for the rest of a short %s refund as %s', async (mode, _as, asked) => {
      const flow = flowOf({
        step: 'failed',
        phase: 'failed',
        refund: { id: 'rf_6', mode, amount: '30.00', failureReason: 'amount_short', creditNoteNumber: null } as never,
      });
      (button(failed(flow), PrimaryButton).props.onClick as () => void)();
      await vi.waitFor(() => expect(flow.start).toHaveBeenCalledWith(asked));
    });

    // A refund cancelled in the wallet read as a failed transaction, with only the network fee spent
    it.each([
      ['cancelled', 'failedCancelling'],
      ['cancelled_final', 'failedCancelled'],
    ] as const)('says that a refund was cancelled in the wallet: %s', (failureReason, label) => {
      const flow = flowOf({
        step: 'failed',
        phase: 'failed',
        refund: { id: 'rf_5', mode: 'fiat_value', amount: '30.00', failureReason, creditNoteNumber: null } as never,
      });
      const shown = textOf(failed(flow));
      expect(shown).toContain(defaultLabels.refund[label]);
      expect(shown).not.toContain(defaultLabels.refund.failedText.split('{network}')[0]);
    });

    // The code Quasar records is for the code that reads it
    it.each([
      ['refund_from_buyer', 'failedFromBuyer'],
      ['dropped', 'failedDropped'],
      ['withdrawn', 'failedWithdrawn'],
    ] as const)("says why an unmatched transfer's refund failed in words, never as %s", (failureReason, label) => {
      const flow = flowOf({
        step: 'failed',
        phase: 'failed',
        refund: {
          id: 'rf_4',
          mode: 'exact_received',
          unmatchedTransfer: 'ut_1',
          failureReason,
          creditNoteNumber: null,
        } as never,
      });
      const text = textOf(failed(flow));
      expect(text).toContain(defaultLabels.refund[label]);
      expect(text).not.toContain(failureReason);
    });

    // The merchant chose this: under "The refund failed" it read as if something had gone wrong with the money
    it.each([
      ['withdrawn', 'failedWithdrawnTitle'],
      ['cancelled', 'failedCancelledTitle'],
      ['cancelled_final', 'failedCancelledTitle'],
    ] as const)(
      'heads a refund closed by %s with what the merchant did, not with a failure',
      (failureReason, label) => {
        const flow = flowOf({
          step: 'failed',
          phase: 'failed',
          refund: { id: 'rf_6', mode: 'exact_received', failureReason, creditNoteNumber: null } as never,
        });
        expect(button(failed(flow), ScreenContent).props.title).toBe(defaultLabels.refund[label]);
      },
    );

    it('heads a withdrawn refund of an unmatched transfer the same way', () => {
      const flow = flowOf({
        step: 'failed',
        phase: 'failed',
        refund: {
          id: 'rf_7',
          mode: 'exact_received',
          unmatchedTransfer: 'ut_1',
          failureReason: 'withdrawn',
          creditNoteNumber: null,
        } as never,
      });
      expect(button(failed(flow), ScreenContent).props.title).toBe(defaultLabels.refund.failedWithdrawnTitle);
    });

    // An engine with a status of its own for a refund taken back sends `withdrawn` and no failure reason: read by the reason
    // alone, the window said "The refund failed" and that only the network fee was spent
    it.each([
      ['of an invoice', {}],
      ['of an unmatched transfer', { unmatchedTransfer: 'ut_1' }],
    ] as const)('reads the status withdrawn of a refund %s like the reason of an engine before it', (_name, extra) => {
      const flow = flowOf({
        step: 'failed',
        phase: 'failed',
        refund: {
          id: 'rf_8',
          mode: 'exact_received',
          status: 'withdrawn',
          failureReason: null,
          creditNoteNumber: null,
          ...extra,
        } as never,
      });
      const tree = failed(flow);
      expect(button(tree, ScreenContent).props.title).toBe(defaultLabels.refund.failedWithdrawnTitle);
      expect(textOf(tree)).toContain(defaultLabels.refund.failedWithdrawn);
      expect(textOf(tree)).not.toContain(defaultLabels.refund.failedText.split('{network}')[0]);
    });

    it('reads a reason it does not know as a failed transaction, not as a code', () => {
      const flow = flowOf({
        step: 'failed',
        phase: 'failed',
        refund: { id: 'rf_5', mode: 'exact_received', failureReason: 'something_new', creditNoteNumber: null } as never,
      });
      expect(textOf(failed(flow))).not.toContain('something_new');
    });

    it('says why when Quasar refused the refund asked again', () => {
      const flow = flowOf({
        step: 'failed',
        phase: 'failed',
        error: { code: 'refund_may_have_landed', message: 'Check the wallet first' } as never,
      });
      expect(textOf(failed(flow))).toContain(defaultLabels.refund.refusedMayHaveLanded);
      // What Quasar answers is in English: the window speaks the language of the merchant
      expect(textOf(failed(flow))).not.toContain('Check the wallet first');
    });

    it('never shows a refusal it does not know as its code or its English text', () => {
      const flow = flowOf({
        step: 'failed',
        phase: 'failed',
        error: { code: 'something_new', message: 'Some English text' } as never,
      });
      expect(textOf(failed(flow))).toContain(defaultLabels.refund.refusedOther);
      expect(textOf(failed(flow))).not.toContain('Some English text');
      expect(textOf(failed(flow))).not.toContain('something_new');
    });

    it('asks for the same refund again', async () => {
      const flow = flowOf({ step: 'failed', phase: 'failed' });
      const steps = render(RefundSteps, { flow, labels: defaultLabels, locale: 'en', close: vi.fn() });
      expect(fixture.ofType(steps, FailedStep)).toHaveLength(1);
      unmount();
      const tree = failed(flow);
      expect(button(tree, ScreenContent).props.title).toBe('The refund failed');
      (button(tree, PrimaryButton).props.onClick as () => void)();
      await vi.waitFor(() =>
        expect(flow.start).toHaveBeenCalledWith({ mode: 'fiat_value', amount: '15.89', reason: 'Order cancelled' }),
      );
    });

    it('shows what goes out first when the price moved since it was asked for', async () => {
      const flow = flowOf({
        step: 'failed',
        phase: 'failed',
        preview: vi.fn(async () => ({ ...PREVIEW, cryptoAmount: '52000000000000000' })),
      });
      (button(failed(flow), PrimaryButton).props.onClick as () => void)();
      await vi.waitFor(() => expect(flow.preview).toHaveBeenCalled());
      await Promise.resolve();
      expect(flow.start).not.toHaveBeenCalled();
      const tree = failed(flow);
      expect(textOf(tree)).toContain(defaultLabels.refund.movedTitle);
      // That way there is no choice of the exact mode to go back to
      expect(textOf(tree)).not.toContain(defaultLabels.refund.modeExact);
    });

    it('warns of a saved hand-over on the connect step before a wallet connects', () => {
      const flow = flowOf({ step: 'connect', wallet: null, txKey: '0x41be00000000009a07' });
      const tree = render(RefundSteps, { flow, labels: defaultLabels, locale: 'en', close: vi.fn() });
      expect(button(tree, ScreenContent).props.title).toBe(defaultLabels.refund.sentTitle);
      expect(button(tree, ScreenContent).props.subtitle).toBe(defaultLabels.refund.connectHandOverText);
      expect(fixture.ofType(tree, ChainLink).map((link) => (link.props as Props).hash)).toContain(
        '0x41be00000000009a07',
      );
    });

    it.each(['no_matching_transfer', 'transaction_failed', 'dropped'] as const)(
      'shows the double-refund warning before retry when failure reason is %s',
      (failureReason) => {
        const flow = flowOf({
          step: 'failed',
          phase: 'failed',
          refund: { id: 'rf_9', mode: 'fiat_value', amount: '10.00', failureReason, creditNoteNumber: null } as never,
        });
        const tree = failed(flow);
        expect(textOf(tree)).toContain(defaultLabels.refund.failedMayHaveLandedWarning);
      },
    );

    it.each(['cancelled_final', 'withdrawn'] as const)(
      'omits the double-refund warning when failure reason is %s',
      (failureReason) => {
        const flow = flowOf({
          step: 'failed',
          phase: 'failed',
          refund: { id: 'rf_10', mode: 'fiat_value', amount: '10.00', failureReason, creditNoteNumber: null } as never,
        });
        const tree = failed(flow);
        expect(textOf(tree)).not.toContain(defaultLabels.refund.failedMayHaveLandedWarning);
      },
    );

    it('routes the failed step record action with the failed refund ID and failed-refund wording', () => {
      const onRecord = vi.fn();
      const flow = flowOf({
        step: 'failed',
        phase: 'failed',
        refund: {
          id: 'rf_failed_42',
          mode: 'fiat_value',
          amount: '15.89',
          failureReason: 'no_matching_transfer',
          creditNoteNumber: null,
        } as never,
      });
      const steps = render(RefundSteps, {
        flow,
        labels: defaultLabels,
        locale: 'en',
        close: vi.fn(),
        onRecord,
      });
      const failedProps = (fixture.ofType(steps, FailedStep)[0] as ReactElement<Props>).props;
      expect(textOf(failedProps.recordAction)).toContain(defaultLabels.refund.recordFailed);
      expect(textOf(failedProps.recordAction)).toContain(defaultLabels.refund.recordFailedHint);
      const recordBtn = fixture.ofType(failedProps.recordAction, SecondaryButton)[0] as ReactElement<Props>;
      (recordBtn.props.onClick as () => void)();
      expect(onRecord).toHaveBeenCalledWith('rf_failed_42');
    });
  });
});
