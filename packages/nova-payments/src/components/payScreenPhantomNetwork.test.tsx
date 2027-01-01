import { afterEach, describe, expect, it, vi } from 'vitest';

import type { PayerProofFlow } from '../hooks/usePayerProof';
import type { PaymentWalletErrorKind } from '../utils/walletErrors';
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
let problem: PaymentWalletErrorKind | null = null;
vi.mock('../hooks/usePayment', () => ({
  usePayment: () => ({ status: 'idle', problem, pay: vi.fn(), switchNetwork: vi.fn(), dismiss: vi.fn() }),
}));
// The app's Solana connection: no part of an EVM payment
vi.mock('../hooks/useSolanaClusterSync', () => ({ useSolanaClusterSync: () => undefined }));
let proofProblem: PayerProofFlow['problem'] = null;
vi.mock('../hooks/usePayerProof', () => ({
  usePayerProof: () => ({ step: 'idle', problem: proofProblem, request: null, confirm: vi.fn(), dismiss: vi.fn() }),
}));

const { render, unmount } = await import('../testing/hookHarness');
const fixture = await import('../testing/checkoutFixture');
const { defaultLabels, formatLabel } = await import('../i18n');
const { PayScreen } = await import('./PayScreen');
const { ScreenError } = await import('./ScreenParts');

const BASE = 'eip155:8453';
const ARBITRUM = 'eip155:42161';
const PAYER = '0x1111111111111111111111111111111111111111';
/** Where Phantom turns a network on, as the hint says it. */
const HINT = defaultLabels.pay.evmHintPhantom;

/** The refusals on the step: their words and the hint under them. */
const errorsOf = (tree: unknown) =>
  fixture.ofType(tree, ScreenError).map((element) => ({ text: element.props.children, hint: element.props.hint }));

/** The pay step of USDC on a network, the price locked for the connected wallet, which stayed on Ethereum. */
function evmPay(chainId: string, walletId: string, payerProof?: string) {
  const method = fixture.method('usdc', 'USDC', chainId);
  const checkout = { ...fixture.checkout, methods: [method] } as typeof fixture.checkout;
  const quote = {
    methodId: 'usdc',
    payer: `${chainId}:${PAYER}`,
    instructions: {
      family: 'eip155',
      chainId: Number(chainId.split(':')[1]),
      to: '0x2222222222222222222222222222222222222222',
      token: '0x3333333333333333333333333333333333333333',
      amount: '1000000',
      decimals: 6,
      symbol: 'USDC',
    },
    amountToSend: '1000000',
    cryptoAmountExpected: '1000000',
    amountDue: '1000000',
    decimals: 6,
    markupBps: 0,
    discountBps: 0,
    gasless: null,
    transferFee: null,
    expiresAt: new Date(Date.now() + 600_000).toISOString(),
  };
  ctx = fixture.checkoutContextValue(
    {},
    {
      checkout,
      screen: 'pay',
      now: Date.now(),
      state: {
        phase: 'awaitingPayment',
        checkout,
        methodId: 'usdc',
        quote,
        error: null,
        paymasterUrl: null,
        payerProof,
      } as never,
      wallet: {
        family: 'eip155',
        address: PAYER,
        chainId: 'eip155:1',
        name: walletId === 'phantom' ? 'Phantom' : 'MetaMask',
        walletId,
        connectorType: `evm:${walletId}`,
      } as never,
      adapterFor: () => ({ family: 'eip155', switchChain: vi.fn() }) as never,
    },
  );
  return errorsOf(render(PayScreen, {}));
}

afterEach(() => {
  unmount();
  problem = null;
  proofProblem = null;
});

// Phantom answers a switch to a network turned off in its Active networks and stays where it was: only the buyer can
// turn the network on
describe('the pay step of an EVM payment the wallet did not switch to', () => {
  const values = { wallet: 'Phantom', network: 'Base', merchant: fixture.checkout.merchant.name };

  it('tells a buyer of Phantom where to turn the network on, under the switch it did not make', () => {
    problem = 'switchFailed';
    expect(evmPay(BASE, 'phantom')).toEqual([
      { text: formatLabel(defaultLabels.pay.switchFailed, values), hint: HINT },
    ]);
  });

  it('tells it under the confirmation of the wallet on this step too', () => {
    proofProblem = 'switchFailed';
    expect(evmPay(BASE, 'phantom', 'required')).toEqual([
      { text: formatLabel(defaultLabels.payerProof.wrongNetwork, values), hint: HINT },
    ]);
  });

  it('says nothing more of a network Phantom lacks, of another wallet, or of a switch the buyer declined', () => {
    const hints = (errors: { hint: unknown }[]) => {
      // The refusal is there, without the hint
      expect(errors).not.toEqual([]);
      return errors.map((error) => error.hint ?? null);
    };
    problem = 'switchFailed';
    expect(hints(evmPay(ARBITRUM, 'phantom'))).toEqual([null]);
    unmount();
    expect(hints(evmPay(BASE, 'metamask'))).toEqual([null]);
    unmount();
    problem = 'declined';
    expect(hints(evmPay(BASE, 'phantom'))).toEqual([null]);
  });
});

describe('a refusal with what the buyer can do about it', () => {
  it('reads the hint with the refusal, on a line of its own inside the same alert', () => {
    const alert = ScreenError({ children: 'The wallet stayed on Ethereum.', hint: HINT });
    expect(alert.props.role).toBe('alert');
    expect(fixture.text(alert)).toBe(`The wallet stayed on Ethereum.${HINT}`);
    const line = fixture.elements(alert).find((element) => element.props.children === HINT);
    expect(line?.type).toBe('span');
    expect(String(line?.props.className)).toContain('novapay:block');
  });
});
