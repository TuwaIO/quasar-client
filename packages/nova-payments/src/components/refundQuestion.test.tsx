import type { RefundQuestion } from '@tuwaio/quasar-sdk/checkout';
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

const { render, unmount } = await import('../testing/hookHarness');
const { defaultLabels, formatLabel } = await import('../i18n');
const fixture = await import('../testing/checkoutFixture');
const { ChainLink, CheckBox, DetailRow, PrimaryButton, ScreenContent, ScreenError, SecondaryButton } =
  await import('./ScreenParts');
const { AmountStep, ConfirmStep, FailedStep, QuestionStep, RefundSteps, refusalText } = await import('./RefundButton');
const { RadioCards } = await import('./RadioCards');

type Props = Record<string, unknown>;
const text = defaultLabels.refund;
const POOL = '0x1111111111111111111111111111111111111111';
const LISTED = '0x4444444444444444444444444444444444444444';
const BUYER = '0x3333333333333333333333333333333333333333';
const PARAMS = { mode: 'fiat_value', amount: '5.00', reason: 'Order cancelled' } as const;

const contract: RefundQuestion = {
  invoiceId: 'inv_1',
  params: PARAMS,
  reason: 'sender_is_contract',
  sender: POOL,
  reasons: [],
  institutions: [],
};
const measure: RefundQuestion = {
  invoiceId: 'inv_1',
  params: { ...PARAMS, to: LISTED },
  reason: 'special_measure',
  destination: LISTED,
  reasons: ['fincen:example'],
  institutions: ['Example Exchange'],
};
const ownList: RefundQuestion = {
  invoiceId: 'inv_1',
  params: PARAMS,
  reason: 'merchant_list',
  destination: LISTED,
  reasons: ['merchant:listed'],
  institutions: [],
  listedAt: '2026-12-01T09:30:00.000Z',
};

const SECOND = '0x5555555555555555555555555555555555555555';
const several: RefundQuestion = {
  invoiceId: 'inv_1',
  params: PARAMS,
  reason: 'several_senders',
  accounts: 5,
  senders: [
    { address: BUYER, amount: '30000000' },
    { address: POOL, amount: '15500000', contract: true },
    { address: SECOND },
  ],
  symbol: 'USDC',
  decimals: 6,
  reasons: [],
  institutions: [],
};

/** A refund Quasar asks about: the window stays on the amount step, and the refusal is the question's. */
const flowOf = (question: RefundQuestion | null, extra: Partial<RefundFlow> = {}): RefundFlow => ({
  step: 'amount',
  phase: 'idle',
  question,
  askedWith: null,
  dropQuestion: vi.fn(),
  back: null,
  goingBack: false,
  refusedTxKey: null,
  foundTxKey: null,
  foundFrom: null,
  recordFound: null,
  dismissFound: vi.fn(),
  otherRequest: false,
  refund: null,
  error: question ? { code: 'refund_destination_required', message: 'Say where it goes' } : null,
  transfer: null,
  chainId: null,
  network: '',
  amount: '',
  wallet: null,
  wrongNetwork: false,
  balance: undefined,
  fee: undefined,
  problem: null,
  txKey: null,
  transactionUrl: () => undefined,
  addressUrl: () => undefined,
  canConnect: true,
  connecting: false,
  preview: vi.fn(async () => null),
  start: vi.fn(async () => undefined),
  connect: vi.fn(),
  switchNetwork: vi.fn(async () => undefined),
  send: vi.fn(async () => undefined),
  dismiss: () => undefined,
  sending: false,
  ...extra,
});

/** The window on a flow, rendered again with what the merchant typed and ticked: the step lies inside `RefundSteps`. */
function window(flow: RefundFlow, props: Props = {}) {
  const steps = () => render(RefundSteps, { flow, labels: defaultLabels, locale: 'en', close: vi.fn(), ...props });
  return {
    step: () => fixture.ofType(steps(), QuestionStep)[0] as ReactElement<Props> | undefined,
    steps,
  };
}
/** The question itself, as the window gives it, with an answer typed or ticked. */
const question = (flow: RefundFlow, extra: Props = {}) =>
  render(QuestionStep, {
    flow,
    question: flow.question!,
    labels: defaultLabels,
    locale: 'en',
    answer: { to: '', confirmed: false },
    onAnswer: vi.fn(),
    leave: vi.fn(),
    leaveLabel: text.movedBack,
    ...extra,
  } as never);
const one = (tree: unknown, type: unknown) => fixture.ofType(tree, type)[0] as ReactElement<Props> | undefined;
const field = (tree: unknown) =>
  fixture.elements(tree).find((element) => element.type === 'input') as ReactElement<Props>;
const errors = (tree: unknown) => fixture.ofType(tree, ScreenError).map((error) => error.props.children);
const submit = (tree: unknown) => {
  const form = fixture.elements(tree).find((element) => element.type === 'form') as ReactElement<Props>;
  (form.props.onSubmit as (event: unknown) => void)({ preventDefault: () => undefined });
};

afterEach(() => unmount());

// Quasar prepares no refund to a contract on its own, nor to an address a special measure or the list of the app names.
// The window said "Quasar refused this refund" and had nowhere to answer
describe('where a refund goes, when Quasar asks for it first', () => {
  it('asks in place of the step that asked for the refund, and nowhere else', () => {
    expect(window(flowOf(contract)).step()?.props.question).toBe(contract);
    expect(window(flowOf(contract, { step: 'failed', phase: 'failed' })).step()?.props.question).toBe(contract);
    // While Quasar prepares the refund the window waits, as for any other
    for (const step of ['requesting', 'connect', 'confirm'] as const) {
      expect(window(flowOf(contract, { step })).step()).toBeUndefined();
    }
    expect(one(window(flowOf(null)).steps(), AmountStep)).toBeDefined();
  });

  it('says that a contract sent the payment, shows which, and takes the address the buyer gave', async () => {
    const flow = flowOf(contract);
    let tree = question(flow);
    expect(one(tree, ScreenContent)?.props.title).toBe('Where the refund goes');
    expect(fixture.text(tree)).toContain(text.askContract);
    expect(one(tree, DetailRow)?.props.name).toBe('Sent from');
    expect(one(tree, ChainLink)?.props).toMatchObject({ hash: POOL, address: true });
    // Nothing to confirm: only an address answers
    expect(one(tree, CheckBox)).toBeUndefined();
    expect(field(tree).props).toMatchObject({ required: true, maxLength: 128 });
    expect(one(tree, PrimaryButton)?.props).toMatchObject({ type: 'submit', disabled: true });
    // What Quasar asks is no error of the merchant
    expect(errors(tree)).toEqual([]);

    const onAnswer = vi.fn();
    tree = question(flow, { onAnswer });
    (field(tree).props.onChange as (event: unknown) => void)({ target: { value: ` ${BUYER} ` } });
    expect(onAnswer).toHaveBeenLastCalledWith({ to: ` ${BUYER} `, confirmed: false });
    tree = question(flow, { answer: { to: ` ${BUYER} `, confirmed: false } });
    expect(one(tree, PrimaryButton)?.props.disabled).toBe(false);
    submit(tree);
    // The same refund, to the address: looked at first, as any refund of an amount
    await vi.waitFor(() => expect(flow.start).toHaveBeenCalledWith({ ...PARAMS, to: BUYER }));
    expect(flow.preview).toHaveBeenCalledWith({ ...PARAMS, to: BUYER });
  });

  // The whole refund went to the first address, and nobody was told
  describe('of a payment that came from several addresses', () => {
    type Payer = { address: string };
    /** The list as the step shows it: its options in order, and the text of each. */
    const listOf = (tree: unknown) => {
      const cards = one(tree, RadioCards)!;
      const { items, getKey, isDisabled, children, note } = cards.props as unknown as {
        items: Payer[];
        getKey: (item: Payer) => string;
        isDisabled: (item: Payer) => boolean;
        children: (item: Payer, selected: boolean) => unknown;
        note: (item: Payer) => unknown;
      };
      return {
        cards,
        keys: items.map(getKey),
        off: items.filter(isDisabled).map(getKey),
        texts: items.map((item) => fixture.text(children(item, false))),
        notes: items.map((item) => fixture.text(note(item))),
        choose: (index: number) => (cards.props.onChange as (key: string) => void)(getKey(items[index])),
      };
    };
    /** The step with an answer, as `RefundSteps` keeps it. */
    const answering = (flow: RefundFlow) => {
      let answer: unknown = { to: '', confirmed: false };
      const onAnswer = (next: unknown) => (answer = next);
      return () => question(flow, { answer, onAnswer });
    };

    it('lists them whole, with what each sent where Quasar knows it, and chooses none', () => {
      const tree = question(flowOf(several));
      expect(fixture.text(tree)).toContain(text.askSeveral);
      const { cards, keys, texts, notes } = listOf(tree);
      expect(cards.props).toMatchObject({ value: null, label: text.askAddress });
      expect(keys.slice(0, 3)).toEqual([BUYER, POOL, SECOND]);
      // Shortened, two addresses read the same: the merchant compares it with what the buyer wrote
      expect(texts[0]).toBe(`${BUYER}sent 30.00 USDC`);
      expect(texts[1]).toContain('sent 15.50 USDC');
      expect(texts[1]).toContain(text.askSentByContract);
      expect(texts[2]).toBe(SECOND);
      expect(texts[3]).toBe(text.askAnother);
      // Two more paid whom Quasar does not name: they stand after the last address, not after the other choice
      expect(notes).toEqual(['', '', 'and 2 more', '']);
      expect(field(tree)).toBeUndefined();
      expect(one(tree, PrimaryButton)?.props.disabled).toBe(true);
      expect(one(tree, DetailRow)).toBeUndefined();
    });

    it('says nothing of more addresses where it lists them all', () => {
      expect(listOf(question(flowOf({ ...several, accounts: 3 }))).notes).toEqual(['', '', '', '']);
    });

    it('sends the refund to the address the merchant chooses', async () => {
      const flow = flowOf(several);
      const step = answering(flow);
      listOf(step()).choose(2);
      const tree = step();
      expect(listOf(tree).cards.props.value).toBe(SECOND);
      expect(field(tree)).toBeUndefined();
      expect(one(tree, PrimaryButton)?.props.disabled).toBe(false);
      submit(tree);
      await vi.waitFor(() => expect(flow.start).toHaveBeenCalledWith({ ...PARAMS, to: SECOND }));
    });

    // A pool or an exchange: Quasar refunds none on one press. The address of a smart wallet the buyer gives by hand
    it('shows a contract and does not offer it', () => {
      expect(listOf(question(flowOf(several))).off).toEqual([POOL]);
    });

    it('takes another address, in a field of its own', async () => {
      const flow = flowOf(several);
      const step = answering(flow);
      listOf(step()).choose(3);
      let tree = step();
      expect(field(tree).props).toMatchObject({ required: true, value: '' });
      expect(one(tree, PrimaryButton)?.props.disabled).toBe(true);
      (field(tree).props.onChange as (event: unknown) => void)({ target: { value: LISTED } });
      tree = step();
      submit(tree);
      await vi.waitFor(() => expect(flow.start).toHaveBeenCalledWith({ ...PARAMS, to: LISTED }));
    });

    // Typed, then left for an address of the list: what is in the hidden field goes nowhere
    it('sends what is chosen last, not what was typed before', async () => {
      const flow = flowOf(several);
      const step = answering(flow);
      listOf(step()).choose(3);
      (field(step()).props.onChange as (event: unknown) => void)({ target: { value: LISTED } });
      listOf(step()).choose(0);
      submit(step());
      await vi.waitFor(() => expect(flow.start).toHaveBeenCalledWith({ ...PARAMS, to: BUYER }));
      // Back at the other choice, what was typed is there
      listOf(step()).choose(3);
      expect(field(step()).props.value).toBe(LISTED);
    });

    it('says how to refund several of them only where a refund may be of a part', () => {
      expect(fixture.text(question(flowOf(several)))).toContain(text.askSplit);
      expect(fixture.text(question(flowOf({ ...several, mustBeWhole: true })))).not.toContain(text.askSplit);
      expect(fixture.text(question(flowOf(contract)))).not.toContain(text.askSplit);
    });

    it('asks for an address where Quasar names none of them', () => {
      const tree = question(flowOf({ ...several, senders: [] }));
      expect(one(tree, RadioCards)).toBeUndefined();
      expect(fixture.text(tree)).toContain(text.askSeveral);
      expect(field(tree).props.required).toBe(true);
    });

    it('starts anew with another list', () => {
      const asked = window(flowOf(several));
      const key = asked.step()!.key;
      const next = window(flowOf({ ...several, senders: [{ address: BUYER }, { address: SECOND }] }));
      expect(next.step()!.key).not.toBe(key);
    });

    it('gives the focus back to the address Quasar refused', () => {
      const refused = { code: 'sender_blocked', message: 'x', status: 409 };
      const answer = { to: '', confirmed: false, payer: BUYER };
      const tree = question(flowOf(several), { answer });
      const chosen = { focus: vi.fn() };
      const querySelector = vi.fn((selector: string) => (selector.startsWith('input') ? null : chosen));
      const fields = fixture.elements(tree).find((element) => element.type === 'fieldset')!;
      (fields.props.ref as { current: unknown }).current = { querySelector };
      question(flowOf(several, { error: refused }), { answer });
      expect(querySelector).toHaveBeenCalledWith('[role="radio"][aria-checked="true"]');
      expect(chosen.focus).toHaveBeenCalledOnce();
    });
  });

  // A later Quasar may ask for a reason of its own: an address answers it as well
  it('asks for an address where it does not know the reason', async () => {
    const later: RefundQuestion = { ...contract, reason: 'unknown', sender: undefined };
    const flow = flowOf(later);
    const tree = question(flow, { answer: { to: BUYER, confirmed: false } });
    expect(fixture.text(tree)).toContain(text.askUnknown);
    expect(one(tree, CheckBox)).toBeUndefined();
    expect(field(tree).props.required).toBe(true);
    submit(tree);
    await vi.waitFor(() => expect(flow.start).toHaveBeenCalledWith({ ...PARAMS, to: BUYER }));
  });

  it('asks nothing of Quasar without an answer, whatever submits the form', () => {
    const flow = flowOf(contract);
    submit(question(flow, { answer: { to: '   ', confirmed: false } }));
    expect(flow.preview).not.toHaveBeenCalled();
    expect(flow.start).not.toHaveBeenCalled();
  });

  it('lets the merchant confirm an address special measures list, which it shows whole', async () => {
    const flow = flowOf(measure);
    let tree = question(flow);
    expect(fixture.text(tree)).toContain(formatLabel(text.askMeasure, { institution: 'Example Exchange' }));
    expect(fixture.text(tree)).not.toContain('{institution}');
    expect(fixture.text(tree)).toContain(text.askConfirm);
    // What is confirmed is an address: shortened, two addresses read the same
    expect(fixture.text(tree)).toContain(LISTED);
    expect(one(tree, DetailRow)).toBeUndefined();
    expect(field(tree).props.required).toBe(false);

    const onAnswer = vi.fn();
    tree = question(flow, { onAnswer });
    (one(tree, CheckBox)?.props.onChange as (event: unknown) => void)({ target: { checked: true } });
    expect(onAnswer).toHaveBeenLastCalledWith({ to: '', confirmed: true });
    tree = question(flow, { answer: { to: '', confirmed: true } });
    submit(tree);
    await vi.waitFor(() =>
      expect(flow.start).toHaveBeenCalledWith({ ...PARAMS, to: LISTED, confirmReasons: ['fincen:example'] }),
    );
  });

  // A confirmation is of the listed address alone
  it('takes one answer: the box or another address', async () => {
    const flow = flowOf({ ...measure, params: { ...measure.params, confirmReasons: ['fincen:example'] } });
    let tree = question(flow, { answer: { to: '', confirmed: true } });
    expect(field(tree).props.disabled).toBe(true);
    expect(one(tree, CheckBox)?.props).toMatchObject({ checked: true, disabled: false });
    tree = question(flow, { answer: { to: BUYER, confirmed: false } });
    expect(field(tree).props.disabled).toBe(false);
    expect(one(tree, CheckBox)?.props).toMatchObject({ checked: false, disabled: true });
    submit(tree);
    await vi.waitFor(() => expect(flow.start).toHaveBeenCalledWith({ ...PARAMS, to: BUYER }));
  });

  it('says since when the list of the app holds the address, by its date', () => {
    const tree = question(flowOf(ownList));
    expect(fixture.text(tree)).toContain(text.askOwnList);
    expect(fixture.text(tree)).toContain('on your list since Dec 1, 2026');
    expect(fixture.text(question(flowOf(measure)))).not.toContain('on your list since');
  });

  it.each<[string, Partial<RefundQuestion>, number]>([
    ['each institution, once for each', { institutions: ['Example Exchange', 'Another'] }, 2],
    ['the measure alone, where Quasar names no institution', { institutions: [] }, 1],
    [
      'the list of the app beside the measure, where it holds the address too',
      { reasons: ['fincen:example', 'merchant:listed'], listedAt: ownList.listedAt },
      2,
    ],
  ])('says why with %s', (_, extra, sentences) => {
    const tree = question(flowOf({ ...measure, ...extra }));
    const said = fixture.text(tree);
    const names = extra.institutions ?? ['Example Exchange'];
    const why = [
      ...names.map((institution) => formatLabel(text.askMeasure, { institution })),
      ...(names.length === 0 ? [text.askMeasureUnnamed] : []),
      ...(extra.reasons ? [text.askOwnList] : []),
    ];
    expect(why).toHaveLength(sentences);
    for (const sentence of why) expect(said).toContain(sentence);
    expect(said.includes(text.askOwnList)).toBe(Boolean(extra.reasons));
    expect(said.includes(text.askMeasureUnnamed)).toBe(names.length === 0);
  });

  it('says why in the words of the app when it gave them', () => {
    const tree = question(flowOf({ ...measure, text: 'In the language of the reader' }));
    expect(fixture.text(tree)).toContain('In the language of the reader');
    expect(fixture.text(tree)).not.toContain('TUWA');
    expect(one(tree, CheckBox)).toBeDefined();
  });

  it('stays with what was typed when Quasar refuses the answer, and says why at the field', () => {
    const refused = { code: 'refund_destination_invalid', message: 'Not an address', status: 400 };
    const tree = question(flowOf(contract, { error: refused }), { answer: { to: 'nonsense', confirmed: false } });
    expect(errors(tree)).toEqual(['This is not an address of the network of the payment.']);
    expect(field(tree).props).toMatchObject({ value: 'nonsense', 'aria-invalid': true });
    const described = field(tree).props['aria-describedby'];
    expect(described).toBeTruthy();
    expect(fixture.elements(tree).some((element) => element.props.id === described)).toBe(true);

    // Nothing is wrong with the address when the network did not answer
    const unread = question(flowOf(contract, { error: { code: 'chain_unavailable', message: 'x', status: 503 } }));
    expect(errors(unread)).toEqual(['The network could not be read. Try again later.']);
    expect(field(unread).props['aria-invalid']).toBeUndefined();
  });

  it('keeps what was typed while the window waits for Quasar, and starts anew with another question', () => {
    const asked = window(flowOf(contract));
    const typed = { to: BUYER, confirmed: false };
    (asked.step()!.props.onAnswer as (answer: unknown) => void)(typed);
    expect(asked.step()!.props.answer).toEqual(typed);
    // The wait takes the step away, and a refusal brings it back
    window(flowOf(contract, { step: 'requesting' })).steps();
    expect(asked.step()!.props.answer).toEqual(typed);
    // The address named is listed too: this is another question, about that address
    const next = window(flowOf(measure)).step()!;
    expect(next.props.answer).toEqual({ to: '', confirmed: false });
    expect(next.key).not.toBe(asked.step()!.key);
  });

  it('locks the answer while Quasar looks at it', () => {
    let looked!: (preview: null) => void;
    const flow = flowOf(contract, { preview: vi.fn(() => new Promise<null>((resolve) => (looked = resolve))) });
    const answer = { to: BUYER, confirmed: false };
    submit(question(flow, { answer }));
    const tree = question(flow, { answer });
    expect(one(tree, PrimaryButton)?.props.busy).toBe(true);
    expect(one(tree, SecondaryButton)?.props.disabled).toBe(true);
    expect(fixture.elements(tree).find((element) => element.type === 'fieldset')?.props.disabled).toBe(true);
    looked(null);
  });

  it('shows what goes out first when the price moved, and goes on with the answer', async () => {
    const preview = {
      amount: '5.00',
      currency: 'USD',
      symbol: 'ETH',
      decimals: 18,
      cryptoAmount: '3000000000000000',
      received: '40000000000000000',
      atPaymentRate: '2000000000000000',
      exactPossible: true,
    };
    const flow = flowOf(contract, { preview: vi.fn(async () => preview) });
    const props = { answer: { to: BUYER, confirmed: false } };
    submit(question(flow, props));
    await vi.waitFor(() => expect(one(question(flow, props), ScreenContent)?.props.title).toBe('The price has moved'));
    expect(flow.start).not.toHaveBeenCalled();
    (one(question(flow, props), PrimaryButton)?.props.onClick as () => void)();
    await vi.waitFor(() => expect(flow.start).toHaveBeenCalledWith({ ...PARAMS, to: BUYER }));
  });

  it('goes back to what to refund, or to the refund that failed', () => {
    const flow = flowOf(contract);
    const step = window(flow).step()!;
    expect(step.props.leaveLabel).toBe('Back');
    (step.props.leave as () => void)();
    expect(flow.dropQuestion).toHaveBeenCalledOnce();
    const leave = vi.fn();
    (one(question(flow, { leave }), SecondaryButton)?.props.onClick as () => void)();
    expect(leave).toHaveBeenCalledOnce();
  });

  // The app worked out what to refund and skipped that step: back there the merchant could ask for another refund
  it('closes the window of a refund the app worked out, which has no step to go back to', () => {
    const close = vi.fn();
    const flow = flowOf(contract);
    const step = window(flow, { params: PARAMS, close }).step()!;
    expect(step.props.leaveLabel).toBe('Close');
    (step.props.leave as () => void)();
    expect(close).toHaveBeenCalledOnce();
    expect(flow.dropQuestion).not.toHaveBeenCalled();

    const failed = flowOf(contract, { step: 'failed', phase: 'failed' });
    const again = window(failed, { params: PARAMS, close }).step()!;
    expect(again.props.leaveLabel).toBe('Back');
    (again.props.leave as () => void)();
    expect(failed.dropQuestion).toHaveBeenCalledOnce();
  });

  // The button that led here is gone: without the focus a screen reader reads nothing of the question
  it('takes the focus on its heading', () => {
    const tree = question(flowOf(contract));
    const form = fixture.elements(tree).find((element) => element.type === 'form')!;
    const focus = vi.fn();
    const querySelector = vi.fn(() => ({ focus }));
    (form.props.ref as (node: unknown) => void)({ querySelector });
    expect(querySelector).toHaveBeenCalledWith('[data-novapay-heading]');
    expect(focus).toHaveBeenCalledOnce();
    (form.props.ref as (node: unknown) => void)(null);
  });
});

// Locked while Quasar looks at it, the answer loses the focus, and a person at the keyboard had to find the field again
describe('the focus after Quasar looked at an answer', () => {
  const REFUSED = { code: 'refund_destination_invalid', message: 'Not an address', status: 400 };
  const answer = { to: 'nonsense', confirmed: false };
  /** The fields of the step as the page has them: what is asked of them, and the focus they give. */
  const fieldsOf = (tree: unknown) => {
    const focus = vi.fn();
    const querySelector = vi.fn(() => ({ focus }));
    const fields = fixture.elements(tree).find((element) => element.type === 'fieldset')!;
    (fields.props.ref as { current: unknown }).current = { querySelector };
    return { focus, querySelector };
  };

  it('goes back to the answer Quasar refused', () => {
    const { focus, querySelector } = fieldsOf(question(flowOf(contract), { answer }));
    question(flowOf(contract), { answer });
    expect(focus).not.toHaveBeenCalled();
    question(flowOf(contract, { error: REFUSED }), { answer });
    // The one that can be changed: the other answer is off
    expect(querySelector).toHaveBeenCalledWith('input:enabled');
    expect(focus).toHaveBeenCalledOnce();
    // Typing on takes it nowhere
    question(flowOf(contract, { error: REFUSED }), { answer: { to: '0x', confirmed: false } });
    expect(focus).toHaveBeenCalledOnce();
  });

  it('waits for the fields to open: a locked one takes no focus', async () => {
    let looked!: (shown: 'refused') => void;
    const flow = flowOf(contract, { preview: vi.fn(() => new Promise<'refused'>((resolve) => (looked = resolve))) });
    const { focus } = fieldsOf(question(flow, { answer }));
    submit(question(flow, { answer }));
    // The refusal is there before the lock is off
    const refused = { ...flow, error: REFUSED };
    question(refused, { answer });
    expect(focus).not.toHaveBeenCalled();
    looked('refused');
    await vi.waitFor(() => expect(one(question(refused, { answer }), PrimaryButton)?.props.busy).toBe(false));
    expect(focus).toHaveBeenCalledOnce();
  });
});

describe('a refund the merchant answered about', () => {
  const refund = { id: 'rf_1', mode: 'fiat_value', amount: '5.00', reason: 'Order cancelled', to: BUYER } as never;
  const transfer = {
    family: 'eip155',
    chainId: 8453,
    to: BUYER,
    token: 'native',
    amount: '1',
    decimals: 18,
    symbol: 'ETH',
  } as never;
  const recipient = (extra: Partial<RefundFlow>) =>
    fixture.text(
      render(ConfirmStep, {
        flow: flowOf(null, { step: 'confirm', refund, transfer, ...extra }),
        labels: defaultLabels,
        locale: 'en',
        values: {},
        recordAction: null,
      }),
    );

  const transferred = { ...(refund as object), unmatchedTransfer: 'ut_1' } as never;
  const NOTES = ['the address you named', 'the sender of this transfer', 'the payer'];

  // Quasar knows nothing of an address the merchant typed: "the payer" under it read as a check nobody made
  it.each<[string, Partial<RefundFlow>, string | null]>([
    ['the address they named', { askedWith: { ...PARAMS, to: BUYER } }, 'the address you named'],
    [
      'the address they named for a transfer, not its sender',
      { refund: transferred, askedWith: { to: BUYER } },
      'the address you named',
    ],
    ['the payer, when they confirmed that address', { askedWith: { confirmReasons: ['fincen:example'] } }, 'the payer'],
    ['the sender of a transfer', { refund: transferred, askedWith: {} }, 'the sender of this transfer'],
    // A colleague or the API may have named an address, and Quasar does not say
    ['nobody by name, when it was asked for elsewhere', { askedWith: null }, null],
    ['nobody by name, for a transfer too', { refund: transferred, askedWith: null }, null],
  ])('is confirmed as going to %s', (_, extra, note) => {
    const said = recipient(extra);
    expect(NOTES.filter((one) => said.includes(one))).toEqual(note ? [note] : []);
  });

  it('goes to the same address when it is asked for again after it failed', async () => {
    const failed = (askedWith: RefundFlow['askedWith']) =>
      flowOf(null, { step: 'failed', phase: 'failed', refund, askedWith });
    const again = async (flow: RefundFlow) => {
      const tree = render(FailedStep, {
        flow,
        labels: defaultLabels,
        locale: 'en',
        values: {},
        recordAction: null,
        close: vi.fn(),
      });
      (one(tree, PrimaryButton)?.props.onClick as () => void)();
      await vi.waitFor(() => expect(flow.start).toHaveBeenCalled());
      return vi.mocked(flow.start).mock.calls[0][0];
    };
    expect(await again(failed({ ...PARAMS, to: BUYER }))).toEqual({ ...PARAMS, to: BUYER });
    unmount();
    const confirmed = { ...PARAMS, confirmReasons: ['fincen:example'] };
    expect(await again(failed(confirmed))).toEqual(confirmed);
    unmount();
    expect(await again(failed(PARAMS))).toEqual(PARAMS);
    unmount();
    expect(await again(failed(null))).toEqual(PARAMS);
  });
});

it('says what there is to do about an answer Quasar refused', () => {
  expect(refusalText({ code: 'refund_destination_invalid' }, text)).toBe(text.refusedAddress);
  expect(refusalText({ code: 'chain_unavailable' }, text)).toBe(text.refusedNetwork);
  expect(text.refusedAddress).toBeTruthy();
  expect(text.refusedNetwork).toBeTruthy();
});
