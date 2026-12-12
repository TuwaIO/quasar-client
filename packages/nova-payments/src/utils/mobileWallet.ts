/**
 * @file SSR-safe detection of mobile browsers lacking an injected wallet provider, with no browser storage and no
 * external requests.
 */

import { formatConnectorName, OrbitAdapter } from '@tuwaio/orbit-core';

import type { PaymentFamily } from './methods';

/** Minimal browser navigator snapshot for {@link isMobileBrowser}. */
export interface MobileBrowserEnv {
  /** `navigator.userAgent`, when available. */
  userAgent?: string;
  /** `navigator.userAgentData?.mobile`, when available. */
  mobile?: boolean;
  /** `navigator.maxTouchPoints`, when available. */
  maxTouchPoints?: number;
}

const MOBILE_UA = /Android|iPhone|iPad|iPod|IEMobile|Mobile|Opera Mini/i;

/**
 * Whether the checkout is running in a mobile browser. Returns `false` on the server (no `navigator`), reads nothing
 * from storage, and makes no network requests.
 *
 * @param env - Optional environment override for tests.
 * @returns `true` on phones and tablets.
 * @internal
 */
export function isMobileBrowser(env?: MobileBrowserEnv): boolean {
  const source: MobileBrowserEnv =
    env ??
    (typeof navigator === 'undefined'
      ? {}
      : {
          userAgent: navigator.userAgent,
          mobile: (navigator as Navigator & { userAgentData?: { mobile?: boolean } }).userAgentData?.mobile,
          maxTouchPoints: navigator.maxTouchPoints,
        });
  if (source.mobile === true) return true;
  const ua = source.userAgent;
  if (!ua) return false;
  if (MOBILE_UA.test(ua)) return true;
  // iPadOS reports a Macintosh user agent while advertising multi-touch input
  return /Macintosh/i.test(ua) && (source.maxTouchPoints ?? 0) > 1;
}

/**
 * Whether the current browser exposes an injected wallet provider for `family`. Returns `true` on the server (no
 * `window`) so SSR output never hides the wallet option.
 *
 * @param family - The chain family of the selected method.
 * @param win - Optional window global override for tests.
 * @returns Whether an injected wallet object is present for `family`.
 * @internal
 */
export function hasInjectedWallet(family: PaymentFamily | null, win?: Record<string, unknown>): boolean {
  if (!family) return true;
  const target =
    arguments.length >= 2
      ? win
      : typeof window === 'undefined'
        ? undefined
        : (window as unknown as Record<string, unknown>);
  if (!target) return true;
  if (family === 'eip155') {
    return Boolean(target.ethereum);
  }
  const phantom = target.phantom as Record<string, unknown> | undefined;
  return Boolean(target.solana || phantom?.solana || target.solflare || target.backpack);
}

/**
 * Whether the buyer is in a mobile browser with no connected wallet and no injected wallet provider for `family`.
 *
 * @param family - The chain family of the selected method.
 * @param connected - Whether a wallet is already connected.
 * @param env - Optional navigator override for tests.
 * @param win - Optional window override for tests.
 * @returns `true` when the wallet modal would have no injected wallet to connect on this phone.
 * @internal
 */
export function isMobileWithoutInjectedWallet(
  family: PaymentFamily | null,
  connected: boolean,
  env?: MobileBrowserEnv,
  win?: Record<string, unknown>,
): boolean {
  if (connected || !isMobileBrowser(env)) return false;
  return arguments.length >= 4 ? !hasInjectedWallet(family, win) : !hasInjectedWallet(family);
}

/**
 * Whether `connectors` (from `getConnectors()` of the Satellite store) lists at least one non-generic wallet connector
 * for `family` (for example an EIP-6963 wallet, Coinbase Smart Wallet, Safe, or a Wallet Standard Solana wallet),
 * excluding only the generic `'injected'` placeholder that stays empty when no browser provider is injected.
 *
 * @param family - The chain family of the selected method.
 * @param connectors - Connectors keyed by adapter (`evm`, `solana`), as returned by Satellite's `getConnectors()`.
 * @returns `true` when at least one non-generic connector is available for `family`.
 * @internal
 */
export function hasFamilyConnector(
  family: PaymentFamily | null,
  connectors: Partial<Record<string, unknown[]>> | undefined,
): boolean {
  if (!family || !connectors) return false;
  const key = family === 'solana' ? OrbitAdapter.SOLANA : OrbitAdapter.EVM;
  const list = connectors[key];
  if (!Array.isArray(list)) return false;
  return list.some((item) => {
    if (typeof item !== 'object' || item === null) return false;
    const record = item as { id?: unknown; name?: unknown };
    const name = typeof record.name === 'string' ? formatConnectorName(record.name) : '';
    const id = typeof record.id === 'string' ? record.id.trim().toLowerCase() : '';
    if (name === 'injected' || id === 'injected') return false;
    return Boolean(name || id);
  });
}
