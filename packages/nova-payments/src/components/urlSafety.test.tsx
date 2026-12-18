import { afterEach, describe, expect, it, vi } from 'vitest';

import { defaultLabels } from '../i18n/en';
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

const { render, unmount } = await import('../testing/hookHarness');
const fixture = await import('../testing/checkoutFixture');
const { MerchantBadge, SellerDetailsContent } = await import('./CheckoutSummary');
const { ContactLink } = await import('./OutcomeScreen');
const { MethodScreen } = await import('./MethodScreen');

const hrefsOf = (tree: unknown): string[] =>
  fixture.elements(tree as never).flatMap((element) => {
    if (element.type === 'a' && typeof element.props.href === 'string') return [element.props.href];
    if (typeof element.type === 'function' && element.type.name === 'AgreeLine') {
      return hrefsOf((element.type as (props: unknown) => unknown)(element.props));
    }
    return [];
  });

afterEach(() => unmount());

describe('client-side URL scheme filtering on checkout screens', () => {
  it('omits unsafe website and policy links in MerchantBadge, SellerDetailsContent, ContactLink, and MethodScreen', () => {
    const checkout = {
      ...fixture.checkout,
      merchant: {
        ...fixture.checkout.merchant,
        supportEmail: null,
        seller: null,
        website: 'javascript:alert(1)',
        links: {
          terms: 'javascript:alert(2)',
          refundPolicy: 'data:text/html,<script>',
          privacy: '//evil.example/privacy',
        },
      },
    } as typeof fixture.checkout;
    ctx = fixture.checkoutContextValue({}, { checkout });

    expect(hrefsOf(render(MerchantBadge, {}))).toEqual([]);
    expect(render(SellerDetailsContent, { checkout, labels: defaultLabels })).toBeNull();
    expect(render(ContactLink, {})).toBeNull();
    expect(hrefsOf(render(MethodScreen, {}))).toEqual([]);
  });

  it('keeps valid https links while dropping only unsafe sibling links', () => {
    const checkout = {
      ...fixture.checkout,
      merchant: {
        ...fixture.checkout.merchant,
        supportEmail: null,
        website: 'https://acme.example',
        links: {
          terms: 'https://acme.example/terms',
          refundPolicy: 'vbscript:msgbox(1)',
          privacy: 'http://acme.example/privacy',
        },
      },
    } as typeof fixture.checkout;
    ctx = fixture.checkoutContextValue({}, { checkout });

    expect(hrefsOf(render(MerchantBadge, {}))).toEqual(['https://acme.example']);
    expect(hrefsOf(render(SellerDetailsContent, { checkout, labels: defaultLabels }))).toEqual([
      'https://acme.example/terms',
      'http://acme.example/privacy',
    ]);
    expect(hrefsOf(render(ContactLink, {}))).toEqual(['https://acme.example']);
    expect(hrefsOf(render(MethodScreen, {}))).toEqual(['https://acme.example/terms']);
  });
});
