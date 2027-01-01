import { afterEach, beforeEach, describe, expect, expectTypeOf, it, vi } from 'vitest';

import {
  type CorrectInvoiceParams,
  type Invoice,
  type InvoiceDetails,
  type PaymentsCurrency,
  Quasar,
  QuasarSDKError,
  type RefundParams,
} from '../index';

const fetchMock = vi.fn();
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

/** The request `fetch` received for call `n`: method, URL, headers and parsed body. */
const sent = (n = 0) => {
  const [input, init] = fetchMock.mock.calls[n] as [string | Request, RequestInit | undefined];
  const request = input instanceof Request ? input : new Request(input, init);
  return {
    method: request.method,
    url: request.url,
    header: (name: string) => request.headers.get(name),
    body: async () => {
      const text = await request.clone().text();
      return text ? JSON.parse(text) : undefined;
    },
  };
};

const INVOICE = { id: 'inv_1', object: 'invoice', status: 'open', payUrl: 'https://app.example/pay/tok_1' };

describe('quasar.payments', () => {
  let quasar: Quasar;

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    quasar = new Quasar({ secretKey: 'sk_test_1', baseUrl: 'https://quasar.example' });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('issues an invoice with the secret key, and an idempotency key when given', async () => {
    fetchMock.mockResolvedValueOnce(
      json({ invoice: INVOICE, checkoutToken: 'tok_1', payUrl: 'https://app.example/pay/tok_1' }, 201),
    );
    const created = await quasar.payments.createInvoice(
      {
        currency: 'EUR',
        lineItems: [{ name: 'Pro plan, October', quantity: '1', unitPrice: '49.00', taxRate: '21' }],
        buyer: { email: 'buyer@example.com', externalId: 'user_42' },
        dueAt: new Date('2026-11-01T00:00:00.000Z'),
      },
      { idempotencyKey: 'order_42' },
    );

    expect(created.payUrl).toBe('https://app.example/pay/tok_1');
    const request = sent();
    expect(request.method).toBe('POST');
    expect(request.url).toBe('https://quasar.example/v1/payments/invoices');
    expect(request.header('x-tuwa-secret-key')).toBe('sk_test_1');
    expect(request.header('idempotency-key')).toBe('order_42');
    expect(await request.body()).toEqual({
      currency: 'EUR',
      lineItems: [{ name: 'Pro plan, October', quantity: '1', unitPrice: '49.00', taxRate: '21' }],
      buyer: { email: 'buyer@example.com', externalId: 'user_42' },
      // Dates go as ISO 8601
      dueAt: '2026-11-01T00:00:00.000Z',
    });
  });

  // An empty key was left out without a word: the call went out, and a retry of it issued a second invoice
  it('sends an empty idempotency key too, so that Quasar refuses it', async () => {
    const refusal = { error: { code: 'invalid_idempotency_key', message: 'Idempotency-Key must be 1–255 characters' } };
    fetchMock.mockImplementation(async () => json(refusal, 400));

    for (const call of [
      quasar.payments.createInvoice({ amount: '49.00', expiresInMinutes: 60 }, { idempotencyKey: '' }),
      quasar.payments.refund('inv_1', {}, { idempotencyKey: '' }),
    ]) {
      await expect(call).rejects.toMatchObject({ code: 'invalid_idempotency_key', status: 400 });
    }
    expect([0, 1].map((call) => sent(call).header('idempotency-key'))).toEqual(['', '']);
  });

  it('lists invoices by status and in pages, and reads one with its newest refunds and its totals', async () => {
    fetchMock
      .mockResolvedValueOnce(json({ object: 'list', data: [INVOICE], nextCursor: 'c_2' }))
      .mockResolvedValueOnce(json({ ...INVOICE, refunds: [], refundsTotal: 0, creditNotesTotal: 0 }));

    const page = await quasar.payments.listInvoices({
      status: ['paid', 'needs_review'],
      createdAfter: new Date('2026-10-01T00:00:00.000Z'),
      limit: 50,
    });
    expect(page.nextCursor).toBe('c_2');
    const url = new URL(sent(0).url);
    expect(url.pathname).toBe('/v1/payments/invoices');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      status: 'paid,needs_review',
      createdAfter: '2026-10-01T00:00:00.000Z',
      limit: '50',
    });

    const invoice = await quasar.payments.getInvoice('inv/1');
    expect(invoice).toMatchObject({ refunds: [], refundsTotal: 0, creditNotesTotal: 0 });
    // IDs are path segments: encoded, never a path of their own
    expect(sent(1).url).toBe('https://quasar.example/v1/payments/invoices/inv%2F1');
  });

  it('reads transfersPastCap with listed, unchecked reasons, checks and incomplete on invoice details', async () => {
    const pastCap = [
      {
        source: 'solana_pay' as const,
        asset: { assetId: 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp/slip44:501', symbol: 'SOL', decimals: 9 },
        count: 14,
        amount: '14000',
        firstBlock: '299000100',
        lastBlock: '299000250',
        txHashes: ['5sigA', '5sigB'],
        incomplete: true as const,
        listed: { count: 2, amount: '2000', txHashes: ['5sigA'], lists: ['ofac'] },
        unchecked: { count: 3, amount: '3000', reasons: ['lists_stale' as const, 'no_sender' as const] },
        checks: {
          firstAt: '2026-10-09T00:00:00.000Z',
          lastAt: '2026-10-09T01:00:00.000Z',
          ofac: { first: '2026-10-09T00:00:00.000Z', last: '2026-10-09T00:00:00.000Z' },
          measures: { first: 1, last: 1 },
        },
      },
    ];
    fetchMock.mockResolvedValueOnce(
      json({ ...INVOICE, refunds: [], refundsTotal: 0, creditNotesTotal: 0, transfersPastCap: pastCap }),
    );

    const invoice = await quasar.payments.getInvoice('inv_1');
    expectTypeOf(invoice.transfersPastCap).toEqualTypeOf<InvoiceDetails['transfersPastCap']>();
    expect(invoice.transfersPastCap).toEqual(pastCap);
  });

  // Quasar leaves the field out where it does not know, so a shop cannot take its absence for its own server
  it('says where an invoice was issued, or nothing', async () => {
    expectTypeOf<Invoice['issuedBy']>().toEqualTypeOf<'api' | 'dashboard' | undefined>();
    fetchMock.mockResolvedValueOnce(
      json({ object: 'list', data: [{ ...INVOICE, issuedBy: 'dashboard' }, INVOICE], nextCursor: null }),
    );
    const { data } = await quasar.payments.listInvoices();
    expect(data.map(({ issuedBy }) => issuedBy)).toEqual(['dashboard', undefined]);
  });

  // Corrections and confirmed refunds add credit notes without end: an invoice's refunds and documents page
  it("pages an invoice's refunds and documents newest first, with a cursor", async () => {
    const document = {
      kind: 'credit_note',
      format: 'pdf',
      number: 'CN-2026-1',
      refundId: 'ref_1',
      issuedAt: '2026-10-09T00:00:00.000Z',
    };
    fetchMock
      .mockResolvedValueOnce(json({ object: 'list', data: [], nextCursor: 'cur_2' }))
      .mockResolvedValueOnce(json({ object: 'list', data: [], nextCursor: null }))
      .mockResolvedValueOnce(json({ object: 'list', data: [document], nextCursor: null }));

    expect((await quasar.payments.listInvoiceRefunds('inv/1', { limit: 5 })).nextCursor).toBe('cur_2');
    await quasar.payments.listInvoiceRefunds('inv_1', { cursor: 'cur_2' });
    const documents = await quasar.payments.listInvoiceDocuments('inv_1');
    expect(documents.data).toEqual([document]);

    const paths = [0, 1, 2].map((n) => {
      const url = new URL(sent(n).url);
      return `${sent(n).method} ${url.pathname}${url.search}`;
    });
    expect(paths).toEqual([
      'GET /v1/payments/invoices/inv%2F1/refunds?limit=5',
      'GET /v1/payments/invoices/inv_1/refunds?cursor=cur_2',
      'GET /v1/payments/invoices/inv_1/documents',
    ]);
  });

  // A transfer tied to no invoice is a record of its own, refunded as a whole to the wallet that sent it
  it('lists unmatched transfers, of the app or of one invoice, and asks for the refund of one', async () => {
    const transfer = { id: 'ut_1', invoice: 'inv_1', status: 'awaiting_refund' };
    fetchMock
      .mockResolvedValueOnce(json({ unmatchedTransfers: [transfer] }))
      .mockResolvedValueOnce(json({ unmatchedTransfers: [transfer, { ...transfer, id: 'ut_2', status: 'refunded' }] }))
      .mockResolvedValueOnce(json({ refund: { id: 'ref_1', unmatchedTransfer: 'ut_1' }, instructions: {} }));

    expect(await quasar.payments.listUnmatchedTransfers({ status: 'awaiting_refund' })).toEqual([transfer]);
    expect(await quasar.payments.listUnmatchedTransfers({ invoice: 'inv/1', status: 'awaiting_refund' })).toEqual([
      transfer,
    ]);
    expect((await quasar.payments.refundUnmatchedTransfer('ut_1')).refund.unmatchedTransfer).toBe('ut_1');

    const paths = [0, 1, 2].map((n) => {
      const url = new URL(sent(n).url);
      return `${sent(n).method} ${url.pathname}${url.search}`;
    });
    expect(paths).toEqual([
      'GET /v1/payments/unmatched-transfers?status=awaiting_refund',
      'GET /v1/payments/invoices/inv%2F1/unmatched-transfers',
      'POST /v1/payments/unmatched-transfers/ut_1/refund',
    ]);
  });

  // The app's unmatched transfers come a page at a time; a transfer a contract sent goes back to an address given
  it('pages through the unmatched transfers, and refunds one to an address of your choice', async () => {
    const transfer = { id: 'ut_1', invoice: 'inv_1', status: 'awaiting_refund' };
    fetchMock
      .mockResolvedValueOnce(json({ unmatchedTransfers: [transfer], nextCursor: 'cur_2' }))
      .mockResolvedValueOnce(json({ unmatchedTransfers: [] }))
      .mockResolvedValueOnce(json({ refund: { id: 'ref_1', unmatchedTransfer: 'ut_1' }, instructions: {} }));

    expect(await quasar.payments.listUnmatchedTransfersPage({ status: 'awaiting_refund', limit: 1 })).toEqual({
      unmatchedTransfers: [transfer],
      nextCursor: 'cur_2',
    });
    // An engine that sends no cursor has no next page
    expect(await quasar.payments.listUnmatchedTransfersPage({ cursor: 'cur_2' })).toEqual({
      unmatchedTransfers: [],
      nextCursor: null,
    });
    await quasar.payments.refundUnmatchedTransfer('ut_1', { to: '0x1111111111111111111111111111111111111111' });

    const paths = [0, 1, 2].map((n) => {
      const url = new URL(sent(n).url);
      return `${sent(n).method} ${url.pathname}${url.search}`;
    });
    expect(paths).toEqual([
      'GET /v1/payments/unmatched-transfers?status=awaiting_refund&limit=1',
      'GET /v1/payments/unmatched-transfers?cursor=cur_2',
      'POST /v1/payments/unmatched-transfers/ut_1/refund',
    ]);
    expect(await sent(2).body()).toEqual({ to: '0x1111111111111111111111111111111111111111' });
  });

  // Coin held for review whose sender nobody can tell names the addresses its transaction shows, each with its roles
  // and what its screening found, and whether the transaction held more smart accounts than Quasar screens
  it('reads the coin an invoice holds for review with the addresses of its transaction', async () => {
    const arrival = {
      id: 'evt_arr_1',
      chainId: 'eip155:84532',
      address: '0x4444444444444444444444444444444444444444',
      amount: '1000000000000000',
      blockNumber: '100',
      txHash: '0xfeed',
      at: '2026-12-09T00:00:00.000Z',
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
      held: true as const,
    };
    fetchMock.mockResolvedValueOnce(json({ ...INVOICE, status: 'needs_review', unverifiedArrivals: [arrival] }));

    const invoice = await quasar.payments.getInvoice('inv_1');
    expect(invoice.unverifiedArrivals).toEqual([arrival]);
    expectTypeOf<NonNullable<InvoiceDetails['unverifiedArrivals']>[number]>().toEqualTypeOf<{
      id?: string;
      chainId: string;
      address: string;
      amount: string | null;
      blockNumber: string;
      txHash: string | null;
      at: string;
      transactionAddresses?: {
        address: string;
        roles: ('tx_from' | 'tx_to' | 'tx_self' | 'user_operation')[];
        screening?: { status: string; reasons: string[]; coverage: string | null };
      }[];
      screeningIncomplete?: { accounts: number; limit: number };
      held?: true;
      excluded?: true;
      excludedAt?: string;
      dust?: true;
      otherAsset?: {
        assetId: string;
        symbol?: string;
        decimals?: number;
        quoted?: { assetId: string; symbol: string };
      };
    }>();
  });

  // A payment from more wallets than Quasar screens waits for a decision with no reason of a screening: only this tells why
  it('reads that not every wallet a payment came from was screened', async () => {
    const aml = {
      status: 'flagged',
      reasons: [],
      coverage: 'full',
      screeningIncomplete: { accounts: 6, limit: 5 },
    };
    fetchMock.mockResolvedValueOnce(json({ ...INVOICE, status: 'needs_review', aml }));

    const invoice = await quasar.payments.getInvoice('inv_1');
    expect(invoice.aml?.screeningIncomplete).toEqual({ accounts: 6, limit: 5 });
    expectTypeOf<InvoiceDetails['aml']>().toEqualTypeOf<{
      status: string;
      reasons: string[];
      coverage: string | null;
      screeningIncomplete?: { accounts: number; limit: number };
    } | null>();
  });

  // Accepting a mixed review can leave out held transfers whose transaction shows an address on a sanctions list
  it('accepts a payment while leaving out selected held arrivals', async () => {
    fetchMock.mockResolvedValueOnce(json({ ...INVOICE, status: 'paid' }));
    await quasar.payments.acceptPayment('inv_1', {
      reason: 'Leave out sanctioned arrival and accept buyer payment',
      reviewVersion: 'rv_seen',
      excludeArrivals: ['evt_sanctioned_1'],
    });
    expect(new URL(sent().url).pathname).toBe('/v1/payments/invoices/inv_1/accept');
    expect(await sent().body()).toEqual({
      reason: 'Leave out sanctioned arrival and accept buyer payment',
      reviewVersion: 'rv_seen',
      excludeArrivals: ['evt_sanctioned_1'],
    });
  });

  // Closing a short refund without sending the rest keeps status failed with failureReason amount_short_closed
  it('closes a short refund without sending the rest', async () => {
    const closed = {
      id: 'ref_1',
      object: 'refund' as const,
      invoiceId: 'inv_1',
      status: 'failed' as const,
      amount: '50.00',
      currency: 'EUR',
      mode: 'fiat_value' as const,
      cryptoAmount: '50000000',
      assetId: 'eip155:8453/erc20:0xusdc',
      chainId: 'eip155:8453',
      to: '0x1111111111111111111111111111111111111111',
      txHash: '0xdead',
      from: '0x2222222222222222222222222222222222222222',
      reason: 'Partial refund',
      failureReason: 'amount_short_closed',
      deliveredCryptoAmount: '30000000',
      deliveredAmount: '30.00',
      creditNoteNumber: 'CN-2026-12',
      unmatchedTransfer: null,
      createdAt: '2026-12-10T00:00:00.000Z',
      confirmedAt: null,
    };
    fetchMock.mockResolvedValueOnce(json(closed));
    const refund = await quasar.payments.closeShortRefund('ref/1');
    expect(refund).toEqual(closed);
    expect(sent().method).toBe('POST');
    expect(new URL(sent().url).pathname).toBe('/v1/payments/refunds/ref%2F1/close-short');
    expect(await sent().body()).toEqual({});
    expectTypeOf(refund.deliveredCryptoAmount).toEqualTypeOf<string | undefined>();
    expectTypeOf(refund.deliveredAmount).toEqualTypeOf<string | undefined>();
  });

  // A payment that is less than the invoice asks is accepted with its shortfall, said in so many words, and with the
  // review it was checked on: accepting decides on the transfers currently on review
  it('accepts a payment with its shortfall and the review read', async () => {
    fetchMock.mockResolvedValueOnce(json(INVOICE));
    await quasar.payments.acceptPayment('inv_1', {
      reason: 'The buyer paid by card for the rest',
      reviewVersion: 'rv_seen',
      acceptShortfall: true,
    });
    expect(await sent().body()).toEqual({
      reason: 'The buyer paid by card for the rest',
      reviewVersion: 'rv_seen',
      acceptShortfall: true,
    });
  });

  // A refund of the overpaid excess sends it back alone and takes no amount
  it('asks for a refund of the overpaid excess', async () => {
    fetchMock.mockResolvedValueOnce(json({ refund: { id: 'ref_1', mode: 'excess' }, instructions: {} }, 201));
    await quasar.payments.refund('inv_1', { mode: 'excess', to: '0x1111111111111111111111111111111111111111' });
    expect(await sent().body()).toEqual({ mode: 'excess', to: '0x1111111111111111111111111111111111111111' });
  });

  it('acts on an invoice: cancel, accept the payment, correct, a new payment link and its ledger with the chain check', async () => {
    fetchMock.mockImplementation(async () => json(INVOICE));
    await quasar.payments.cancelInvoice('inv_1', { reason: 'Duplicate order' });
    await quasar.payments.acceptPayment('inv_1', { reason: 'Checked the sender', reviewVersion: 'rv_seen' });
    await quasar.payments.correctInvoice('inv_1', { buyer: { name: 'Acme Labs GmbH', country: 'DE' } });
    await quasar.payments.replacePayLink('inv_1');
    await quasar.payments.getEvents('inv_1', { verify: true });
    // A ledger comes a page at a time: every payment page a buyer opens locks a quote
    await quasar.payments.getEvents('inv_1', { limit: 50, cursor: 'cur_1' });

    const calls = await Promise.all(
      [0, 1, 2, 3, 4, 5].map(async (n) => {
        const request = sent(n);
        return [request.method, new URL(request.url).pathname + new URL(request.url).search, await request.body()];
      }),
    );
    expect(calls).toEqual([
      ['POST', '/v1/payments/invoices/inv_1/cancel', { reason: 'Duplicate order' }],
      ['POST', '/v1/payments/invoices/inv_1/accept', { reason: 'Checked the sender', reviewVersion: 'rv_seen' }],
      ['POST', '/v1/payments/invoices/inv_1/correct', { buyer: { name: 'Acme Labs GmbH', country: 'DE' } }],
      ['POST', '/v1/payments/invoices/inv_1/checkout', {}],
      ['GET', '/v1/payments/invoices/inv_1/events?verify=true', undefined],
      ['GET', '/v1/payments/invoices/inv_1/events?limit=50&cursor=cur_1', undefined],
    ]);
  });

  it('refunds: asks for one, reads it and submits its transaction', async () => {
    fetchMock
      .mockResolvedValueOnce(json({ refund: { id: 'ref_1', status: 'requested' }, instructions: { to: '0x1' } }, 201))
      .mockResolvedValueOnce(json({ id: 'ref_1', status: 'requested' }))
      .mockResolvedValueOnce(json({ id: 'ref_1', status: 'submitted' }, 202));

    const { refund } = await quasar.payments.refund('inv_1', { amount: '10.00', reason: 'Partial refund' });
    await quasar.payments.getRefund(refund.id);
    await quasar.payments.submitRefund(refund.id, { txHash: '0xfeed', from: '0x2' });

    expect([sent(0).url, sent(1).url, sent(2).url].map((u) => new URL(u).pathname)).toEqual([
      '/v1/payments/invoices/inv_1/refunds',
      '/v1/payments/refunds/ref_1',
      '/v1/payments/refunds/ref_1/submit',
    ]);
    expect(await sent(0).body()).toEqual({ amount: '10.00', reason: 'Partial refund' });
    expect(await sent(2).body()).toEqual({ txHash: '0xfeed', from: '0x2' });

    // Fastify refuses an empty JSON body with 400 before any handler runs
    fetchMock.mockResolvedValueOnce(json({ id: 'ref_1', status: 'failed' }));
    await quasar.payments.withdrawRefund(refund.id);
    expect(await sent(3).body()).toEqual({});
  });

  // An invoice address pays the gas of a refund in the coin from what it holds: the refund sends at most what is left
  // after that gas, and says what the fee took
  it('previews and asks for a refund in the coin that sends at most what its sender can', async () => {
    fetchMock
      .mockResolvedValueOnce(
        json({ amount: '175.49', cryptoAmount: '583327228261572', networkFee: '231000', exactPossible: true }),
      )
      .mockResolvedValueOnce(
        json(
          { refund: { id: 'ref_1', status: 'requested', cryptoAmount: '583327228261572', networkFee: '231000' } },
          201,
        ),
      );
    const params = { mode: 'exact_received' as const, sendAtMost: '583327228261572' };
    const preview = await quasar.payments.previewRefund('inv_1', params);
    const { refund } = await quasar.payments.refund('inv_1', params);
    expect(await sent(0).body()).toEqual(params);
    expect(await sent(1).body()).toEqual(params);
    const fees: (string | null | undefined)[] = [preview.networkFee, refund.networkFee];
    expect(fees).toEqual(['231000', '231000']);
  });

  // A transfer held for its sender goes back from the invoice address that got it, which pays the gas from it too
  it('asks for the refund of a held transfer in the coin with the most its sender can send', async () => {
    fetchMock.mockResolvedValueOnce(
      json(
        {
          refund: { id: 'ref_2', unmatchedTransfer: 'ut_1', cryptoAmount: '583327228261572', networkFee: '231000' },
          instructions: {},
        },
        201,
      ),
    );
    const { refund } = await quasar.payments.refundUnmatchedTransfer('ut_1', { sendAtMost: '583327228261572' });
    expect(await sent(0).body()).toEqual({ sendAtMost: '583327228261572' });
    expect(refund.networkFee).toBe('231000');
  });

  // The app's own list, or a special measure, names the address a refund would go to: Quasar asks the merchant, and
  // sends the refund there once they confirm every reason it named
  it('asks again for a refused refund with the reasons its refusal names', async () => {
    const started = () => json({ refund: { id: 'ref_3', status: 'requested' }, instructions: {} }, 201);
    fetchMock
      .mockResolvedValueOnce(
        json(
          {
            error: {
              code: 'refund_destination_required',
              message: 'The refund address is on the list of addresses the app takes no money from',
              reason: 'merchant_list',
              destination: '0x00000000000000000000000000000000000000b1',
              reasons: ['merchant:listed'],
              measures: [],
              listedAt: '2026-12-01T09:00:00.000Z',
            },
          },
          409,
        ),
      )
      .mockResolvedValueOnce(json({ amount: '49.00', exactPossible: true }))
      .mockResolvedValueOnce(started())
      .mockResolvedValueOnce(started());
    const refused = await quasar.payments.refund('inv_1').catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(QuasarSDKError);
    const { code, details } = refused as QuasarSDKError;
    expect([code, details?.reason]).toEqual(['refund_destination_required', 'merchant_list']);

    const confirmed: RefundParams = { confirmReasons: details?.reasons as string[] };
    await quasar.payments.previewRefund('inv_1', confirmed);
    await quasar.payments.refund('inv_1', confirmed);
    await quasar.payments.refundUnmatchedTransfer('ut_1', confirmed);
    for (const call of [1, 2, 3]) expect(await sent(call).body()).toEqual({ confirmReasons: ['merchant:listed'] });
  });

  it('downloads documents byte for byte, with their type and file name', async () => {
    const pdf = new Uint8Array([0x25, 0x50, 0x44, 0x46]);
    fetchMock
      .mockResolvedValueOnce(
        new Response(pdf, {
          headers: {
            'content-type': 'application/pdf',
            'content-disposition': 'attachment; filename="RCPT-2026-3.pdf"',
          },
        }),
      )
      .mockResolvedValueOnce(new Response('<Invoice/>', { headers: { 'content-type': 'application/xml' } }))
      .mockResolvedValueOnce(new Response(pdf, { headers: { 'content-type': 'application/pdf' } }));

    const receipt = await quasar.payments.getDocument('inv_1', 'receipt');
    expect(receipt).toEqual({ bytes: pdf, contentType: 'application/pdf', filename: 'RCPT-2026-3.pdf' });
    const ubl = await quasar.payments.getDocument('inv_1', 'invoice.xml');
    expect(new TextDecoder().decode(ubl.bytes)).toBe('<Invoice/>');
    expect(ubl.filename).toBeNull();
    await quasar.payments.getCreditNote('inv_1', 'ref_1', 'ubl');

    expect([sent(0).url, sent(1).url, sent(2).url].map((u) => new URL(u).pathname)).toEqual([
      '/v1/payments/invoices/inv_1/documents/receipt',
      '/v1/payments/invoices/inv_1/documents/invoice.xml',
      '/v1/payments/invoices/inv_1/documents/credit-note/ref_1.xml',
    ]);
  });

  it('rejects dot and empty path segments and unknown document kinds before sending requests', async () => {
    await expect(quasar.payments.getDocument('inv_1', '../../../../engine/pulsar/history' as never)).rejects.toThrow();
    await expect(quasar.payments.getDocument('inv_1', '..' as never)).rejects.toThrow();
    await expect(quasar.payments.listInvoiceRefunds('..')).rejects.toThrow();
    await expect(quasar.payments.getInvoice('.')).rejects.toThrow();
    await expect(quasar.payments.getInvoice('')).rejects.toThrow();
    await expect(quasar.payments.getCreditNote('inv_1', '..')).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('prices an amount in a method and lists the active methods', async () => {
    fetchMock
      .mockResolvedValueOnce(json({ object: 'quote', cryptoAmount: '49000000' }))
      .mockResolvedValueOnce(json({ object: 'list', data: [{ id: 'ap_1', object: 'payment_method' }] }));
    const quote = await quasar.payments.quote({ amount: '49.00', currency: 'USD', methodId: 'ap_1' });
    expect(quote.cryptoAmount).toBe('49000000');
    const methods = await quasar.payments.listMethods();
    expect(methods.data[0].id).toBe('ap_1');
    expect(await sent(0).body()).toEqual({ amount: '49.00', currency: 'USD', methodId: 'ap_1' });
    expect(new URL(sent(1).url).pathname).toBe('/v1/payments/methods');
  });

  it('turns a refusal of the payments API into an error with its code and the fields at fault', async () => {
    fetchMock.mockResolvedValueOnce(
      json(
        {
          error: {
            code: 'invalid_request',
            message: 'The request is invalid',
            issues: [{ path: 'buyer.country', message: 'Must be an ISO 3166-1 alpha-2 country code' }],
          },
        },
        400,
      ),
    );
    const error = await quasar.payments
      .createInvoice({ amount: '10.00', buyer: { country: 'Germany' } })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(QuasarSDKError);
    expect(error).toMatchObject({
      status: 400,
      code: 'invalid_request',
      message: '[Quasar SDK] Request Failed (400): The request is invalid',
      issues: [{ path: 'buyer.country', message: 'Must be an ISO 3166-1 alpha-2 country code' }],
    });
  });

  it("reads the engine's own refusals, such as the rate limit, by their message", async () => {
    fetchMock.mockImplementation(async () => json({ statusCode: 429, message: 'Too Many Requests' }, 429));
    const error = await quasar.payments.listMethods().catch((e: unknown) => e);
    expect(error).toMatchObject({ status: 429, message: '[Quasar SDK] Request Failed (429): Too Many Requests' });
  });

  it('reads why the engine refused the key or the app, not the status text of its NestJS body', async () => {
    fetchMock.mockResolvedValueOnce(
      json({ statusCode: 403, error: 'Forbidden', message: 'App is being deleted' }, 403),
    );
    const deleting = await quasar.payments.listMethods().catch((e: unknown) => e);
    expect(deleting).toMatchObject({ status: 403, message: '[Quasar SDK] Request Failed (403): App is being deleted' });
    fetchMock.mockResolvedValueOnce(json({ statusCode: 401, error: 'Unauthorized', message: 'Invalid API Key' }, 401));
    const unknown = await quasar.payments.listMethods().catch((e: unknown) => e);
    expect(unknown).toMatchObject({ status: 401, message: '[Quasar SDK] Request Failed (401): Invalid API Key' });
  });

  it('keeps the code of a refusal the engine names at the top of its body, and blames no key for it', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const explanation = 'Data processing is not set up for this organization.';
    fetchMock.mockResolvedValueOnce(
      json({ error: `Forbidden: ${explanation}`, message: explanation, code: 'data_processing_required' }, 403),
    );
    const error = await quasar.payments.listMethods().catch((e: unknown) => e);
    expect(error).toMatchObject({ status: 403, code: 'data_processing_required' });
    expect((error as Error).message).toContain(explanation);
    expect(consoleError).not.toHaveBeenCalled();
    consoleError.mockRestore();
  });

  it('preserves extra refusal fields (reason, hours, retryAfterSeconds) on flat 429 node_daily_limit JSON responses', async () => {
    const msg = 'No more requests can be accepted for the rest of the day (UTC): try again in 2 h.';
    // Flat NestJS body with string `error`
    fetchMock.mockImplementation(async () =>
      json(
        {
          statusCode: 429,
          error: 'Too Many Requests',
          code: 'node_daily_limit',
          reason: 'node_daily_limit',
          hours: 2,
          retryAfterSeconds: 7200,
          message: msg,
        },
        429,
      ),
    );
    const withErrorStr = await quasar.payments.listMethods().catch((e: unknown) => e);
    expect(withErrorStr).toBeInstanceOf(QuasarSDKError);
    expect(withErrorStr).toMatchObject({
      status: 429,
      code: 'node_daily_limit',
      message: `[Quasar SDK] Request Failed (429): ${msg}`,
      details: { reason: 'node_daily_limit', hours: 2, retryAfterSeconds: 7200 },
    });

    // Flat EngineGuard body without `error` field
    fetchMock.mockImplementation(async () =>
      json(
        {
          code: 'node_daily_limit',
          reason: 'node_daily_limit',
          hours: 3,
          retryAfterSeconds: 10800,
          message: msg,
        },
        429,
      ),
    );
    const withoutErrorStr = await quasar.payments.listMethods().catch((e: unknown) => e);
    expect(withoutErrorStr).toBeInstanceOf(QuasarSDKError);
    expect(withoutErrorStr).toMatchObject({
      status: 429,
      code: 'node_daily_limit',
      message: `[Quasar SDK] Request Failed (429): ${msg}`,
      details: { reason: 'node_daily_limit', hours: 3, retryAfterSeconds: 10800 },
    });
  });

  it('reads the refusal of a document download too, and the details a refusal adds', async () => {
    fetchMock.mockResolvedValueOnce(
      json({ error: { code: 'document_not_found', message: 'There is no receipt document', retryAfter: 5 } }, 404),
    );
    const error = await quasar.payments.getDocument('inv_1', 'receipt').catch((e: unknown) => e);
    expect(error).toMatchObject({ status: 404, code: 'document_not_found', details: { retryAfter: 5 } });
  });

  // The pins come from the merchant's own configuration and travel in the fragment, which no server receives: a swap
  // in Quasar's database cannot change them
  describe('payoutAddresses', () => {
    const EVM = '0x52908400098527886E0F7030069857D2E4169EE7';
    const SOL = '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU';
    const pinned =
      'https://app.example/pay/tok_1#payout=0x52908400098527886E0F7030069857D2E4169EE7,7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU';

    it('pins the merchant addresses in every payment link it returns', async () => {
      const client = new Quasar({
        secretKey: 'sk_test_1',
        baseUrl: 'https://quasar.example',
        payoutAddresses: [EVM, SOL, EVM],
      });
      const checkout = { invoice: INVOICE, checkoutToken: 'tok_1', payUrl: INVOICE.payUrl };
      fetchMock
        .mockResolvedValueOnce(json(checkout, 201))
        .mockResolvedValueOnce(json(INVOICE))
        .mockResolvedValueOnce(
          json({ object: 'list', data: [INVOICE, { ...INVOICE, payUrl: null }], nextCursor: null }),
        )
        .mockResolvedValueOnce(json({ ...checkout, replaced: { ...INVOICE, id: 'inv_0' } }))
        .mockResolvedValueOnce(json(checkout))
        .mockResolvedValueOnce(json(INVOICE))
        .mockResolvedValueOnce(json(INVOICE));

      const created = await client.payments.createInvoice({ amount: '10.00', currency: 'EUR' });
      expect([created.payUrl, created.invoice.payUrl]).toEqual([pinned, pinned]);
      expect((await client.payments.getInvoice('inv_1')).payUrl).toBe(pinned);
      expect((await client.payments.listInvoices()).data.map((invoice) => invoice.payUrl)).toEqual([pinned, null]);
      const corrected = await client.payments.correctInvoice('inv_0', { reason: 'Wrong name' } as never);
      expect([corrected.payUrl, corrected.invoice.payUrl, corrected.replaced.payUrl]).toEqual([pinned, pinned, pinned]);
      expect((await client.payments.replacePayLink('inv_1')).payUrl).toBe(pinned);
      expect((await client.payments.cancelInvoice('inv_1')).payUrl).toBe(pinned);
      expect(
        (await client.payments.acceptPayment('inv_1', { reason: 'Paid by phone', reviewVersion: 'rv_1' })).payUrl,
      ).toBe(pinned);
    });

    it('leaves the links as they are without pins', async () => {
      fetchMock.mockResolvedValueOnce(json(INVOICE));
      expect((await quasar.payments.getInvoice('inv_1')).payUrl).toBe(INVOICE.payUrl);
    });

    it('refuses a pin that is neither an EVM nor a Solana address', () => {
      expect(() => new Quasar({ secretKey: 'sk_test_1', payoutAddresses: [EVM, 'merchant.eth'] })).toThrow(
        'payoutAddresses: "merchant.eth" is neither an EVM nor a Solana address',
      );
    });

    it('deduplicates EVM payout addresses case-insensitively while keeping Solana case-sensitive', async () => {
      const client = new Quasar({
        secretKey: 'sk_test_1',
        baseUrl: 'https://quasar.example',
        payoutAddresses: [EVM, EVM.toLowerCase(), SOL],
      });
      fetchMock.mockResolvedValueOnce(json(INVOICE));
      expect((await client.payments.getInvoice('inv_1')).payUrl).toBe(pinned);
    });

    it('drops non-http(s) payUrl values instead of returning or appending #payout=', async () => {
      const client = new Quasar({
        secretKey: 'sk_test_1',
        baseUrl: 'https://quasar.example',
        payoutAddresses: [EVM],
      });
      for (const unsafe of [
        `ethereum:${EVM}@8453?value=1000000`,
        `solana:${SOL}?amount=1`,
        'javascript:alert(1)',
        'data:text/html,hi',
        '//evil.example/pay/tok',
      ]) {
        fetchMock.mockResolvedValueOnce(json({ ...INVOICE, payUrl: unsafe }));
        expect((await client.payments.getInvoice('inv_1')).payUrl).toBeNull();
        fetchMock.mockResolvedValueOnce(json({ ...INVOICE, payUrl: unsafe }));
        expect((await quasar.payments.getInvoice('inv_1')).payUrl).toBeNull();
      }
    });
  });

  it('rejects non-string, empty, and dot path segments in PaymentsModule methods', async () => {
    for (const bad of ['', '.', '..', null, undefined, 123] as unknown as string[]) {
      await expect(quasar.payments.getInvoice(bad)).rejects.toThrow(/Invalid path segment/);
    }
  });

  // Quasar answers `invalid_request` to an invoice of an app in any other currency
  it('names the currencies an app can invoice in', () => {
    expectTypeOf<PaymentsCurrency>().toEqualTypeOf<'USD' | 'EUR'>();
  });

  it('sanitizes path traversal segments and separators in Content-Disposition filenames', async () => {
    const file = (disposition: string) =>
      new Response(new Uint8Array([1, 2, 3]), {
        status: 200,
        headers: { 'content-type': 'application/pdf', 'content-disposition': disposition },
      });

    fetchMock
      .mockResolvedValueOnce(file('attachment; filename="../../etc/passwd"'))
      .mockResolvedValueOnce(file('attachment; filename="sub\\..\\invoice-1.pdf"'))
      .mockResolvedValueOnce(file('attachment; filename=".."'))
      .mockResolvedValueOnce(file('attachment; filename="../.."'))
      .mockResolvedValueOnce(file('attachment; filename="dir/"'))
      .mockResolvedValueOnce(file('attachment; filename="inv\t-1.pdf"'));

    expect((await quasar.payments.getDocument('inv_1', 'invoice')).filename).toBe('passwd');
    expect((await quasar.payments.getDocument('inv_1', 'invoice')).filename).toBe('invoice-1.pdf');
    expect((await quasar.payments.getDocument('inv_1', 'invoice')).filename).toBeNull();
    expect((await quasar.payments.getDocument('inv_1', 'invoice')).filename).toBeNull();
    expect((await quasar.payments.getDocument('inv_1', 'invoice')).filename).toBeNull();
    expect((await quasar.payments.getDocument('inv_1', 'invoice')).filename).toBe('inv-1.pdf');
  });

  // Quasar reads `Idempotency-Key` when it issues an invoice and when it opens a refund of one. A key taken for another
  // call would promise a retry that does nothing, while a second new link leaves the one just sent to the buyer dead
  it('takes an idempotency key only where Quasar reads one', async () => {
    const checkout = { invoice: INVOICE, checkoutToken: 'tok_1', payUrl: INVOICE.payUrl };
    fetchMock
      .mockResolvedValueOnce(json({ ...checkout, replaced: { ...INVOICE, id: 'inv_0' } }))
      .mockResolvedValueOnce(json(checkout))
      .mockResolvedValueOnce(json({ refund: { id: 'rf_1' }, instructions: {} }))
      .mockResolvedValueOnce(json({ refund: { id: 'rf_2' }, instructions: {} }));
    type Loose = Record<string, (...args: unknown[]) => Promise<unknown>>;
    const calls = quasar.payments as unknown as Loose;

    await calls.correctInvoice('inv_0', { reason: 'Typo' }, { idempotencyKey: 'corr_1' });
    await calls.replacePayLink('inv_1', { idempotencyKey: 'link_1' });
    await calls.refundUnmatchedTransfer('ut_1', {}, { idempotencyKey: 'ut_ref_1' });
    await calls.refund('inv_1', {}, { idempotencyKey: 'ref_1' });

    expect([0, 1, 2, 3].map((call) => sent(call).header('idempotency-key'))).toEqual([null, null, null, 'ref_1']);
    expectTypeOf(quasar.payments.correctInvoice).parameters.toEqualTypeOf<[string, CorrectInvoiceParams]>();
    expectTypeOf(quasar.payments.replacePayLink).parameters.toEqualTypeOf<[string]>();
    expectTypeOf(quasar.payments.refundUnmatchedTransfer).parameters.toEqualTypeOf<
      [string, Pick<RefundParams, 'to' | 'confirmReasons' | 'sendAtMost'>?]
    >();
  });
});
