import type { CheckoutError } from '@tuwaio/quasar-sdk/checkout';
import { describe, expect, it } from 'vitest';

import { defaultLabels } from '../i18n/en';
import { problemText } from './problemText';

const values = { wallet: 'MetaMask', network: 'Base', merchant: 'Cosmos' };

// The relay of a gasless payment asks the node before the wallet sends anything: while the node has paused new
// payments, the buyer hears that the page cannot start one now and whom to ask, not "something went wrong"
describe('problemText', () => {
  it('says the page cannot start a new payment while the node paused them', () => {
    const paused = { code: 'checkout_paused', message: 'raw', status: 503 } as CheckoutError;
    expect(problemText(defaultLabels, values, null, paused)).toBe(
      'This page cannot start a new payment right now. Try again later, or contact Cosmos.',
    );
  });
});
