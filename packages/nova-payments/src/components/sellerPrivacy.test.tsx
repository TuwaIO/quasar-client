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

const { render, unmount } = await import('../testing/hookHarness');
const fixture = await import('../testing/checkoutFixture');
const { CHECKOUT_LOCALES, defaultLabels, loadLabels } = await import('../i18n');
const { SellerPrivacy, SellerRole } = await import('./CheckoutSummary');
const { CheckoutFrame } = await import('./PaymentCheckout');

afterEach(() => unmount());

type Props = Record<string, unknown>;
const NOTICE = 'https://comet.example/privacy';

const show = (merchant: object = {}, values: object = {}, customization: object = {}) => {
  ctx = fixture.checkoutContextValue(customization as CheckoutContextValue['customization'], {
    checkout: {
      ...fixture.checkout,
      merchant: {
        ...fixture.checkout.merchant,
        name: 'Paper Comet',
        links: { terms: null, refundPolicy: null, privacy: NOTICE },
        ...merchant,
      },
    } as typeof fixture.checkout,
    ...values,
  });
};
const frame = () => render(CheckoutFrame, { className: undefined, withDetails: false, leave: null });
const linkOf = (node: unknown) =>
  fixture.elements(node).find((element) => element.type === 'a') as ReactElement<Props> | undefined;
/** The part of the frame that holds who sells: the line stands in it, right under that sentence. */
const footOf = (tree: unknown) =>
  fixture
    .elements(tree)
    .filter((element) => fixture.ofType(element.props.children, SellerRole).length > 0)
    .at(-1)!;
/** Whether a part of the tree that holds the line is hidden on some width. */
const hiddenOnSomeWidth = (tree: unknown) =>
  fixture
    .elements(tree)
    .some(
      (element) =>
        /(^|\s)novapay:(sm:|md:|lg:)?hidden(\s|$)/.test(String(element.props.className ?? '')) &&
        fixture.ofType(element.props.children, SellerPrivacy).length > 0,
    );

// The buyer reads how the seller uses their data before a wallet is connected or a detail typed
describe('how the seller uses the data of the buyer', () => {
  it.each(['loading', 'method', 'buyer', 'pay', 'paid', 'blocked'] as const)(
    'is under who sells on the step %s, on every width and without a click',
    (screen) => {
      for (const display of ['page', 'modal'] as const) {
        show({}, { display, screen });
        const tree = frame();
        const parts = fixture.elements(footOf(tree).props.children).map((element) => element.type);
        expect(parts).toEqual([SellerRole, SellerPrivacy]);
        expect(hiddenOnSomeWidth(tree)).toBe(false);
        unmount();
      }
    },
  );

  it('is a sentence with the link of the seller, which opens beside the payment', () => {
    show();
    const line = SellerPrivacy({});
    expect(fixture.text(line)).toBe('How Paper Comet uses your data: privacy notice');
    expect(linkOf(line)?.props).toMatchObject({ href: NOTICE, target: '_blank', rel: 'noopener noreferrer' });
    expect(fixture.text(linkOf(line))).toBe('privacy notice');
  });

  it('names the seller as the invoice does', () => {
    show({ seller: { legalName: 'Paper Comet LLC' } });
    expect(fixture.text(SellerPrivacy({}))).toBe('How Paper Comet LLC uses your data: privacy notice');
  });

  // An invoice issued before its seller linked one, and a test invoice: no empty line under who sells
  it.each([null, '', 'javascript:alert(1)', 'comet.example/privacy'])('is not there without a link: %j', (privacy) => {
    show({ links: { terms: 'https://comet.example/terms', refundPolicy: null, privacy } });
    expect(SellerPrivacy({})).toBeNull();
  });

  it('stays where the page replaces the order panel, the header, the summary of a phone and the screens', () => {
    const Replaced = () => null;
    show(
      {},
      { display: 'modal' },
      { components: { Summary: Replaced, Header: Replaced, CompactSummary: Replaced, screens: { pay: Replaced } } },
    );
    const tree = frame();
    expect(fixture.ofType(tree, SellerPrivacy)).toHaveLength(1);
    expect(hiddenOnSomeWidth(tree)).toBe(false);
  });

  it('is no label: what the page does to the labels leaves it as it is', () => {
    show();
    ctx = {
      ...ctx,
      labels: {
        ...ctx.labels,
        summary: { ...ctx.labels.summary, privacy: 'Nothing to read here', sellerPrivacy: 'We keep nothing.' },
      } as typeof ctx.labels,
    };
    expect(fixture.text(SellerPrivacy({}))).toBe('How Paper Comet uses your data: privacy notice');
    expect(Object.keys(defaultLabels.summary)).not.toContain('sellerPrivacy');
  });

  it('speaks the language of the checkout, and English for a language the package does not have', async () => {
    const said = new Map<string, string>();
    for (const { code } of CHECKOUT_LOCALES) {
      show({}, { locale: code });
      const line = SellerPrivacy({});
      const text = fixture.text(line);
      expect(text, code).toContain('Paper Comet');
      expect(text, code).not.toMatch(/[{}]/);
      // The words of the link end the sentence, so nothing is left to read after it
      expect(text.endsWith(fixture.text(linkOf(line))), code).toBe(true);
      expect(linkOf(line)?.props.href, code).toBe(NOTICE);
      said.set(code, text);
      expect(Object.keys((await loadLabels(code)).summary), code).not.toContain('sellerPrivacy');
    }
    expect(new Set(said.values()).size).toBe(CHECKOUT_LOCALES.length);
    expect(said.get('de')).toBe('Wie Paper Comet Ihre Daten nutzt: Datenschutzhinweise');
    expect(said.get('zh-CN')).toBe('Paper Comet 如何使用您的数据：隐私声明');
    show({}, { locale: 'pt-BR' });
    expect(fixture.text(SellerPrivacy({}))).toBe('How Paper Comet uses your data: privacy notice');
  });
});
