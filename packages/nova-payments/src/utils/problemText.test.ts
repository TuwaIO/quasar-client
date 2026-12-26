import type { CheckoutError } from '@tuwaio/quasar-sdk/checkout';
import { describe, expect, it } from 'vitest';

import { defaultLabels } from '../i18n/en';
import { methodErrorText } from './outcome';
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

// "Try again in a minute" sent the buyer to a button that is refused alike however often it is pressed: only the seller
// can change what the method lacks
describe('a method that is not offered', () => {
  const said = (code: string) => {
    const error = { code, message: 'raw' } as CheckoutError;
    return { onMethods: methodErrorText(error, defaultLabels), onPay: problemText(defaultLabels, values, null, error) };
  };

  it.each([
    'no_rpc',
    'price_no_rpc',
    'method_not_priced',
    'payee_unsigned',
    'method_not_found',
    'amount_out_of_range',
    'testnet_required',
    'mainnet_required',
    'mainnet_disabled_on_node',
    'rouble_asset',
    'token_retired',
  ])('sends the buyer to another one on %s, on the method step and on the pay step', (code) => {
    const text = 'This page cannot take this method. Choose another one.';
    expect(said(code)).toEqual({ onMethods: text, onPay: text });
  });

  it('asks for another try only where the price cannot be read for a moment', () => {
    const text = "The price of this method can't be read right now. Choose another method or try again in a minute.";
    expect(said('price_unavailable')).toEqual({ onMethods: text, onPay: text });
  });
});
