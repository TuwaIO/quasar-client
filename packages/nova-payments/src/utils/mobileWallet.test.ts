import { describe, expect, it } from 'vitest';

import { hasFamilyConnector, hasInjectedWallet, isMobileBrowser, isMobileWithoutInjectedWallet } from './mobileWallet';

describe('mobile browser and injected wallet detection', () => {
  it('detects mobile browsers safely across iOS, Android, iPadOS, desktop and SSR', () => {
    expect(isMobileBrowser({ userAgent: undefined })).toBe(false);
    expect(
      isMobileBrowser({
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/125.0.0.0 Safari/537.36',
        maxTouchPoints: 0,
      }),
    ).toBe(false);
    expect(
      isMobileBrowser({
        userAgent:
          'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 CriOS/130.0 Mobile/15E148',
      }),
    ).toBe(true);
    expect(
      isMobileBrowser({
        userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/130.0.0.0 Mobile Safari/537.36',
      }),
    ).toBe(true);
    expect(
      isMobileBrowser({
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15',
        maxTouchPoints: 5,
      }),
    ).toBe(true);
    expect(isMobileBrowser({ userAgent: 'CustomAgent', mobile: true })).toBe(true);
  });

  it('checks injected wallet globals by chain family with SSR-safe default', () => {
    expect(hasInjectedWallet('eip155', undefined)).toBe(true);
    expect(hasInjectedWallet('eip155', {})).toBe(false);
    expect(hasInjectedWallet('eip155', { ethereum: {} })).toBe(true);
    expect(hasInjectedWallet('solana', {})).toBe(false);
    expect(hasInjectedWallet('solana', { solana: {} })).toBe(true);
    expect(hasInjectedWallet('solana', { phantom: { solana: {} } })).toBe(true);
    expect(hasInjectedWallet('solana', { solflare: {} })).toBe(true);
  });

  it('reports mobile without injected wallet only when on mobile, disconnected, and lacking an injected provider', () => {
    const mobile = { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile/15E148' };
    const desktop = {
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/130.0.0.0',
      maxTouchPoints: 0,
    };

    expect(isMobileWithoutInjectedWallet('eip155', false, mobile, {})).toBe(true);
    expect(isMobileWithoutInjectedWallet('eip155', true, mobile, {})).toBe(false);
    expect(isMobileWithoutInjectedWallet('eip155', false, mobile, { ethereum: {} })).toBe(false);
    expect(isMobileWithoutInjectedWallet('eip155', false, desktop, {})).toBe(false);
  });

  it('recognizes non-generic Satellite connectors per chain family while ignoring the generic injected placeholder', () => {
    expect(hasFamilyConnector('eip155', undefined)).toBe(false);
    expect(hasFamilyConnector('eip155', { evm: [] })).toBe(false);
    expect(hasFamilyConnector('eip155', { evm: [{ id: 'injected', name: 'Injected' }] })).toBe(false);
    expect(hasFamilyConnector('eip155', { evm: [{ id: 'io.metamask', name: 'MetaMask' }] })).toBe(true);
    expect(hasFamilyConnector('eip155', { evm: [{ id: 'coinbaseWalletSDK', name: 'Coinbase Wallet' }] })).toBe(true);
    expect(hasFamilyConnector('eip155', { evm: [{ id: 'safe', name: 'Safe' }] })).toBe(true);
    expect(hasFamilyConnector('solana', { evm: [{ id: 'safe', name: 'Safe' }], solana: [] })).toBe(false);
    expect(hasFamilyConnector('solana', { solana: [{ name: 'Phantom' }] })).toBe(true);
  });
});
