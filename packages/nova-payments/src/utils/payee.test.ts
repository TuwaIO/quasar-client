import type { CheckoutInvoiceAddress, CheckoutQuote, PayoutRecord } from '@tuwaio/quasar-sdk/checkout';
import { describe, expect, it, vi } from 'vitest';

import type { PaymentsAdapter } from '../adapters/types';
import { OWN, OWN_ADDRESS, PAYOUT_WALLET } from '../testing/invoiceAddressFixture';
import {
  handOffPayUrl,
  payeeStatus,
  payeeVerified,
  payUrlOfInvoice,
  verifyInvoiceAddressWith,
  verifyPayeeWith,
} from './payee';

const quote = { methodId: 'usdc-base' } as unknown as CheckoutQuote;
const record = { app: 'app_7Kq2' } as unknown as PayoutRecord;

describe('payeeStatus', () => {
  it('is the check of this very quote, and checking until there is one', () => {
    expect(payeeStatus({ quote, payeeCheck: { quote, status: 'verified', signed: true } })).toEqual({
      status: 'verified',
    });
    expect(payeeStatus({ quote, payeeCheck: { quote, status: 'refused', reason: 'payee_unsigned' } })).toEqual({
      status: 'refused',
      reason: 'payee_unsigned',
    });
    expect(payeeStatus({ quote, payeeCheck: { quote, status: 'checking' } })).toEqual({ status: 'checking' });
    expect(payeeStatus({ quote, payeeCheck: null })).toEqual({ status: 'checking' });
    expect(payeeStatus({ quote })).toEqual({ status: 'checking' });
    // The verified check of an earlier quote says nothing of this one
    const earlier = { ...quote };
    expect(payeeStatus({ quote, payeeCheck: { quote: earlier, status: 'verified', signed: true } })).toEqual({
      status: 'checking',
    });
  });
});

describe('payeeVerified', () => {
  it('holds only for a verified check of this very quote', () => {
    expect(payeeVerified({ payeeCheck: { quote, status: 'verified', signed: false } }, quote)).toBe(true);
    expect(payeeVerified({ payeeCheck: { quote: { ...quote }, status: 'verified', signed: true } }, quote)).toBe(false);
    expect(payeeVerified({ payeeCheck: { quote, status: 'checking' } }, quote)).toBe(false);
    expect(payeeVerified({ payeeCheck: { quote, status: 'refused', reason: 'payee_mismatch' } }, quote)).toBe(false);
    expect(payeeVerified({}, quote)).toBe(false);
  });
});

describe('verifyPayeeWith', () => {
  const adapter = (family: 'eip155' | 'solana', verifyPayoutRecord?: PaymentsAdapter['verifyPayoutRecord']) =>
    ({ family, verifyPayoutRecord }) as PaymentsAdapter;

  it("asks the adapter of the quote's chain family", async () => {
    const evm = vi.fn(async () => true);
    const solana = vi.fn(async () => false);
    const adapters = [adapter('eip155', evm), adapter('solana', solana)];
    await expect(verifyPayeeWith(adapters, { record, signature: '0x1', chainId: 'eip155:8453' })).resolves.toBe(true);
    expect(evm).toHaveBeenCalledWith({ record, signature: '0x1', chainId: 'eip155:8453' });
    await expect(
      verifyPayeeWith(adapters, { record, signature: 's', chainId: 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp' }),
    ).resolves.toBe(false);
    expect(solana).toHaveBeenCalledTimes(1);
  });

  it('cannot check a family with no adapter, or an adapter without the check', async () => {
    const params = { record, signature: 's', chainId: 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp' };
    await expect(verifyPayeeWith(undefined, params)).resolves.toBeNull();
    await expect(
      verifyPayeeWith(
        [
          adapter(
            'eip155',
            vi.fn(async () => true),
          ),
        ],
        params,
      ),
    ).resolves.toBeNull();
    await expect(verifyPayeeWith([adapter('solana')], params)).resolves.toBeNull();
  });
});

// The phone's checkout must refuse the same addresses as this one: a hand-off link without pins would drop them
// The code for a phone and "Copy link" led from the new invoice back to the corrected one
describe('payUrlOfInvoice', () => {
  it('is the link of the page while the page shows its own invoice', () => {
    const link = 'https://pay.example/pay/tok?from=mail#payout=0x1';
    expect(payUrlOfInvoice(link, 'tok', 'tok')).toBe(link);
    // Whatever it looks like: a page of the merchant that knows its order
    expect(payUrlOfInvoice('https://shop.example/orders/7', 'tok', 'tok')).toBe('https://shop.example/orders/7');
    expect(payUrlOfInvoice(null, 'tok', 'tok')).toBeNull();
    expect(payUrlOfInvoice(undefined, 'tok', 'next')).toBeUndefined();
  });

  it('is the same page with the token of the invoice opened in its place', () => {
    expect(payUrlOfInvoice('https://pay.example/pay/tok', 'tok', 'next')).toBe('https://pay.example/pay/next');
    expect(payUrlOfInvoice('https://tok.example/tok/pay/tok/?from=tok#payout=0x1', 'tok', 'next')).toBe(
      'https://tok.example/tok/pay/next/?from=tok#payout=0x1',
    );
    // Whatever a token may hold, it stays one part of the path
    expect(payUrlOfInvoice('https://pay.example/pay/a%2Fb', 'a/b', 'c/d')).toBe('https://pay.example/pay/c%2Fd');
  });

  it('is none when the link does not name the invoice: it would open the corrected one', () => {
    expect(payUrlOfInvoice('https://shop.example/orders/7', 'tok', 'next')).toBeNull();
    expect(payUrlOfInvoice('not a link', 'tok', 'next')).toBeNull();
  });
});

describe('handOffPayUrl', () => {
  const EVM = '0x52908400098527886E0F7030069857D2E4169EE7';
  const PAY_URL = 'https://pay.example/pay/tok';

  it('adds the pinned payout addresses to a link that has none', () => {
    expect(handOffPayUrl(PAY_URL, [EVM])).toBe(`${PAY_URL}#payout=${EVM}`);
  });

  it('replaces any existing payout pins with the checkout pins and preserves other fragment params', () => {
    const other = '0x0000000000000000000000000000000000000001';
    expect(handOffPayUrl(`${PAY_URL}#payout=${other}`, [EVM])).toBe(`${PAY_URL}#payout=${EVM}`);
    expect(handOffPayUrl(`${PAY_URL}#payout=${other}&lang=uk&payout=${EVM}`, [EVM])).toBe(
      `${PAY_URL}#lang=uk&payout=${EVM}`,
    );
  });

  it('keeps a checkout without pins and a missing link as they are', () => {
    expect(handOffPayUrl(PAY_URL, undefined)).toBe(PAY_URL);
    expect(handOffPayUrl(PAY_URL, [])).toBe(PAY_URL);
    expect(handOffPayUrl(null, [EVM])).toBeNull();
    expect(handOffPayUrl(undefined, [EVM])).toBeUndefined();
  });

  it('rejects non-http(s) payUrl values to prevent direct payment URI or script smuggling', () => {
    for (const unsafe of [
      `ethereum:${EVM}@8453?value=1000000`,
      'solana:9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM?amount=1',
      'javascript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      '//evil.example/pay/tok',
      '/pay/tok',
      `https://pay.example/pay/\ntok`,
    ]) {
      expect(handOffPayUrl(unsafe, [EVM])).toBeNull();
      expect(handOffPayUrl(unsafe, undefined)).toBeNull();
    }
  });
});

describe('verifyInvoiceAddressWith', () => {
  const BASE = 'eip155:8453';

  it('asks the EVM adapter that checks the address', async () => {
    const verifyInvoiceAddress = vi.fn(async () => true);
    const adapters = [{ family: 'eip155', verifyInvoiceAddress } as unknown as PaymentsAdapter];
    const params = { invoiceAddress: OWN_ADDRESS, address: '0x1', chainId: BASE };
    await expect(verifyInvoiceAddressWith(adapters, params)).resolves.toBe(true);
    expect(verifyInvoiceAddress).toHaveBeenCalledWith(params);
  });

  // A page that shows QR codes only gives no adapters, one that pays on Solana gives no EVM one, and an adapter of the
  // app's own may not know such addresses. All of them refused every price of an invoice with an address of its own, the
  // very one that is paid by a QR code
  it.each([
    ['no adapters', undefined],
    ['an empty list of them', []],
    ["Solana's only", [{ family: 'solana' }]],
    ['an EVM one that does not check it', [{ family: 'eip155' }]],
  ])('checks the address in the page itself with %s', async (_, given) => {
    const adapters = given as unknown as PaymentsAdapter[] | undefined;
    const holds = (invoiceAddress: CheckoutInvoiceAddress, address: string) =>
      verifyInvoiceAddressWith(adapters, { invoiceAddress, address, chainId: BASE });
    await expect(holds(OWN_ADDRESS, OWN)).resolves.toBe(true);
    await expect(holds(OWN_ADDRESS, OWN.toLowerCase())).resolves.toBe(true);
    await expect(holds(OWN_ADDRESS, PAYOUT_WALLET)).resolves.toBe(false);
    const record = { ...OWN_ADDRESS.record, address: '0x52908400098527886E0F7030069857D2E4169EE7' };
    await expect(holds({ ...OWN_ADDRESS, record }, OWN)).resolves.toBe(false);
  });

  it('answers null for a network of another family', async () => {
    const params = { invoiceAddress: OWN_ADDRESS, address: OWN, chainId: 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp' };
    await expect(verifyInvoiceAddressWith(undefined, params)).resolves.toBeNull();
  });
});
