/** @file An invoice's own address for tests: Quasar's frozen vector, and a record its payout wallet signed. */

import type { CheckoutInvoiceAddress } from '@tuwaio/quasar-sdk/checkout';

/** The payout wallet of the record: the account of the private key `0x1111…11`. */
export const PAYOUT_WALLET = '0x19E7E376E7C213B7E7e7e46cc70A5dD086DAff2A';

/** The address Quasar derives for index 0 from the meta-address of {@link OWN_ADDRESS}. */
export const OWN = '0x91e3d440bAD234d893C7eBbB7f0cd8DEE584E1Ae';

/** The invoice's address as a quote carries it, its record signed by {@link PAYOUT_WALLET} with `signMessage` of viem. */
export const OWN_ADDRESS: CheckoutInvoiceAddress = {
  record: {
    version: 2,
    type: 'meta-address',
    app: 'app_7Kq2',
    chains: ['eip155:8453'],
    address: PAYOUT_WALLET,
    metaAddress:
      'st:eth:0x03730b233d71c2cacf3eafde565dcc253ecd7c9f8f0eb71b1537eba38b740f81bd039add8463fd9ad9411f6ff0457f599adb680dc701f6dd69a99e81d122457ddec9',
    keyDomain: 'dashboard.example.com',
    keyAppId: 'app_7Kq2',
    issuedAt: '2026-11-15T12:00:00.000Z',
  },
  signature:
    '0xc02a72ce14982531b760d9c8ed762329955d5de35c4806e0b3a1dc107184ed4a7cbaddc91cbd53efee20d4a137827ceb9c9e0b727fb59d84deb6fd8c79d0b6531c',
  index: '0',
  ephemeralPrivateKey: '0xda798b43f121542887649d6397efa7663f2f6c124efd4684d799773ae1c5e928',
};
