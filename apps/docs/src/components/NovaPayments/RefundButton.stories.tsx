import type { Meta, StoryObj } from '@storybook/react-vite';
import { primaryButtonClasses } from '@tuwaio/nova-core/utils';
import { NovaPaymentsProvider, RefundButton, RefundDialog, type RefundRequest } from '@tuwaio/nova-payments';
import { createRefundStore, type RefundState } from '@tuwaio/quasar-sdk/checkout';
import { useMemo, useState } from 'react';
import { action } from 'storybook/actions';
import { expect, userEvent, within } from 'storybook/test';

import { STORY_OWN_CONNECTION } from '../../utils/payments/ownConnection';
import { PaymentsConnectionCaption } from '../../utils/payments/PaymentsConnectionCaption';
import {
  type SimulatedConnection,
  SimulatedWallet,
  type SimulatedWalletOptions,
} from '../../utils/payments/simulatedWallet';

type Refund = NonNullable<RefundState['refund']>;

/** How the simulated Quasar answers a refund. */
interface RefundSimulation {
  /** The network of the payment. */
  chain?: 'base' | 'solana';
  /** Quasar knows the payer's wallet. */
  payer?: boolean;
  /**
   * What happens to the refund transaction: confirmed, failed on-chain, not taken by Quasar the first time, taken with the
   * answer lost on its way back, or not counted for this refund, which was paid from elsewhere meanwhile.
   */
  outcome?: 'confirmed' | 'failed' | 'notTaken' | 'answerLost' | 'notCounted';
  /** The price moved since the payment, so the amount takes another number of tokens. */
  moved?: boolean;
  /** A tab that is gone asked its wallet to send this refund, and nobody knows what came of it. */
  asked?: boolean;
  /** The same, and Quasar finds on the network what that wallet sent. */
  found?: boolean;
  /**
   * What Quasar asks about before it prepares a refund: a contract that sent the payment, the several addresses it came
   * from, or an address a list names.
   */
  asks?: keyof typeof ASKED;
}

type StoryProps = RefundSimulation & {
  wallet?: SimulatedConnection;
  walletOptions?: SimulatedWalletOptions;
  params?: RefundRequest;
  locale?: string;
  record?: boolean;
  trigger?: boolean;
  /** Whose wallet connection the refund uses, shown above it: the app's (the simulated wallet) or Nova's own. */
  connection?: 'app' | 'own';
};

const PAYMENT = {
  base: {
    chainId: 'eip155:84532',
    assetId: 'eip155:84532/erc20:0x036CbD53842c5426634e7929541eC2318f3dCF7e',
    to: '0x9c1e5b8f0d6a4e2c7b3a1f9e8d7c6b5a4f3e4f02',
  },
  solana: {
    chainId: 'solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1',
    assetId: 'solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1/token:4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU',
    to: '7Np41oeYqPefeNQEHSv1UDhYrehxin3NStELsSKCT4K2',
  },
};

const LISTED = '0x5b38Da6a701c568545dCfcB03FcB875f56beddC4';
const BUYER = '0xAb8483F64d9C6d1EcF9b849Ae677dD3315835cb2';

/** What Quasar wants to know before it prepares a refund, as the details of its refusal say it. */
const ASKED = {
  contract: { reason: 'sender_is_contract', sender: PAYMENT.base.to },
  several: {
    reason: 'several_senders',
    accounts: 4,
    senders: [
      { address: BUYER, amount: '12000000' },
      { address: PAYMENT.base.to, amount: '5000000', contract: true },
      { address: '0x4B20993Bc481177ec7E8f571ceCaE8A9e22C02db', amount: '2000000' },
    ],
    symbol: 'USDC',
    decimals: 6,
  },
  specialMeasure: {
    reason: 'special_measure',
    destination: LISTED,
    reasons: ['fincen:example', 'merchant:listed'],
    measures: [{ measure: { institution: 'Example Exchange' } }],
    listedAt: '2026-12-01T09:30:00.000Z',
  },
  ownList: {
    reason: 'merchant_list',
    destination: LISTED,
    reasons: ['merchant:listed'],
    measures: [],
    listedAt: '2026-12-01T09:30:00.000Z',
  },
};

/** A refusal of Quasar as a Server Action gives it back. */
const refused = (code: string, status: number, details?: Record<string, unknown>) => ({
  refused: { code, status, message: code, details },
});

/** What the closed tab left in the browser, kept in memory so that no other story finds it. */
const requestOfClosedTab = () => {
  const items = new Map([
    [
      'quasar-sdk:refundRequests',
      JSON.stringify([{ id: 'closed_tab', refundId: 'rf_story', invoiceId: 'inv_story', at: Date.now() }]),
    ],
  ]);
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  };
};

/** What Quasar found on the network for the request of the closed tab: its wallet sent the refund, and nobody saw it. */
const SENT_BY_CLOSED_TAB = {
  id: 'ask_closed_tab',
  txHash: `0x${'5e'.repeat(32)}`,
  from: '0x4B20993Bc481177ec7E8f571ceCaE8A9e22C02db',
  refundStatus: 'requested',
};

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** A refund store on a simulated Quasar: a moment per call, the refund confirmed or failed two seconds after it is sent. */
function simulatedRefundStore({
  chain = 'base',
  payer = true,
  outcome = 'confirmed',
  moved = false,
  asked = false,
  found = false,
  asks,
}: RefundSimulation) {
  const payment = PAYMENT[chain];
  let refund: Refund;
  let sentAt = 0;
  let lost = false;
  const refusalOf = ({ to, confirmReasons }: NonNullable<RefundRequest>) => {
    if (to !== undefined && !/^0x[0-9a-f]{40}$/i.test(to)) return refused('refund_destination_invalid', 400);
    const answered = to !== undefined || confirmReasons !== undefined;
    return asks && !answered ? refused('refund_destination_required', 409, ASKED[asks]) : null;
  };
  return createRefundStore({
    // Each story starts clean: a kept transaction would carry over to the next one, as it does over a reload
    handOverStorage: asked ? requestOfClosedTab() : null,
    // The token fell since the payment: the amount takes more of it, and the window shows that before asking
    preview: async (invoiceId, params) => {
      await wait(400);
      const refusal = refusalOf(params);
      if (refusal) return refusal;
      const amount = params.amount ?? '20.00';
      const atPaymentRate = Math.round(Number(amount) * 1_000_000);
      return {
        amount,
        currency: 'USD',
        cryptoAmount: String(moved ? Math.round(atPaymentRate * 1.3) : atPaymentRate),
        symbol: 'USDC',
        decimals: 6,
        received: '49000000',
        atPaymentRate: String(atPaymentRate),
        exactPossible: true,
      };
    },
    request: async (invoiceId, params) => {
      action('request')(invoiceId, params);
      await wait(700);
      const refusal = refusalOf(params);
      if (refusal) return refusal;
      const to = params.to ?? (params.confirmReasons ? LISTED : payment.to);
      const amount = params.mode === 'exact_received' ? '20.00' : (params.amount ?? '20.00');
      refund = {
        id: 'rf_story',
        object: 'refund',
        invoiceId,
        status: 'requested',
        amount,
        currency: 'USD',
        mode: params.mode ?? 'fiat_value',
        cryptoAmount: String(Math.round(Number(amount) * 1_000_000)),
        assetId: payment.assetId,
        chainId: payment.chainId,
        to,
        txHash: null,
        from: null,
        reason: params.reason ?? null,
        failureReason: null,
        creditNoteNumber: null,
        createdAt: new Date().toISOString(),
        confirmedAt: null,
      };
      return {
        refund,
        instructions: {
          chainId: payment.chainId,
          assetId: payment.assetId,
          to: payer ? to : null,
          amount: refund.cryptoAmount,
          decimals: 6,
          symbol: 'USDC',
        },
      };
    },
    submit: async (refundId, params) => {
      action('submit')(refundId, params);
      await wait(700);
      if (outcome === 'notTaken' && !lost) {
        lost = true;
        throw new Error('Quasar did not answer');
      }
      if (outcome === 'notCounted') {
        refund = { ...refund, status: 'confirmed', txHash: `0x${'5e'.repeat(32)}` };
        return refused('refund_not_submittable', 409);
      }
      sentAt = Date.now();
      refund = { ...refund, status: 'submitted', txHash: params.txHash, from: params.from };
      if (outcome === 'answerLost') throw new Error('Failed to fetch');
      return refund;
    },
    get: async () => {
      if (refund.status === 'submitted' && Date.now() - sentAt > 2000) {
        refund =
          outcome === 'failed'
            ? { ...refund, status: 'failed', failureReason: 'The transaction reverted on Base Sepolia.' }
            : {
                ...refund,
                status: 'confirmed',
                creditNoteNumber: 'TEST-CN-2026-4',
                confirmedAt: new Date().toISOString(),
              };
      }
      return refund;
    },
    // Told of each request to a wallet, Quasar looks at the network for the one nobody saw answered
    ...(found && {
      askWallet: async (refundId, { id, seen }) => {
        action('askWallet')(refundId, seen);
        await wait(300);
        if (!seen.includes(SENT_BY_CLOSED_TAB.id)) {
          return refused('refund_asked_before', 409, { requests: [{ ...SENT_BY_CLOSED_TAB, refundId }] });
        }
        const askedInWallet = [{ id, at: new Date().toISOString(), actor: 'you' }];
        return { ...refund, askedInWallet, amountToSend: refund.cryptoAmount };
      },
    }),
    withdraw: async (refundId) => {
      action('withdraw')(refundId);
      await wait(400);
      refund = { ...refund, status: 'withdrawn' };
      return refund;
    },
    pollMs: 500,
  });
}

/** A refund of a paid 20 USD invoice on a simulated Quasar and wallet: no network. */
function SimulatedRefund({
  wallet,
  walletOptions,
  params,
  locale,
  record,
  trigger,
  connection,
  ...simulation
}: StoryProps) {
  const { chain, payer, outcome, moved, asked, found, asks } = simulation;
  const store = useMemo(
    () => simulatedRefundStore({ chain, payer, outcome, moved, asked, found, asks }),
    [chain, payer, outcome, moved, asked, found, asks],
  );
  const [open, setOpen] = useState(true);
  const props = {
    store,
    invoiceId: 'inv_story',
    invoice: 'TEST-INV-2026-42',
    currency: 'USD',
    refundable: '20.00 USD',
    params,
    locale,
    onRecord: record ? action('onRecord') : undefined,
    onRefunded: action('onRefunded'),
  };
  const refund = (
    <>
      {connection && <PaymentsConnectionCaption />}
      {trigger ? (
        <RefundButton {...props} />
      ) : (
        <>
          {/* The opener stays in the page: the dialog gives the focus back to it when it closes */}
          <button type="button" onClick={() => setOpen(true)} className={primaryButtonClasses}>
            Open the refund
          </button>
          <RefundDialog {...props} open={open} onOpenChange={setOpen} />
        </>
      )}
    </>
  );
  // Nova's own connection: no Satellite store above, a real Nova Connect modal
  if (connection === 'own') {
    return <NovaPaymentsProvider ownConnection={STORY_OWN_CONNECTION}>{refund}</NovaPaymentsProvider>;
  }
  return (
    <SimulatedWallet connection={wallet} options={walletOptions}>
      {refund}
    </SimulatedWallet>
  );
}

const meta: Meta<typeof SimulatedRefund> = {
  title: 'Nova Payments/Refunds/RefundButton',
  component: SimulatedRefund,
  parameters: { layout: 'centered' },
  args: { chain: 'base', payer: true, outcome: 'confirmed', record: true },
  argTypes: {
    chain: { control: 'inline-radio', options: ['base', 'solana'] },
    outcome: { control: 'inline-radio', options: ['confirmed', 'failed', 'notTaken', 'answerLost', 'notCounted'] },
    asks: { control: 'select', options: [undefined, 'contract', 'several', 'specialMeasure', 'ownList'] },
    connection: { control: false },
  },
};
export default meta;

type Story = StoryObj<typeof SimulatedRefund>;

const METAMASK_ON_BASE_SEPOLIA: SimulatedConnection = {
  address: '0x7a0b3c4d5e6f708192a3b4c5d6e7f8091a2b77e1',
  chainId: 84532,
  connectorType: 'evm:metamask',
};
const EVERYTHING: RefundRequest = { mode: 'exact_received', reason: 'Order cancelled' };
/** What the window says while Quasar takes the transaction, and while it looks for one whose answer got lost. */
const HANDING_OVER = 'Sending the transaction to Quasar…';

/** The page of a paid invoice: "Refund" opens the window. */
export const Button: Story = { args: { trigger: true } };

/** What to refund: an amount of the invoice currency or the tokens received. */
export const Amount: Story = {};

/** The app worked out the refund: the window asks for a wallet of the payment's network at once. */
export const ConnectWallet: Story = { args: { params: EVERYTHING } };

/**
 * The price moved since the payment: "Continue" shows how many tokens go out against what came in, before the refund is
 * asked for, since a requested refund holds its amount.
 */
export const PriceMoved: Story = { args: { moved: true, wallet: METAMASK_ON_BASE_SEPOLIA } };

/** Until the wallet is asked, "Back" takes the refund back and returns to its amount, as it was typed. */
export const BackToAmount: Story = {
  args: { wallet: METAMASK_ON_BASE_SEPOLIA },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.type(await page.findByRole('textbox', { name: /Amount/ }), '10.00');
    await userEvent.click(page.getByRole('button', { name: 'Continue' }));
    await userEvent.click(await page.findByRole('button', { name: 'Back' }, { timeout: 5000 }));
    const amount = await page.findByRole('textbox', { name: /Amount/ }, { timeout: 5000 });
    await expect(amount).toHaveValue('10.00');
    await userEvent.clear(amount);
    await userEvent.type(amount, '4.00');
    await userEvent.click(page.getByRole('button', { name: 'Continue' }));
    await expect(await page.findByText('4.00 USDC', {}, { timeout: 5000 })).toBeVisible();
  },
};

/**
 * The payment came from a contract (a pool, a router, an exchange), and a refund sent back to it may be lost: Quasar
 * asks where the refund goes first, and the window takes the address the buyer gave the merchant.
 */
export const PaidByContract: Story = {
  args: { asks: 'contract', wallet: METAMASK_ON_BASE_SEPOLIA },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.type(await page.findByRole('textbox', { name: /Amount/ }), '10.00');
    await userEvent.click(page.getByRole('button', { name: 'Continue' }));
    const address = await page.findByRole('textbox', { name: /Refund address/ }, { timeout: 5000 });
    await expect(page.getByRole('heading', { name: 'Where the refund goes' })).toHaveFocus();
    await userEvent.type(address, 'not an address{Enter}');
    await expect(await page.findByText(/not an address of the network/, {}, { timeout: 5000 })).toBeVisible();
    await userEvent.clear(address);
    await userEvent.type(address, BUYER);
    await userEvent.click(page.getByRole('button', { name: 'Continue' }));
    await expect(await page.findByText('the address you named', {}, { timeout: 5000 })).toBeVisible();
  },
};

/**
 * The payment came from several addresses, and Quasar cannot tell which of them is the buyer's: the merchant chooses the
 * one the buyer names, or enters another. A contract among them is shown and cannot be chosen.
 */
export const PaidFromSeveralAddresses: Story = {
  args: { asks: 'several', wallet: METAMASK_ON_BASE_SEPOLIA },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.type(await page.findByRole('textbox', { name: /Amount/ }), '10.00');
    await userEvent.click(page.getByRole('button', { name: 'Continue' }));
    const list = await page.findByRole('radiogroup', { name: 'Refund address' }, { timeout: 5000 });
    await expect(page.getByRole('heading', { name: 'Where the refund goes' })).toHaveFocus();
    const [first, contract, last, another] = within(list).getAllByRole('radio');
    for (const option of [first, contract, last, another]) await expect(option).not.toBeChecked();
    await expect(page.getByRole('button', { name: 'Continue' })).toBeDisabled();
    await userEvent.click(contract, { pointerEventsCheck: 0 });
    await expect(contract).not.toBeChecked();
    // The keyboard goes past the contract
    await userEvent.click(first);
    await userEvent.keyboard('{ArrowDown}');
    await expect(last).toBeChecked();
    await userEvent.keyboard('{ArrowDown}');
    await expect(another).toBeChecked();
    await expect(page.getByRole('textbox', { name: /Refund address/ })).toBeVisible();
    await userEvent.click(last);
    await expect(page.queryByRole('textbox', { name: /Refund address/ })).toBeNull();
    await userEvent.click(page.getByRole('button', { name: 'Continue' }));
    await expect(await page.findByText('the address you named', {}, { timeout: 5000 })).toBeVisible();
  },
};

/**
 * TUWA attributes the address to an institution under a FinCEN special measure, and the merchant's own list holds it
 * too: the merchant confirms the refund to this address, or names another one.
 */
export const SpecialMeasure: Story = {
  args: { asks: 'specialMeasure', params: EVERYTHING, wallet: METAMASK_ON_BASE_SEPOLIA },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    const box = await page.findByRole('checkbox', { name: 'Refund to this address' }, { timeout: 5000 });
    await expect(page.getByRole('button', { name: 'Continue' })).toBeDisabled();
    await userEvent.click(box);
    await expect(page.getByRole('textbox', { name: /Refund address/ })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Continue' })).toBeEnabled();
  },
};

/** The address is on the merchant's own list of addresses they take no money from: the same two answers. */
export const OwnList: Story = { args: { asks: 'ownList', params: EVERYTHING, wallet: METAMASK_ON_BASE_SEPOLIA } };

/** What goes where, from which wallet with its balance, and the network fee. */
export const Confirm: Story = { args: { params: EVERYTHING, wallet: METAMASK_ON_BASE_SEPOLIA } };

/** The wallet is on Ethereum: the window asks to switch it to Base Sepolia first, as the checkout does. */
export const WrongNetwork: Story = {
  args: { params: EVERYTHING, wallet: { ...METAMASK_ON_BASE_SEPOLIA, chainId: 1 } },
};

/** The wallet holds 5 USDC: nothing is asked of it, and the refund can be recorded after sending it another way. */
export const NotEnough: Story = {
  args: { params: EVERYTHING, wallet: METAMASK_ON_BASE_SEPOLIA, walletOptions: { balance: 5_000_000n } },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(await page.findByRole('button', { name: 'Send refund' }));
    await expect(await page.findByText(/Not enough USDC/)).toBeVisible();
  },
};

/** The merchant declines in the wallet: nothing was sent, the refund waits for its transaction. */
export const Declined: Story = {
  args: { params: EVERYTHING, wallet: METAMASK_ON_BASE_SEPOLIA, walletOptions: { decline: true } },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(await page.findByRole('button', { name: 'Send refund' }));
    await expect(await page.findByText(/You declined the request/, {}, { timeout: 5000 })).toBeVisible();
  },
};

/** The whole refund: the wallet sends it, Quasar follows it and issues the credit note. */
export const Refunded: Story = {
  args: { params: EVERYTHING, wallet: METAMASK_ON_BASE_SEPOLIA },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(await page.findByRole('button', { name: 'Send refund' }));
    await expect(await page.findByText('TEST-CN-2026-4', {}, { timeout: 8000 })).toBeVisible();
  },
};

/** The transaction failed on-chain: the window says so and offers the same refund again. */
export const FailedOnChain: Story = {
  args: { params: EVERYTHING, wallet: METAMASK_ON_BASE_SEPOLIA, outcome: 'failed' },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(await page.findByRole('button', { name: 'Send refund' }));
    await expect(await page.findByText('The refund failed', {}, { timeout: 8000 })).toBeVisible();
  },
};

/**
 * The wallet sent the refund but Quasar did not record it. The answer may only have got lost, so the window looks for the
 * transaction by itself for some seconds. Then it says so: the same transaction is handed over again, never sent twice.
 */
export const NotHandedOver: Story = {
  args: { params: EVERYTHING, wallet: METAMASK_ON_BASE_SEPOLIA, outcome: 'notTaken' },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(await page.findByRole('button', { name: 'Send refund' }));
    await expect(await page.findByText(HANDING_OVER, {}, { timeout: 5000 })).toBeVisible();
    await expect(page.queryByRole('button', { name: 'Send to Quasar again' })).toBeNull();
    await expect(await page.findByRole('button', { name: 'Send to Quasar again' }, { timeout: 8000 })).toBeVisible();
    await expect(page.queryByText(HANDING_OVER)).toBeNull();
  },
};

/** Quasar recorded the transaction and only its answer got lost: the window finds that out and goes on, with no press. */
export const AnswerLost: Story = {
  args: { params: EVERYTHING, wallet: METAMASK_ON_BASE_SEPOLIA, outcome: 'answerLost' },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(await page.findByRole('button', { name: 'Send refund' }));
    await expect(await page.findByText(HANDING_OVER, {}, { timeout: 5000 })).toBeVisible();
    await expect(await page.findByText('TEST-CN-2026-4', {}, { timeout: 8000 })).toBeVisible();
  },
};

/**
 * The refund was paid from elsewhere while the wallet had its request, and Quasar does not count this transfer for it: the
 * money left all the same, so the window keeps the hash and offers to send no other.
 */
export const NotCounted: Story = {
  args: { params: EVERYTHING, wallet: METAMASK_ON_BASE_SEPOLIA, outcome: 'notCounted' },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(await page.findByRole('button', { name: 'Send refund' }));
    await expect(await page.findByText(/did not count it for this refund/, {}, { timeout: 5000 })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Refund sent' })).toBeVisible();
    await expect(page.queryByRole('button', { name: 'Send refund' })).toBeNull();
  },
};

/**
 * A tab that was closed had asked its wallet for this refund, and the merchant may have confirmed it since: the first press
 * sends them to look into the wallet, and the next one sends the refund.
 */
export const AskedBefore: Story = {
  args: { params: EVERYTHING, wallet: METAMASK_ON_BASE_SEPOLIA, asked: true },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(await page.findByRole('button', { name: 'Send refund' }));
    await expect(await page.findByRole('heading', { name: 'Check your wallet first' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Record refund' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Send refund' })).toBeEnabled();
  },
};

/**
 * The merchant looked and sent the refund, while the request of the closed tab may stand in the wallet still: confirmed there
 * too, it would pay the buyer a second time, so the window says to refuse it until it is closed.
 */
export const OtherRequestOpen: Story = {
  args: { params: EVERYTHING, wallet: METAMASK_ON_BASE_SEPOLIA, asked: true },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(await page.findByRole('button', { name: 'Send refund' }));
    await page.findByRole('heading', { name: 'Check your wallet first' });
    await userEvent.click(page.getByRole('button', { name: 'Send refund' }));
    await expect(await page.findByText('TEST-CN-2026-4', {}, { timeout: 8000 })).toBeVisible();
    await expect(page.getByText(/^Another request to send a refund for this invoice may still be open/)).toBeVisible();
  },
};

/**
 * The wallet of the closed tab did send the refund, and Quasar found the transfer on the network: the button records it with
 * one press, and the refund is not sent again.
 */
export const FoundOnNetwork: Story = {
  args: { params: EVERYTHING, wallet: METAMASK_ON_BASE_SEPOLIA, found: true },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(await page.findByRole('button', { name: 'Send refund' }));
    await expect(await page.findByRole('heading', { name: 'A transfer was found on the network' })).toBeVisible();
    const [main, quiet] = page.getAllByRole('button', { name: /^(Record|Send) refund$/ });
    await expect(main).toHaveAccessibleName('Record refund');
    await expect(main).toBeEnabled();
    await expect(quiet).toBeDisabled();
    await userEvent.click(main);
    await expect(await page.findByText('TEST-CN-2026-4', {}, { timeout: 8000 })).toBeVisible();
    await expect(page.queryByText(/^Another request to send a refund/)).toBeNull();
  },
};

/** The transfer was another payment: once the merchant says so, the refund is sent from their wallet. */
export const FoundAnotherPayment: Story = {
  args: { params: EVERYTHING, wallet: METAMASK_ON_BASE_SEPOLIA, found: true },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(await page.findByRole('button', { name: 'Send refund' }));
    await page.findByRole('heading', { name: 'A transfer was found on the network' });
    await userEvent.click(page.getByRole('checkbox', { name: /^I checked: this transfer is another payment/ }));
    const send = page.getByRole('button', { name: 'Send refund' });
    await expect(send).toBeEnabled();
    await userEvent.click(send);
    await expect(await page.findByText('TEST-CN-2026-4', {}, { timeout: 8000 })).toBeVisible();
  },
};

/** Quasar does not know the payer's wallet: the refund can only be recorded after sending it another way. */
export const NoPayer: Story = { args: { params: EVERYTHING, payer: false } };

/** A payment on Solana devnet, sent back from Phantom. */
export const Solana: Story = {
  args: {
    chain: 'solana',
    params: EVERYTHING,
    wallet: {
      address: '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM',
      chainId: 'devnet',
      connectorType: 'solana:phantom',
    },
  },
};

/**
 * The app's connection: the refund sends from the wallet of the app's Satellite store (here the simulated wallet), and
 * "Change wallet" opens the app's Nova Connect.
 */
export const AppConnection: Story = {
  name: "App's connection",
  args: { connection: 'app', params: EVERYTHING, wallet: METAMASK_ON_BASE_SEPOLIA },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    await expect(await page.findByTestId('payments-connection')).toHaveTextContent(/^app$/);
    await expect(await page.findByRole('button', { name: 'Send refund' })).toBeVisible();
  },
};

/**
 * Nova's own connection: an app without a Satellite store (an admin page, say) gives `ownConnection`, and "Connect
 * wallet" opens Nova's own Nova Connect modal on the wallets of the payment's network.
 */
export const OwnConnection: Story = {
  name: "Nova's own connection",
  args: { connection: 'own', params: EVERYTHING },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    await expect(await page.findByTestId('payments-connection')).toHaveTextContent(/^own$/);
    await userEvent.click(await page.findByRole('button', { name: 'Connect wallet' }, { timeout: 5000 }));
    await expect(await page.findByRole('dialog', { name: /Connect Wallet/i })).toBeVisible();
  },
};

/** In Ukrainian. */
export const Ukrainian: Story = { args: { locale: 'uk', params: EVERYTHING, wallet: METAMASK_ON_BASE_SEPOLIA } };
