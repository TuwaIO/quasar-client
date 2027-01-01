import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('react', async () => ({
  ...(await vi.importActual<object>('react')),
  ...(await import('../testing/hookHarness')).hooks,
}));
vi.mock('../hooks/useNovaPayments', () => ({ useNovaPayments: () => ({ baseUrl: 'https://quasar.example' }) }));
const SEEN = 'the store was asked for';
const asked = vi.fn();
vi.mock('../hooks/useCheckoutStore', () => ({
  // What the checkout does with the store is not looked at here
  useCheckoutStore: ({ baseUrl }: { baseUrl?: string }) => {
    asked(baseUrl);
    throw new Error(SEEN);
  },
}));

const { render, unmount } = await import('../testing/hookHarness');
const { PaymentCheckout } = await import('./PaymentCheckout');

afterEach(() => unmount());

describe('the Quasar API a checkout calls', () => {
  // A variable of the environment that is set to nothing reads as an empty string: it took the place of the address the
  // provider had
  it.each([
    ['its own', 'https://own.example', 'https://own.example'],
    ['that of the provider without one', undefined, 'https://quasar.example'],
    ['that of the provider where its own is empty', '', 'https://quasar.example'],
  ])('is %s', (_, baseUrl, expected) => {
    expect(() => render(PaymentCheckout, { token: 'tok_1', baseUrl })).toThrow(SEEN);
    expect(asked).toHaveBeenLastCalledWith(expected);
  });
});
