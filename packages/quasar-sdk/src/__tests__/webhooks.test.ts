import { createHmac } from 'node:crypto';

import { describe, expect, expectTypeOf, it } from 'vitest';

import {
  type InvoiceOtherAsset,
  type InvoicePayment,
  type InvoiceUnverifiedArrival,
  isPaymentWebhookEvent,
  isWebhookTestEvent,
  type PaymentWebhookEvent,
  type PaymentWebhookEventType,
  type PaymentWebhookExcludedArrival,
  type PaymentWebhookUnmatchedTransfer,
  type QuasarWebhook,
  QuasarWebhookError,
  type TransactionWebhookEvent,
  verifyWebhook,
  WEBHOOK_SIGNATURE_HEADER,
  WEBHOOK_TEST_EVENT,
  type WebhookTestEvent,
} from '../index';

const SECRET = 'whsec_test_1';
const sign = (body: string, secret = SECRET) => createHmac('sha256', secret).update(body).digest('hex');
const NOW = new Date('2026-10-10T12:00:00.000Z');

const paymentEvent = (sentAt: string) =>
  JSON.stringify({
    id: 'evt_1',
    object: 'event',
    apiVersion: 'payments.v1',
    type: 'invoice.paid',
    createdAt: '2026-10-10T11:59:58.000Z',
    sentAt,
    environment: 'test',
    data: { invoice: { id: 'inv_1', object: 'invoice', status: 'paid' } },
  });

describe('verifyWebhook', () => {
  it('reads a payment event whose signature matches the raw body', async () => {
    const body = paymentEvent('2026-10-10T11:59:59.000Z');
    const event = await verifyWebhook({ body, signature: sign(body), secret: SECRET, now: NOW });

    expect(WEBHOOK_SIGNATURE_HEADER).toBe('x-quasar-signature');
    expect(isPaymentWebhookEvent(event)).toBe(true);
    if (!isPaymentWebhookEvent(event)) return;
    expect(event.type).toBe('invoice.paid');
    expect(event.data.invoice?.id).toBe('inv_1');
    // The body as bytes, as an edge runtime or a raw-body parser gives it
    await expect(
      verifyWebhook({ body: new TextEncoder().encode(body), signature: sign(body), secret: SECRET, now: NOW }),
    ).resolves.toMatchObject({ id: 'evt_1' });
  });

  it('refuses a body changed after signing, another secret, or no signature', async () => {
    const body = paymentEvent('2026-10-10T11:59:59.000Z');
    const changed = body.replace('invoice.paid', 'invoice.refunded');
    await expect(
      verifyWebhook({ body: changed, signature: sign(body), secret: SECRET, now: NOW }),
    ).rejects.toMatchObject({ name: 'QuasarWebhookError', code: 'invalid_signature' });
    await expect(
      verifyWebhook({ body, signature: sign(body, 'whsec_other'), secret: SECRET, now: NOW }),
    ).rejects.toMatchObject({ code: 'invalid_signature' });
    await expect(verifyWebhook({ body, signature: 'zz', secret: SECRET, now: NOW })).rejects.toMatchObject({
      code: 'invalid_signature',
    });
    await expect(verifyWebhook({ body, signature: null, secret: SECRET, now: NOW })).rejects.toBeInstanceOf(
      QuasarWebhookError,
    );
    await expect(verifyWebhook({ body, signature: undefined, secret: SECRET, now: NOW })).rejects.toMatchObject({
      code: 'missing_signature',
    });
    await expect(verifyWebhook({ body, signature: sign(body), secret: '', now: NOW })).rejects.toMatchObject({
      code: 'missing_secret',
    });
  });

  it('refuses a payment event sent longer ago than the tolerance, a replay of an old delivery', async () => {
    const old = paymentEvent('2026-10-10T11:54:00.000Z');
    await expect(verifyWebhook({ body: old, signature: sign(old), secret: SECRET, now: NOW })).rejects.toMatchObject({
      code: 'stale',
    });
    // A wider window, or none
    await expect(
      verifyWebhook({ body: old, signature: sign(old), secret: SECRET, now: NOW, toleranceSeconds: 600 }),
    ).resolves.toMatchObject({ id: 'evt_1' });
    await expect(
      verifyWebhook({ body: old, signature: sign(old), secret: SECRET, now: NOW, toleranceSeconds: false }),
    ).resolves.toMatchObject({ id: 'evt_1' });
    // From the future: a clock far ahead is refused the same way
    const ahead = paymentEvent('2026-10-10T12:10:00.000Z');
    await expect(
      verifyWebhook({ body: ahead, signature: sign(ahead), secret: SECRET, now: NOW }),
    ).rejects.toMatchObject({ code: 'stale' });
  });

  it('reads a transaction webhook whose timestamp is within tolerance', async () => {
    const body = JSON.stringify({
      txKey: '0x3a5f',
      hash: '0x3a5f',
      status: 'Success',
      action: 'Success',
      txType: 'SWAP',
      chainId: '1',
      timestamp: Math.floor(NOW.getTime() / 1000),
      metadata: { amount: 100 },
    });
    const event = await verifyWebhook({ body, signature: sign(body), secret: SECRET, now: NOW });
    expect(isPaymentWebhookEvent(event)).toBe(false);
    expect(event).toMatchObject({ txKey: '0x3a5f', status: 'Success' });
  });

  it('names what a transaction webhook says of a replacement, and of the invoice and the check in an app with Payments', async () => {
    const body: TransactionWebhookEvent = {
      txKey: '0x3a5f',
      hash: '0x3a5f',
      status: 'Replaced',
      action: 'Replaced',
      chainId: '1',
      timestamp: Math.floor(NOW.getTime() / 1000),
      sentAt: NOW.toISOString(),
      replacedTxHash: '0x4b60',
      replacedReason: 'repriced',
      appInvoiceId: 'inv_1',
      amlStatus: 'passed',
      amlRiskScore: '0',
    };
    const event = await verifyWebhook({
      body: JSON.stringify(body),
      signature: sign(JSON.stringify(body)),
      secret: SECRET,
      now: NOW,
    });
    expect(event).toEqual(body);
    expectTypeOf<TransactionWebhookEvent['replacedReason']>().toEqualTypeOf<
      'repriced' | 'cancelled' | 'replaced' | 'unknown' | undefined
    >();
    // `null` for a transaction that pays no invoice, and while no check of its sender has ended
    expectTypeOf<TransactionWebhookEvent['appInvoiceId']>().toEqualTypeOf<string | null | undefined>();
    expectTypeOf<TransactionWebhookEvent['amlRiskScore']>().toEqualTypeOf<string | null | undefined>();
  });

  it('says of a failed transaction whether it may have landed', async () => {
    const body: TransactionWebhookEvent = {
      txKey: '0x3a5f',
      status: 'Failed',
      action: 'Failed',
      chainId: '1',
      timestamp: Math.floor(NOW.getTime() / 1000),
      sentAt: NOW.toISOString(),
      mightHaveLanded: true,
    };
    const raw = JSON.stringify(body);
    const event = await verifyWebhook({ body: raw, signature: sign(raw), secret: SECRET, now: NOW });
    expect(event).toEqual(body);
    // Left out, never `false`: an engine that does not know the mark says as little
    expectTypeOf<TransactionWebhookEvent['mightHaveLanded']>().toEqualTypeOf<true | undefined>();
  });

  it('refuses an old transaction webhook captured by a researcher (8.77 h old, no sentAt)', async () => {
    const capturedBody =
      '{"hash": "0x6a6d07862acf7b72066686004db37279de16b283081e3dbd712ed8bf8c6643e4", "txKey": "0x6a6d07862acf7b72066686004db37279de16b283081e3dbd712ed8bf8c6643e4", "action": "Failed", "status": "Failed", "txType": "contract-call", "chainId": "11155111", "timestamp": 1793353943}';
    const capturedNow = new Date((1793353943 + Math.round(8.77 * 3600)) * 1000);

    // Default tolerance (300 s)
    await expect(
      verifyWebhook({ body: capturedBody, signature: sign(capturedBody), secret: SECRET, now: capturedNow }),
    ).rejects.toMatchObject({
      code: 'stale',
      message: 'The event was sent outside the 300 s tolerance (timestamp)',
    });

    // toleranceSeconds: 1
    await expect(
      verifyWebhook({
        body: capturedBody,
        signature: sign(capturedBody),
        secret: SECRET,
        now: capturedNow,
        toleranceSeconds: 1,
      }),
    ).rejects.toMatchObject({
      code: 'stale',
      message: 'The event was sent outside the 1 s tolerance (timestamp)',
    });

    // toleranceSeconds: false accepts it regardless of age
    await expect(
      verifyWebhook({
        body: capturedBody,
        signature: sign(capturedBody),
        secret: SECRET,
        now: capturedNow,
        toleranceSeconds: false,
      }),
    ).resolves.toMatchObject({
      txKey: '0x6a6d07862acf7b72066686004db37279de16b283081e3dbd712ed8bf8c6643e4',
    });
  });

  it('accepts a transaction webhook retry with a fresh sentAt and an old timestamp', async () => {
    const body = JSON.stringify({
      txKey: '0x3a5f',
      status: 'Success',
      action: 'Success',
      chainId: '1',
      timestamp: 1_700_000_000,
      sentAt: '2026-10-10T11:59:59.000Z',
    });
    const event = await verifyWebhook({ body, signature: sign(body), secret: SECRET, now: NOW });
    expect(isPaymentWebhookEvent(event)).toBe(false);
    expect(event).toMatchObject({ txKey: '0x3a5f', status: 'Success' });
  });

  it('refuses a transaction webhook with sentAt older than the tolerance, naming sentAt in the message', async () => {
    const body = JSON.stringify({
      txKey: '0x3a5f',
      status: 'Success',
      action: 'Success',
      chainId: '1',
      timestamp: Math.floor(NOW.getTime() / 1000),
      sentAt: '2026-10-10T11:50:00.000Z',
    });
    await expect(verifyWebhook({ body, signature: sign(body), secret: SECRET, now: NOW })).rejects.toMatchObject({
      code: 'stale',
      message: 'The event was sent outside the 300 s tolerance (sentAt)',
    });
  });

  it('refuses a transaction webhook whose sentAt is not a date, without falling back to timestamp', async () => {
    const body = JSON.stringify({
      txKey: '0x3a5f',
      status: 'Success',
      action: 'Success',
      chainId: '1',
      timestamp: Math.floor(NOW.getTime() / 1000),
      sentAt: 'yesterday',
    });
    await expect(verifyWebhook({ body, signature: sign(body), secret: SECRET, now: NOW })).rejects.toMatchObject({
      code: 'stale',
      message: 'The event carries no valid send time (sentAt)',
    });
  });

  it('refuses a transaction webhook with neither sentAt nor timestamp', async () => {
    const body = JSON.stringify({
      txKey: '0x3a5f',
      status: 'Success',
      action: 'Success',
      chainId: '1',
    });
    await expect(verifyWebhook({ body, signature: sign(body), secret: SECRET, now: NOW })).rejects.toMatchObject({
      code: 'stale',
    });
  });

  it('validates toleranceSeconds and rejects 0, negative numbers, NaN or Infinity with invalid_options', async () => {
    const body = JSON.stringify({
      txKey: '0x3a5f',
      status: 'Success',
      action: 'Success',
      chainId: '1',
      timestamp: Math.floor(NOW.getTime() / 1000),
    });
    for (const toleranceSeconds of [0, -1, Number.NaN, Number.POSITIVE_INFINITY] as (number | false)[]) {
      await expect(
        verifyWebhook({ body, signature: sign(body), secret: SECRET, now: NOW, toleranceSeconds }),
      ).rejects.toMatchObject({ code: 'invalid_options' });
    }
  });

  it('refuses a transaction webhook with a tampered body or wrong secret with invalid_signature', async () => {
    const body = JSON.stringify({
      txKey: '0x3a5f',
      status: 'Success',
      action: 'Success',
      chainId: '1',
      timestamp: Math.floor(NOW.getTime() / 1000),
    });
    await expect(
      verifyWebhook({ body: `${body} `, signature: sign(body), secret: SECRET, now: NOW }),
    ).rejects.toMatchObject({ code: 'invalid_signature' });
    await expect(
      verifyWebhook({ body, signature: sign(body, 'whsec_wrong'), secret: SECRET, now: NOW }),
    ).rejects.toMatchObject({ code: 'invalid_signature' });
  });

  it('refuses a signed body that is not a webhook', async () => {
    for (const body of ['not json', '[]', '"text"']) {
      await expect(verifyWebhook({ body, signature: sign(body), secret: SECRET, now: NOW })).rejects.toMatchObject({
        code: 'invalid_body',
      });
    }
  });

  // A transfer tied to no invoice is a record of its own: the invoice never goes under review for it
  it('reads an unmatched transfer and the one Quasar voided when its transaction paid another invoice', async () => {
    const unmatched = JSON.stringify({
      ...JSON.parse(paymentEvent('2026-10-10T11:59:59.000Z')),
      type: 'invoice.transfer_unmatched',
      data: {
        invoice: { id: 'inv_1', object: 'invoice', status: 'open' },
        unmatchedTransfer: {
          id: 'ut_1',
          txHash: '0xfeed',
          amount: '500000',
          senders: ['0x3f2a'],
          reason: 'payer_unconfirmed',
          late: true,
        },
      },
    });
    const event = await verifyWebhook({ body: unmatched, signature: sign(unmatched), secret: SECRET, now: NOW });
    if (!isPaymentWebhookEvent(event)) throw new Error('A payment event');
    expect(event.type).toBe('invoice.transfer_unmatched');
    expect(event.data.unmatchedTransfer).toMatchObject({ id: 'ut_1', reason: 'payer_unconfirmed', late: true });
    expect(event.data.review).toBeUndefined();

    const voided = JSON.stringify({
      ...JSON.parse(paymentEvent('2026-10-10T11:59:59.000Z')),
      type: 'invoice.transfer_unmatched_voided',
      data: { unmatchedTransfer: { id: 'ut_1', voided: true, txHash: '0xfeed', paidInvoice: 'inv_2' } },
    });
    const undone = await verifyWebhook({ body: voided, signature: sign(voided), secret: SECRET, now: NOW });
    if (!isPaymentWebhookEvent(undone)) throw new Error('A payment event');
    expect(undone.data.unmatchedTransfer).toEqual({
      id: 'ut_1',
      voided: true,
      txHash: '0xfeed',
      paidInvoice: 'inv_2',
    });

    expectTypeOf<
      'invoice.transfer_unmatched' | 'invoice.transfer_unmatched_voided'
    >().toExtend<PaymentWebhookEventType>();
    // Words that read as escrow are gone from the event names
    expectTypeOf<
      'invoice.held' | 'invoice.released' | 'invoice.transfer_held' | 'invoice.transfer_hold_voided'
    >().not.toExtend<PaymentWebhookEventType>();
    expectTypeOf<'invoice.needs_review' | 'invoice.payment_accepted'>().toExtend<PaymentWebhookEventType>();
    expectTypeOf<NonNullable<PaymentWebhookEvent['data']['review']>>().toEqualTypeOf<{
      reason: 'late' | 'aml' | 'quote_expired' | 'unverified_arrival' | null;
      txHash: string | null;
      chainId?: string | null;
      late?: true;
      transactionAddresses?: {
        address: string;
        roles: ('tx_from' | 'tx_to' | 'tx_self' | 'user_operation')[];
        screening?: { status: string; reasons: string[]; coverage: string | null };
      }[];
      screeningIncomplete?: { accounts: number; limit: number };
    }>();
    // The network of the transaction, so that an unmatched transfer opens in the explorer
    expectTypeOf<PaymentWebhookUnmatchedTransfer['chainId']>().toEqualTypeOf<string | null | undefined>();
  });

  // Coin the merchant marked as not a payment sends no webhook of its own: the invoice that expired then, or was
  // cancelled again as it was before the hold, says so by the mark, which tells a second invoice.cancelled from the first
  it('reads the mark of an invoice that ended once its coin was marked as not a payment', async () => {
    const body = JSON.stringify({
      ...JSON.parse(paymentEvent('2026-10-10T11:59:59.000Z')),
      type: 'invoice.cancelled',
      data: { invoice: { id: 'inv_1', object: 'invoice', status: 'cancelled' }, notAPayment: true },
    });
    const event = await verifyWebhook({ body, signature: sign(body), secret: SECRET, now: NOW });
    if (!isPaymentWebhookEvent(event)) throw new Error('A payment event');
    expect(event.data.notAPayment).toBe(true);
    expectTypeOf<PaymentWebhookEvent['data']['notAPayment']>().toEqualTypeOf<true | undefined>();
  });

  // Coin told only, dust above all: payment.unverified names it as the invoice lists it among its unverified arrivals,
  // with the addresses its transaction shows and what their screening found
  it('reads the coin of payment.unverified: dust with the addresses of its transaction', async () => {
    const arrival = {
      chainId: 'eip155:8453',
      address: '0x2222222222222222222222222222222222222222',
      amount: '9',
      blockNumber: '100',
      txHash: `0x${'ab'.repeat(32)}`,
      at: '2026-10-10T11:58:00.000Z',
      dust: true,
      transactionAddresses: [
        {
          address: '0x1000000000000000000000000000000000000001',
          roles: ['tx_from'],
          screening: { status: 'flagged', reasons: ['ofac:sanctioned'], coverage: 'sanctions_only' },
        },
      ],
    };
    const body = JSON.stringify({
      ...JSON.parse(paymentEvent('2026-10-10T11:59:59.000Z')),
      type: 'payment.unverified',
      data: {
        invoice: { id: 'inv_1', object: 'invoice', status: 'open' },
        transaction: { txHash: arrival.txHash, chainId: arrival.chainId },
        arrival,
      },
    });
    const event = await verifyWebhook({ body, signature: sign(body), secret: SECRET, now: NOW });
    if (!isPaymentWebhookEvent(event)) throw new Error('A payment event');
    expect(event.data.arrival).toEqual(arrival);
    expect(event.data.arrival?.transactionAddresses?.[0]?.screening?.reasons).toEqual(['ofac:sanctioned']);
    expectTypeOf<PaymentWebhookEvent['data']['arrival']>().toEqualTypeOf<InvoiceUnverifiedArrival | undefined>();
  });

  // Coin of another asset or network than the quote asked for pays nothing: payment.unverified names its asset, by its
  // symbol and decimals where Quasar knows them, and what the quote asked for when it was told, which a later quote
  // does not change
  it('reads coin of another asset of payment.unverified with what the quote asked for', async () => {
    const arrival = {
      chainId: 'eip155:84532',
      address: '0x2222222222222222222222222222222222222222',
      amount: '1000000',
      blockNumber: '100',
      txHash: `0x${'cd'.repeat(32)}`,
      at: '2026-10-10T11:58:00.000Z',
      otherAsset: {
        assetId: 'eip155:84532/erc20:0x9f8F72aA9304c8B593d555F12eF6589cC3A579A2',
        quoted: { assetId: 'eip155:84532/erc20:0x036CbD53842c5426634e7929541eC2318f3dCF7e', symbol: 'USDC' },
      },
    };
    const body = JSON.stringify({
      ...JSON.parse(paymentEvent('2026-10-10T11:59:59.000Z')),
      type: 'payment.unverified',
      data: {
        invoice: { id: 'inv_1', object: 'invoice', status: 'open' },
        transaction: { txHash: arrival.txHash, chainId: arrival.chainId },
        arrival,
      },
    });
    const event = await verifyWebhook({ body, signature: sign(body), secret: SECRET, now: NOW });
    if (!isPaymentWebhookEvent(event)) throw new Error('A payment event');
    expect(event.data.arrival).toEqual(arrival);
    expect(event.data.arrival?.otherAsset?.quoted?.symbol).toBe('USDC');
    expectTypeOf<InvoiceUnverifiedArrival['otherAsset']>().toEqualTypeOf<InvoiceOtherAsset | undefined>();
    expectTypeOf<InvoiceOtherAsset['symbol']>().toEqualTypeOf<string | undefined>();
    expectTypeOf<InvoiceOtherAsset['decimals']>().toEqualTypeOf<number | undefined>();
    expectTypeOf<NonNullable<InvoiceOtherAsset['quoted']>>().toEqualTypeOf<{ assetId: string; symbol: string }>();
  });

  // Coin the merchant accepted on review names no sender: the money events credit it among the payments with the
  // address it reached and when it was accepted, by no transaction where the balance of the address alone showed it
  it('reads coin an acceptance credited among the payments of a money event', async () => {
    const accepted = {
      txHash: null,
      chainId: 'eip155:8453',
      amount: '49000000000000000',
      methodId: 'ap_eth',
      senders: [],
      blockRef: '101',
      at: '2026-10-10T11:40:00.000Z',
      acceptedArrival: {
        address: '0x2222222222222222222222222222222222222222',
        acceptedAt: '2026-10-10T11:59:00.000Z',
      },
    };
    const body = JSON.stringify({
      ...JSON.parse(paymentEvent('2026-10-10T11:59:59.000Z')),
      data: { invoice: { id: 'inv_1', object: 'invoice', status: 'paid' }, payments: [accepted] },
    });
    const event = await verifyWebhook({ body, signature: sign(body), secret: SECRET, now: NOW });
    if (!isPaymentWebhookEvent(event)) throw new Error('A payment event');
    expect(event.data.payments).toEqual([accepted]);
    expectTypeOf<InvoicePayment['txHash']>().toEqualTypeOf<string | null>();
    expectTypeOf<InvoicePayment['acceptedArrival']>().toEqualTypeOf<
      { address: string; acceptedAt: string } | undefined
    >();
  });

  // Coin held for review whose sender nobody can tell: the review names the addresses its transaction shows, each with
  // its roles and what its screening found, and whether the transaction held more smart accounts than Quasar screens
  it('reads the addresses of the transaction of coin held for review, with what their screening found', async () => {
    const review = {
      reason: 'unverified_arrival',
      txHash: '0xfeed',
      chainId: 'eip155:84532',
      transactionAddresses: [
        {
          address: '0x1111111111111111111111111111111111111111',
          roles: ['tx_from'],
          screening: { status: 'passed', reasons: [], coverage: 'full' },
        },
        {
          address: '0x2222222222222222222222222222222222222222',
          roles: ['user_operation'],
          screening: { status: 'flagged', reasons: ['ofac:sanctioned'], coverage: 'full' },
        },
      ],
      screeningIncomplete: { accounts: 13, limit: 10 },
    };
    const body = JSON.stringify({
      ...JSON.parse(paymentEvent('2026-10-10T11:59:59.000Z')),
      type: 'invoice.needs_review',
      data: { invoice: { id: 'inv_1', object: 'invoice', status: 'needs_review' }, review },
    });
    const event = await verifyWebhook({ body, signature: sign(body), secret: SECRET, now: NOW });
    if (!isPaymentWebhookEvent(event)) throw new Error('A payment event');
    expect(event.data.review).toEqual(review);
  });

  it('reads byHand on a manually recorded refund.confirmed webhook and omits recordedBy from the type', async () => {
    const body = JSON.stringify({
      ...JSON.parse(paymentEvent('2026-10-10T11:59:59.000Z')),
      type: 'refund.confirmed',
      data: {
        invoice: { id: 'inv_1', object: 'invoice', status: 'refunded' },
        refund: { id: 'ref_1', object: 'refund', status: 'confirmed' },
        byHand: true,
      },
    });
    const event = await verifyWebhook({ body, signature: sign(body), secret: SECRET, now: NOW });
    if (!isPaymentWebhookEvent(event)) throw new Error('A payment event');
    expect(event.data.byHand).toBe(true);
    expectTypeOf<PaymentWebhookEvent['data']['byHand']>().toEqualTypeOf<true | undefined>();
    expect('recordedBy' in event.data).toBe(false);
  });

  it('reads excludedArrivals on invoice.payment_accepted without counting them as credited payments', async () => {
    const excludedArrivals: PaymentWebhookExcludedArrival[] = [
      {
        id: 'evt_bad_1',
        chainId: 'eip155:8453',
        address: '0x4444444444444444444444444444444444444444',
        amount: '500000',
        blockNumber: '200',
        txHash: '0xbad',
        notCredited: true,
      },
    ];
    const body = JSON.stringify({
      ...JSON.parse(paymentEvent('2026-10-10T11:59:59.000Z')),
      type: 'invoice.payment_accepted',
      data: {
        invoice: { id: 'inv_1', object: 'invoice', status: 'paid' },
        excludedArrivals,
      },
    });
    const event = await verifyWebhook({ body, signature: sign(body), secret: SECRET, now: NOW });
    if (!isPaymentWebhookEvent(event)) throw new Error('A payment event');
    expect(event.data.excludedArrivals).toEqual(excludedArrivals);
    expectTypeOf<PaymentWebhookEvent['data']['excludedArrivals']>().toEqualTypeOf<
      PaymentWebhookExcludedArrival[] | undefined
    >();
  });

  it('reads a closed short refund on invoice.partially_refunded', async () => {
    const body = JSON.stringify({
      ...JSON.parse(paymentEvent('2026-10-10T11:59:59.000Z')),
      type: 'invoice.partially_refunded',
      data: {
        invoice: { id: 'inv_1', object: 'invoice', status: 'partially_refunded' },
        refund: {
          id: 'ref_1',
          object: 'refund',
          status: 'failed',
          failureReason: 'amount_short_closed',
          creditNoteNumber: 'CN-2026-12',
          deliveredCryptoAmount: '30000000',
          deliveredAmount: '30.00',
        },
      },
    });
    const event = await verifyWebhook({ body, signature: sign(body), secret: SECRET, now: NOW });
    if (!isPaymentWebhookEvent(event)) throw new Error('A payment event');
    expect(event.data.refund?.status).toBe('failed');
    expect(event.data.refund?.failureReason).toBe('amount_short_closed');
    expect(event.data.refund?.deliveredCryptoAmount).toBe('30000000');
    expect(event.data.refund?.deliveredAmount).toBe('30.00');
    expect(event.data.refund?.creditNoteNumber).toBe('CN-2026-12');
  });
});

// The test event an owner or admin sends from the endpoint's page in the Quasar dashboard (Send test event): signed and
// sent like a real event, so a receiver being set up checks its signature and answers it with 2xx
describe('the test event of an endpoint', () => {
  const testEvent = (sentAt: string) =>
    JSON.stringify({
      id: 'evt_test_1',
      object: 'event',
      type: 'webhook.test',
      createdAt: '2026-10-10T11:59:58.000Z',
      sentAt,
      environment: 'test',
      data: { endpointId: 'ep_1', appId: 'app_1' },
    });

  it('is verified like any delivery and told apart from payment events and transaction webhooks', async () => {
    const body = testEvent('2026-10-10T11:59:59.000Z');
    const event = await verifyWebhook({ body, signature: sign(body), secret: SECRET, now: NOW });

    expect(WEBHOOK_TEST_EVENT).toBe('webhook.test');
    expect(isWebhookTestEvent(event)).toBe(true);
    expect(isPaymentWebhookEvent(event)).toBe(false);
    if (!isWebhookTestEvent(event)) return;
    expect(event.data.endpointId).toBe('ep_1');
    expect(event.environment).toBe('test');
  });

  it('is refused when its signature or its send time is wrong, as any delivery', async () => {
    const body = testEvent('2026-10-10T11:00:00.000Z');
    await expect(verifyWebhook({ body, signature: sign(body), secret: SECRET, now: NOW })).rejects.toMatchObject({
      code: 'stale',
    });
    const fresh = testEvent('2026-10-10T11:59:59.000Z');
    await expect(
      verifyWebhook({ body: fresh, signature: sign(fresh, 'whsec_other'), secret: SECRET, now: NOW }),
    ).rejects.toMatchObject({ code: 'invalid_signature' });
  });

  it('rejects an invalid Date passed as now with invalid_options instead of bypassing replay checks', async () => {
    const staleBody = paymentEvent('2020-01-01T00:00:00.000Z');
    await expect(
      verifyWebhook({ body: staleBody, signature: sign(staleBody), secret: SECRET, now: new Date(Number.NaN) }),
    ).rejects.toMatchObject({ code: 'invalid_options' });
  });

  it('includes WebhookTestEvent in the return type of verifyWebhook', () => {
    expectTypeOf<Awaited<ReturnType<typeof verifyWebhook>>>().toEqualTypeOf<QuasarWebhook | WebhookTestEvent>();
  });

  it('is no test event for a payment event or a transaction webhook', () => {
    expect(isWebhookTestEvent(JSON.parse(paymentEvent('2026-10-10T11:59:59.000Z')))).toBe(false);
    expect(
      isWebhookTestEvent({ txKey: 'tx_1', status: 'Success', action: 'Success', chainId: '1', timestamp: 1 }),
    ).toBe(false);
    expect(isWebhookTestEvent(null)).toBe(false);
  });
});
