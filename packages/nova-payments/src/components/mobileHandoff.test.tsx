import type { ReactElement } from 'react';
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

const mobileState = vi.hoisted(() => ({ mobile: false, injected: true }));
vi.mock('../utils/mobileWallet', () => ({
  isMobileBrowser: () => mobileState.mobile,
  isMobileWithoutInjectedWallet: (_family: unknown, connected: boolean) =>
    mobileState.mobile && !connected && !mobileState.injected,
}));

const { render, unmount } = await import('../testing/hookHarness');
const fixture = await import('../testing/checkoutFixture');
const { MethodScreen } = await import('./MethodScreen');
const { QrCode } = await import('./QrCode');
const { HandoffQr, QrScreen } = await import('./QrScreen');
const { CopyButton, FooterAction, PrimaryButton, ScreenContent } = await import('./ScreenParts');

type Props = Record<string, unknown>;
const PAY_URL = 'https://quasar.example/pay/tok_secret';

afterEach(() => {
  unmount();
  mobileState.mobile = false;
  mobileState.injected = true;
});

describe('mobile browser without an injected wallet', () => {
  it('shows copy-link wallet-browser guidance on mobile hand-off and hides the QR code behind a toggle', () => {
    mobileState.mobile = true;
    mobileState.injected = false;
    ctx = fixture.checkoutContextValue({}, { payWith: 'qr', payUrl: PAY_URL });

    const outer = render(QrScreen, {});
    expect(fixture.ofType(outer, HandoffQr)).toHaveLength(1);
    unmount();

    const tree = render(HandoffQr, { payUrl: PAY_URL });
    const content = fixture.ofType(tree, ScreenContent)[0] as ReactElement<Props>;
    expect(content.props.title).toBe(ctx.labels.qr.handoffMobileTitle);
    expect(content.props.subtitle).toBe(ctx.labels.qr.handoffMobileHint);
    expect(fixture.ofType(tree, QrCode)).toHaveLength(0);

    const copy = fixture.ofType(tree, CopyButton)[0] as ReactElement<Props>;
    expect(copy.props.text).toBe(PAY_URL);
    expect(copy.props.children).toBe(ctx.labels.qr.copyPaymentLink);

    // No vendor HTTPS universal-link redirectors and no raw ethereum: URI for payout-wallet EVM methods
    const text = fixture.text(tree);
    const links = fixture.elements(tree).filter((el) => el.type === 'a');
    expect(links).toHaveLength(0);
    expect(text).not.toMatch(/metamask\.app\.link|phantom\.app|link\.trustwallet\.com|go\.cb-w\.com|ethereum:/i);

    // Toggle reveals QR code for scanning from a second device
    const toggle = fixture.ofType(tree, FooterAction)[0] as ReactElement<Props>;
    expect(toggle.props.children).toBe(ctx.labels.qr.handoffShowQr);
    (toggle.props.onClick as () => void)();

    const opened = render(HandoffQr, { payUrl: PAY_URL });
    expect(fixture.ofType(opened, QrCode)).toHaveLength(1);
    expect((fixture.ofType(opened, FooterAction)[0] as ReactElement<Props>).props.children).toBe(
      ctx.labels.qr.handoffHideQr,
    );
  });

  it('keeps the desktop QR hand-off unchanged when not on a mobile browser', () => {
    mobileState.mobile = false;
    ctx = fixture.checkoutContextValue({}, { payWith: 'qr', payUrl: PAY_URL });
    const tree = render(HandoffQr, { payUrl: PAY_URL });
    const content = fixture.ofType(tree, ScreenContent)[0] as ReactElement<Props>;
    expect(content.props.title).toBe(ctx.labels.qr.handoffTitle);
    expect(content.props.subtitle).toBe(ctx.labels.qr.handoffHint);
    expect(fixture.ofType(tree, QrCode)).toHaveLength(1);
  });

  it('disables Continue when Wallet is selected on a mobile browser without an injected wallet, keeping the inline copy-link action and QR Continue working', async () => {
    mobileState.mobile = true;
    mobileState.injected = false;
    const base = fixture.method('usdc-base', 'USDC', 'eip155:8453', true);
    const checkout = {
      ...fixture.checkout,
      methods: [base],
      consent: { text: 'I agree', required: true },
    } as typeof fixture.checkout;
    const connectWallet = vi.fn(() => true);
    const setHandoff = vi.fn();
    ctx = fixture.checkoutContextValue(
      {},
      {
        checkout,
        payWith: 'wallet',
        payUrl: PAY_URL,
        wallet: null,
        connectWallet,
        setHandoff,
        state: { ...fixture.checkoutContextValue({}).state, checkout, methodId: base.id, consentGiven: true },
      },
    );

    const tree = render(MethodScreen, {});
    expect(fixture.text(tree)).toContain(ctx.labels.method.noBrowserWallet);
    const copy = fixture.ofType(tree, CopyButton)[0] as ReactElement<Props>;
    expect(copy.props.text).toBe(PAY_URL);
    expect(copy.props.children).toBe(ctx.labels.qr.copyPaymentLink);

    const button = fixture.ofType(tree, PrimaryButton)[0] as ReactElement<Props>;
    expect(button.props.disabled).toBe(true);
    await (button.props.onClick as () => Promise<void>)();
    expect(connectWallet).not.toHaveBeenCalled();
    expect(setHandoff).not.toHaveBeenCalled();
    unmount();

    // Switching to QR code keeps Continue enabled and opens the mobile hand-off screen
    ctx = fixture.checkoutContextValue(
      {},
      {
        checkout,
        payWith: 'qr',
        payUrl: PAY_URL,
        wallet: null,
        connectWallet,
        setHandoff,
        state: { ...fixture.checkoutContextValue({}).state, checkout, methodId: base.id, consentGiven: true },
      },
    );
    const qrTree = render(MethodScreen, {});
    const qrButton = fixture.ofType(qrTree, PrimaryButton)[0] as ReactElement<Props>;
    expect(qrButton.props.disabled).toBe(false);
    await (qrButton.props.onClick as () => Promise<void>)();
    expect(connectWallet).not.toHaveBeenCalled();
    expect(setHandoff).toHaveBeenCalledWith(true);
  });

  it('disables Continue and shows inline guidance when payUrl is absent on a mobile browser', async () => {
    mobileState.mobile = true;
    mobileState.injected = false;
    const base = fixture.method('usdc-base', 'USDC', 'eip155:8453', true);
    const checkout = { ...fixture.checkout, methods: [base] } as typeof fixture.checkout;
    const connectWallet = vi.fn(() => true);
    const setHandoff = vi.fn();
    ctx = fixture.checkoutContextValue(
      {},
      {
        checkout,
        payWith: 'wallet',
        payUrl: null,
        wallet: null,
        connectWallet,
        setHandoff,
        state: { ...fixture.checkoutContextValue({}).state, checkout, methodId: base.id },
      },
    );

    const tree = render(MethodScreen, {});
    expect(fixture.text(tree)).toContain(ctx.labels.method.noBrowserWalletNoLink);
    const button = fixture.ofType(tree, PrimaryButton)[0] as ReactElement<Props>;
    expect(button.props.disabled).toBe(true);
    await (button.props.onClick as () => Promise<void>)();
    expect(connectWallet).not.toHaveBeenCalled();
    expect(setHandoff).not.toHaveBeenCalled();
  });

  it('keeps the connect action on mobile when a non-injected connector or custom handler is available', async () => {
    mobileState.mobile = true;
    mobileState.injected = false;
    const base = fixture.method('usdc-base', 'USDC', 'eip155:8453', true);
    const checkout = { ...fixture.checkout, methods: [base] } as typeof fixture.checkout;
    const connectWallet = vi.fn(() => true);
    const setHandoff = vi.fn();
    ctx = fixture.checkoutContextValue(
      {},
      {
        checkout,
        payWith: 'wallet',
        payUrl: PAY_URL,
        wallet: null,
        connectWallet,
        setHandoff,
        hasWalletConnector: (family) => family === 'eip155',
        state: { ...fixture.checkoutContextValue({}).state, checkout, methodId: base.id },
      },
    );

    const tree = render(MethodScreen, {});
    expect(fixture.text(tree)).not.toContain(ctx.labels.method.noBrowserWallet);
    const button = fixture.ofType(tree, PrimaryButton)[0] as ReactElement<Props>;
    expect(button.props.disabled).toBe(false);
    await (button.props.onClick as () => Promise<void>)();
    expect(connectWallet).toHaveBeenCalledWith(base);
    expect(setHandoff).not.toHaveBeenCalled();
  });

  it('refuses to render a hand-off QR or copy link for non-http(s) payUrl values', () => {
    for (const unsafe of [
      'ethereum:0x0000000000000000000000000000000000000001@8453?value=1000000',
      'solana:9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM?amount=1',
      'javascript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
    ]) {
      ctx = fixture.checkoutContextValue({}, { payWith: 'qr', payUrl: unsafe });
      expect(render(QrScreen, {})).toBeNull();
      unmount();
      expect(render(HandoffQr, { payUrl: unsafe })).toBeNull();
      unmount();
    }
  });
});
