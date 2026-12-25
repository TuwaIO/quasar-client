import type { ReactElement } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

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
const { BuyerScreen } = await import('./BuyerScreen');
const { ScreenBody } = await import('./PaymentCheckout');
const { loadLabels } = await import('../i18n');

type Labels = Awaited<ReturnType<typeof loadLabels>>;
const LANGUAGES = ['en', 'uk', 'zh-CN', 'es', 'de', 'it'];
const labelsOf = new Map<string, Labels>();
beforeAll(async () => {
  for (const locale of LANGUAGES) labelsOf.set(locale, await loadLabels(locale));
});
afterEach(() => unmount());

/** The checkout that did not open, for this reason, and what its button does. */
function notOpened(locale: string, code: string, status: number, load = vi.fn()) {
  const labels = labelsOf.get(locale)!;
  ctx = fixture.checkoutContextValue(
    {},
    {
      screen: 'error',
      locale,
      labels,
      store: { getState: () => ({ load }) } as never,
      state: { phase: 'error', checkout: null, error: { code, message: 'In English', status } } as never,
    },
  );
  const screen = render(ScreenBody, {}) as ReactElement<object>;
  return { labels, said: render(screen.type as (props: object) => unknown, screen.props) };
}

/** The buyer's details, refused for this reason. */
function refusedDetails(locale: string, code: string, status: number | undefined) {
  const labels = labelsOf.get(locale)!;
  const checkout = {
    ...fixture.checkout,
    buyer: { collect: 'full', buyer: null },
  } as unknown as typeof fixture.checkout;
  const state = { phase: 'buyer', checkout, error: { code, message: 'In English', status } } as never;
  ctx = fixture.checkoutContextValue({}, { locale, labels, checkout, state });
  return { labels, said: fixture.text(render(BuyerScreen as never, {} as never)) };
}

// Quasar counts the calls of a link and of a network: a minute later the page opens. It said that something went wrong
// and, at the details, that they should be checked, while the step of the price had the words
describe('a call that comes past the limit', () => {
  it.each(LANGUAGES)('says to wait a minute, on the page that did not open and at the details (%s)', (locale) => {
    const { labels, said } = notOpened(locale, 'rate_limited', 429);
    expect(fixture.text(said)).toContain(labels.method.rateLimited);
    expect(fixture.text(said)).not.toContain(labels.error.generic);

    const details = refusedDetails(locale, 'rate_limited', 429);
    expect(details.said).toContain(labels.method.rateLimited);
    expect(details.said).not.toContain(labels.buyer.refused);
  });

  it('speaks each language of the checkout', () => {
    for (const words of [
      (labels: Labels) => labels.method.rateLimited,
      (labels: Labels) => labels.pay.noAnswer,
      (labels: Labels) => labels.error.generic,
    ]) {
      expect(new Set([...labelsOf.values()].map(words)).size).toBe(LANGUAGES.length);
    }
  });

  it('opens again by its button', () => {
    const load = vi.fn();
    const { labels, said } = notOpened('en', 'rate_limited', 429, load);
    const button = fixture
      .elements(said)
      .find((element) => fixture.text(element) === labels.common.retry && 'onClick' in (element.props as object));
    (button!.props as { onClick: () => void }).onClick();
    expect(load).toHaveBeenCalledOnce();
  });

  it('leaves the other failures their words', () => {
    const generic = notOpened('en', 'request_failed', 404);
    expect(fixture.text(generic.said)).toContain(generic.labels.error.generic);
    const wrong = notOpened('en', 'checkout_not_found', 404);
    expect(fixture.text(wrong.said)).toContain(wrong.labels.error.notFound);
  });
});

// The buyer read that the details could not be saved and are to be checked, and typed them again, while the server was away
describe('details that were not saved', () => {
  it.each(LANGUAGES)('are to be checked only where Quasar refused them (%s)', (locale) => {
    const { labels, said } = refusedDetails(locale, 'invalid_request', 400);
    expect(said).toContain(labels.buyer.refused);
  });

  it.each([
    ['nobody answered', undefined],
    ['a proxy answered for Quasar', 502],
    ['a proxy had no routes yet', 404],
  ])('are not blamed where %s', (_, status) => {
    for (const locale of LANGUAGES) {
      const { labels, said } = refusedDetails(locale, 'request_failed', status);
      expect(said).toContain(labels.pay.noAnswer);
      expect(said).not.toContain(labels.buyer.refused);
    }
  });

  it.each([
    ['internal_error', 500],
    ['temporarily_unavailable', 503],
    ['origin_not_allowed', 403],
  ])('are not blamed where Quasar answers %s', (code, status) => {
    const { labels, said } = refusedDetails('en', code, status);
    expect(said).toContain(labels.error.generic);
    expect(said).not.toContain(labels.buyer.refused);
  });
});
