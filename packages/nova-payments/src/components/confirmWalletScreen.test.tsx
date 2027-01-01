import type { CheckoutView } from '@tuwaio/quasar-sdk/checkout';
import type { ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { PayerProofFlow } from '../hooks/usePayerProof';
import type { CheckoutLocale, NovaPaymentsLabels } from '../i18n';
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
let flow: PayerProofFlow;
vi.mock('../hooks/usePayerProof', () => ({ usePayerProof: () => flow }));

const { render, unmount } = await import('../testing/hookHarness');
const fixture = await import('../testing/checkoutFixture');
const { CHECKOUT_LOCALES, defaultLabels, formatLabel, loadLabels } = await import('../i18n');
const { PrimaryButton, ScreenContent, SecondaryButton, ScreenError } = await import('./ScreenParts');
const { WalletPrompt } = await import('./WalletPrompt');
const { ConfirmWalletScreen } = await import('./ConfirmWalletScreen');

type Props = Record<string, unknown>;
const BASE = 'eip155:8453';
const PAYER = '0x1111111111111111111111111111111111111111';

/** The text of the rendered tree. */
const textOf = (node: unknown): string =>
  fixture
    .elements(node)
    .flatMap((element) => [element.props.children].flat())
    .filter((child): child is string => typeof child === 'string')
    .join(' ');

/** The step for MetaMask on Base, USDC on Base chosen, the wallet asked to confirm the invoice. */
function step(
  options: {
    flow?: Partial<PayerProofFlow>;
    payerProof?: string;
    phase?: string;
    error?: { code: string; message: string; reason?: string } | null;
    connectorType?: string;
    walletId?: string;
    walletChainId?: string;
    confirmedWallets?: string[];
    storePayer?: string;
    labels?: NovaPaymentsLabels;
    locale?: CheckoutLocale;
  } = {},
) {
  flow = {
    step: 'idle',
    problem: null,
    request: null,
    confirm: vi.fn(async () => true),
    dismiss: vi.fn(),
    ...options.flow,
  };
  const checkout = {
    ...fixture.checkout,
    invoice: { ...fixture.checkout.invoice, number: 'INV-1', totalMinor: '8954', currency: 'USD' },
  } as CheckoutView;
  ctx = fixture.checkoutContextValue(
    {},
    {
      checkout,
      screen: 'confirmWallet',
      now: Date.now(),
      state: {
        phase: options.phase ?? 'selectMethod',
        checkout,
        methodId: 'usdc-base',
        payer: options.storePayer ?? `${BASE}:${PAYER}`,
        payerProof: options.payerProof ?? 'required',
        confirmedWallets: options.confirmedWallets ?? [],
        quote: null,
        error: options.error ?? null,
      } as never,
      wallet: {
        family: 'eip155',
        address: PAYER,
        chainId: options.walletChainId ?? BASE,
        name:
          options.walletId === 'phantom'
            ? 'Phantom'
            : options.connectorType === 'evm:coinbase'
              ? 'Coinbase Wallet'
              : 'MetaMask',
        walletId: options.walletId ?? 'metamask',
        connectorType: options.connectorType ?? 'evm:metamask',
      } as never,
      setConfirmWallet: vi.fn(),
      ...(options.labels && { labels: options.labels, locale: options.locale }),
    },
  );
  const tree = render(ConfirmWalletScreen, {});
  const button = fixture.ofType(tree, PrimaryButton)[0] as ReactElement<Props>;
  return { tree, button, text: textOf(tree) };
}

afterEach(() => unmount());

/**
 * The line under the wallet on another network, in each language: it moves to the network of the payment before it
 * signs, and some wallets ask the buyer first.
 */
const MOVES_BEFORE_SIGNING: Record<CheckoutLocale, string> = {
  en: 'Your wallet is on {current}: it moves to {network} before signing, and some wallets ask first.',
  uk: 'Ваш гаманець у мережі {current}: перед підписом він перемкнеться на {network}, і деякі гаманці спершу питають дозволу.',
  'zh-CN': '您的钱包当前在 {current}：签名前会切换到 {network}，部分钱包会先请您同意。',
  es: 'Tu billetera está en {current}: pasará a {network} antes de firmar, y algunas billeteras piden permiso primero.',
  it: 'Il tuo wallet è su {current}: passerà a {network} prima di firmare, e alcuni wallet chiedono prima il consenso.',
  de: 'Ihr Wallet ist auf {current}: Vor dem Signieren wechselt es zu {network}, und manche Wallets fragen zuerst um Erlaubnis.',
};

// A free signature before an EVM payment the buyer's wallet sends, right after the wallet and the
// method, before the price; one per invoice and wallet
describe('the step that confirms the paying wallet', () => {
  // Phantom answers a switch to a network turned off in its Active networks and stays where it was: only the buyer can
  // turn the network on
  it('tells a buyer of Phantom where to turn the network on, under a switch the wallet did not make', () => {
    const values = { wallet: 'Phantom', network: 'Base', merchant: 'Cosmos' };
    const hint = defaultLabels.pay.evmHintPhantom;
    expect(hint).toContain('Wallet Settings › Active Networks');
    const errors = (tree: unknown) =>
      fixture.ofType(tree, ScreenError).map((element) => {
        const props = (element as ReactElement<Props>).props;
        return { text: props.children, hint: props.hint ?? null };
      });
    const { tree } = step({ walletId: 'phantom', walletChainId: 'eip155:1', flow: { problem: 'switchFailed' } });
    expect(errors(tree)).toEqual([{ text: formatLabel(defaultLabels.payerProof.wrongNetwork, values), hint }]);
    // Not under a switch the buyer declined, and not for another wallet: the refusal shows without it
    const declined = step({ walletId: 'phantom', walletChainId: 'eip155:1', flow: { problem: 'switchDeclined' } });
    expect(errors(declined.tree)).toEqual([{ text: expect.any(String), hint: null }]);
    const other = step({ walletChainId: 'eip155:1', flow: { problem: 'switchFailed' } });
    expect(errors(other.tree)).toEqual([{ text: expect.any(String), hint: null }]);
  });

  it('says what it is in one sentence, and what the wallet signs: invoice, seller, amount and wallet', () => {
    const { text, tree } = step();
    const content = fixture.ofType(tree, ScreenContent)[0] as ReactElement<Props>;
    expect(content.props.title).toBe('Confirm your wallet');
    expect(content.props.subtitle).toBe('Confirm this wallet: it is free and moves no money.');
    expect(text).toContain('INV-1');
    expect(text).toContain('Cosmos');
    expect(text).toContain('89.54 USD');
    expect(fixture.elements(tree).some((element) => element.props.hash === PAYER)).toBe(true);
  });

  it("opens the wallet's signature request from its main button, and goes back to the methods", () => {
    const { tree, button } = step();
    expect(fixture.text(button.props.children)).toBe('Confirm in MetaMask');
    (button.props.onClick as () => void)();
    expect(flow.confirm).toHaveBeenCalledWith({ quote: true });
    const back = fixture.ofType(tree, SecondaryButton)[0] as ReactElement<Props>;
    expect(back.props.children).toBe(defaultLabels.pay.back);
    (back.props.onClick as () => void)();
    expect(ctx.setConfirmWallet).toHaveBeenCalledWith(false);
  });

  it('shows the prompt of the wallet over the step while it signs, with the site and the invoice to check', () => {
    const { tree } = step({
      flow: {
        step: 'signing',
        request: { domain: 'shop.example' } as PayerProofFlow['request'],
      },
      payerProof: 'confirming',
    });
    const prompt = fixture.ofType(tree, WalletPrompt)[0] as ReactElement<Props>;
    expect(prompt.props.kind).toBe('proof');
    const details = prompt.props.details as { name: string; value: string }[];
    expect(details).toContainEqual({ name: defaultLabels.payerProof.site, value: 'shop.example' });
    expect(details).toContainEqual({ name: defaultLabels.payerProof.invoice, value: 'INV-1' });
    expect(prompt.props.text).toBe(
      'Sign the message that confirms this wallet pays invoice INV-1 of Cosmos. It is free and moves no money.',
    );
    // The step leaves the layout while the wallet asks: the window takes its place, never both on the screen
    const hidden = fixture.elements(tree).find((element) => element.props.inert === true) as ReactElement<{
      className: string;
    }>;
    expect(hidden.props.className).toContain('novapay:hidden');
    (prompt.props.onCancel as () => void)();
    expect(flow.dismiss).toHaveBeenCalled();
  });

  // The buyer signed with another wallet, and may not want to sign again
  it('opens clean: an error about something else stays out of it', () => {
    const { tree } = step({ error: { code: 'payment_mismatch', message: 'raw' } });
    expect(fixture.ofType(tree, ScreenError)).toEqual([]);
  });

  it('shows the failure of its own requests', () => {
    const { tree } = step({ error: { code: 'rate_limited', message: 'raw' } });
    expect(fixture.ofType(tree, ScreenError)[0].props.children).toBe(defaultLabels.method.rateLimited);
  });

  // The price is on its way: going back was undone a moment later by the pay step
  it('does not go back while the price is being locked', () => {
    const { tree } = step({ phase: 'quoting', payerProof: 'confirmed' });
    expect(fixture.ofType(tree, SecondaryButton)[0].props.disabled).toBe(true);
  });

  // The card of the wallet names the network it is on: the line that says it moves to the network of the payment
  // stands right under it. Below what the wallet signs, the buyer did not read it with the network
  it('says right under the wallet that it moves to the network of the payment before signing', () => {
    const { text } = step({ walletChainId: 'eip155:1' });
    const line = text.indexOf(
      'Your wallet is on Ethereum: it moves to Base before signing, and some wallets ask first.',
    );
    expect(line).toBeGreaterThan(text.indexOf('MetaMask'));
    expect(line).toBeLessThan(text.indexOf('What you sign'));
    // A wallet on the network of the payment moves nowhere
    expect(step().text).not.toContain('Your wallet is on');
  });

  it.each(CHECKOUT_LOCALES.map(({ code }) => code))(
    'says it in %s too, under the wallet and before what it signs',
    async (code) => {
      const labels = await loadLabels(code);
      expect(labels.payerProof.willSwitch).toBe(MOVES_BEFORE_SIGNING[code]);
      const { text } = step({ walletChainId: 'eip155:1', labels, locale: code });
      const line = text.indexOf(formatLabel(labels.payerProof.willSwitch, { current: 'Ethereum', network: 'Base' }));
      expect(line).toBeGreaterThan(text.indexOf('MetaMask'));
      expect(line).toBeLessThan(text.indexOf(labels.payerProof.summary));
    },
  );

  it('names a wallet that already confirmed the invoice, to switch to it', () => {
    const other = '0x2222222222222222222222222222222222222222';
    const { text } = step({ confirmedWallets: [`${BASE}:${PAYER}`, `${BASE}:${other}`] });
    expect(text).toContain('Already confirmed for this invoice: 0x2222…2222.');
  });

  it('names nothing when only this wallet is known, or none', () => {
    expect(step({ confirmedWallets: [`${BASE}:${PAYER}`] }).text).not.toContain('Already confirmed');
    expect(step().text).not.toContain('Already confirmed');
  });

  it('asks for the wallet connected, also when the store still holds another one', () => {
    const { button } = step({ storePayer: `${BASE}:0x2222222222222222222222222222222222222222` });
    (button.props.onClick as () => void)();
    expect(vi.mocked(ctx.store.getState().setPayer)).toHaveBeenCalledWith(`${BASE}:${PAYER}`);
    expect(flow.confirm).toHaveBeenCalledWith({ quote: true });
  });

  it('leaves no refusal behind when the buyer goes back', () => {
    const { tree } = step({ error: { code: 'payer_proof_declined', message: '' } });
    const back = fixture.ofType(tree, SecondaryButton)[0] as ReactElement<Props>;
    (back.props.onClick as () => void)();
    expect(ctx.setConfirmWallet).toHaveBeenCalledWith(false);
    expect(vi.mocked(ctx.store.getState().clearError)).toHaveBeenCalled();
  });

  it('asks for the passkey of a smart wallet', () => {
    const { text, tree } = step({ connectorType: 'evm:coinbase', flow: { step: 'signing' } });
    expect(text).toContain('Coinbase Wallet may ask for your passkey or fingerprint to sign.');
    const prompt = fixture.ofType(tree, WalletPrompt)[0] as ReactElement<Props>;
    expect(prompt.props.text).toMatch(/^Confirm with your passkey in Coinbase Wallet\./);
  });

  it('shows the network switch first when the wallet is on another network', () => {
    const { tree } = step({ flow: { step: 'switching' } });
    expect((fixture.ofType(tree, WalletPrompt)[0] as ReactElement<Props>).props.kind).toBe('switch');
  });

  it('stays on the step after a refusal, with the reason and the same button to try again', () => {
    const { tree, button } = step({
      flow: { problem: 'declined' },
      error: { code: 'payer_proof_declined', message: '' },
    });
    const errors = fixture.ofType(tree, ScreenError) as ReactElement<Props>[];
    expect(errors.map((error) => error.props.children)).toEqual([
      'You declined the signature in MetaMask. It is free and moves no money: sign it to pay from this wallet, or choose another wallet or method.',
    ]);
    expect(fixture.text(button.props.children)).toBe('Confirm in MetaMask');
    expect(button.props.busy).toBe(false);
  });

  it("explains Quasar's refusal of a signature", () => {
    const { tree } = step({ error: { code: 'payer_proof_unavailable', message: '', reason: 'rpc_failed' } });
    expect((fixture.ofType(tree, ScreenError)[0] as ReactElement<Props>).props.children).toBe(
      defaultLabels.payerProof.unavailable,
    );
  });

  it('keeps the button busy while the wallet signs and while the price is locked after it', () => {
    expect(step({ payerProof: 'confirming', flow: { step: 'signing' } }).button.props.busy).toBe(true);
    const quoting = step({ payerProof: 'confirmed', phase: 'quoting' });
    expect(quoting.button.props.busy).toBe(true);
    expect(quoting.button.props.children).toBe(defaultLabels.method.quoting);
  });

  it('lets the buyer confirm again once the wallet window is closed: signing again moves no money', () => {
    // The wallet never answered the first request; the store still waits for it
    const { button } = step({ payerProof: 'confirming' });
    expect(button.props.busy).toBe(false);
    expect(fixture.text(button.props.children)).toBe('Confirm in MetaMask');
    (button.props.onClick as () => void)();
    expect(flow.confirm).toHaveBeenCalledWith({ quote: true });
  });

  it('offers "Try again" in the wallet window, and says the wallet may call it a sign-in request', () => {
    const { tree } = step({
      flow: { step: 'signing', request: { domain: 'shop.example' } as PayerProofFlow['request'] },
      payerProof: 'confirming',
    });
    const prompt = fixture.ofType(tree, WalletPrompt)[0] as ReactElement<Props>;
    (prompt.props.onRetry as () => void)();
    expect(flow.confirm).toHaveBeenCalledWith({ quote: true });
    expect(prompt.props.hint).toBe('MetaMask may show it as a sign-in request for shop.example.');
  });

  it('says that a smart wallet confirms again on another network', () => {
    const { text } = step({ connectorType: 'evm:coinbase' });
    expect(text).toContain(defaultLabels.payerProof.noteSmart);
    expect(text).not.toContain(defaultLabels.payerProof.note);
  });

  it('explains a refusal on an underpaid invoice too, where a new wallet pays the rest', () => {
    const { tree } = step({ phase: 'underpaid', error: { code: 'payer_proof_invalid', message: '' } });
    expect((fixture.ofType(tree, ScreenError)[0] as ReactElement<Props>).props.children).toBe(
      defaultLabels.payerProof.invalid,
    );
  });
});
