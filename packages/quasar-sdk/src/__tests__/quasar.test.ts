import { createServer, type RequestListener } from 'node:http';
import type { AddressInfo } from 'node:net';
import { runInNewContext } from 'node:vm';

import { createFetchError } from 'ofetch';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { checkoutApi } from '../checkout/api';
import { QuasarClient } from '../core/client';
import { pulsarSyncHashEndpoint, Quasar, QuasarSDKError } from '../index';
import { TransactionStatus, TransactionTracker } from '../pulsar';
import { preFlightTxCheck } from '../react';

describe('Quasar SDK', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('instantiates Quasar client with secret key and default configuration', () => {
    const quasar = new Quasar({ secretKey: 'sk_live_test123456' });
    expect(quasar).toBeDefined();
    expect(quasar.pulsar).toBeDefined();
    expect(typeof quasar.pulsar.syncCreate).toBe('function');
    expect(typeof quasar.pulsar.getHistory).toBe('function');
  });

  it('throws error when instantiated without a secret key', () => {
    expect(() => new Quasar({ secretKey: '' })).toThrowError('[Quasar SDK] Missing API Key');
  });

  it('loads the root entry point without @tuwaio/siwx-react', async () => {
    vi.resetModules();
    vi.doMock('@tuwaio/siwx-react', () => {
      throw new Error('@tuwaio/siwx-react must not be imported by the root entry point');
    });
    try {
      const root = await import('../index');
      expect(typeof root.Quasar).toBe('function');
      expect('preFlightTxCheck' in root).toBe(false);
    } finally {
      vi.doUnmock('@tuwaio/siwx-react');
      vi.resetModules();
    }
  });

  it('loads the root entry point without zustand, which only the checkout needs', async () => {
    vi.resetModules();
    vi.doMock('zustand/vanilla', () => {
      throw new Error('zustand must not be imported by the root entry point');
    });
    try {
      const root = await import('../index');
      expect(typeof root.Quasar).toBe('function');
      expect('createCheckoutStore' in root).toBe(false);
    } finally {
      vi.doUnmock('zustand/vanilla');
      vi.resetModules();
    }
  });

  it('correctly re-exports TransactionTracker and TransactionStatus enums', () => {
    expect(TransactionTracker.ERC4337).toBe('erc4337');
    expect(TransactionTracker.Ethereum).toBe('ethereum');
    expect(TransactionTracker.Safe).toBe('safe');
    expect(TransactionTracker.Solana).toBe('solana');

    expect(TransactionStatus.Success).toBe('Success');
    expect(TransactionStatus.Failed).toBe('Failed');
    expect(TransactionStatus.Replaced).toBe('Replaced');
  });

  describe('preFlightTxCheck', () => {
    it('throws error when no SIWX session exists in store', async () => {
      const { useSiwxSessionStore } = await import('@tuwaio/siwx-react');
      useSiwxSessionStore.setState({
        session: null,
        status: 'idle',
      });

      await expect(preFlightTxCheck('https://api.tuwa.io')).rejects.toThrowError(
        '[QuasarSDK] No SIWX Session found. User must be signed in.',
      );
    });

    it('reports the status when the API health check answers with a non-2xx status', async () => {
      const { useSiwxSessionStore } = await import('@tuwaio/siwx-react');
      useSiwxSessionStore.setState({
        session: {
          address: 'eip155:1:0x1234567890123456789012345678901234567890',
          chainId: 'eip155:1',
          domain: 'app.tuwa.io',
          issuedAt: new Date().toISOString(),
        },
        status: 'authenticated',
      });

      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
        ok: false,
        status: 503,
      } as Response);

      await expect(preFlightTxCheck('https://api.tuwa.io')).rejects.toThrowError(
        '[QuasarSDK] API Health check failed with status: 503',
      );

      expect(fetchSpy).toHaveBeenCalledWith('https://api.tuwa.io/v1/engine/monitoring/health', expect.anything());
    });

    it('reports an unreachable API when the request fails, with the network error as cause', async () => {
      const { useSiwxSessionStore } = await import('@tuwaio/siwx-react');
      useSiwxSessionStore.setState({
        session: {
          address: 'eip155:1:0x1234567890123456789012345678901234567890',
          chainId: 'eip155:1',
          domain: 'app.tuwa.io',
          issuedAt: new Date().toISOString(),
        },
        status: 'authenticated',
      });

      const networkError = new TypeError('fetch failed');
      vi.spyOn(globalThis, 'fetch').mockRejectedValue(networkError);

      const error = await preFlightTxCheck('https://api.tuwa.io/').catch((e: unknown) => e);
      // Pulsar awaits this before it asks the wallet: a Quasar that hangs must not hold the prompt back
      expect((vi.mocked(globalThis.fetch).mock.calls.at(-1)?.[1] as RequestInit).signal).toBeInstanceOf(AbortSignal);
      expect(error).toBeInstanceOf(Error);
      expect((error as Error).message).toBe('[QuasarSDK] Quasar Cloud Engine is currently unreachable.');
      expect((error as Error).cause).toBe(networkError);
      expect(globalThis.fetch).toHaveBeenCalledWith(
        'https://api.tuwa.io/v1/engine/monitoring/health',
        expect.anything(),
      );
    });

    it('resolves successfully when SIWX session is valid and API health check returns 200', async () => {
      const { useSiwxSessionStore } = await import('@tuwaio/siwx-react');
      useSiwxSessionStore.setState({
        session: {
          address: 'eip155:1:0x1234567890123456789012345678901234567890',
          chainId: 'eip155:1',
          domain: 'app.tuwa.io',
          issuedAt: new Date().toISOString(),
        },
        status: 'authenticated',
      });

      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ status: 'ok' }),
      } as Response);

      await expect(preFlightTxCheck('https://api.tuwa.io')).resolves.toBeUndefined();
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });
  });

  // The client talks to the address of `baseUrl` alone. One that redirects is not the address of the API: `http://` where
  // `https://` is meant, or a page to sign in before a node of one's own
  describe('an address that sends the call elsewhere', () => {
    const listen = async (listener: RequestListener) => {
      const server = createServer(listener);
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      return { server, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
    };
    const calls: [string, (quasar: Quasar) => Promise<unknown>][] = [
      ['a read', (quasar) => quasar.payments.getInvoice('inv_1')],
      ['a change', (quasar) => quasar.payments.cancelInvoice('inv_1')],
      ['a download', (quasar) => quasar.payments.getDocument('inv_1', 'invoice')],
    ];
    const statuses = [301, 302, 303, 307, 308];
    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it.each(calls.flatMap(([name, call]) => statuses.map((status) => [name, status, call] as const)))(
      'is the end of the call: %s, %i',
      async (_name, status, call) => {
        const elsewhere = vi.fn<RequestListener>((_request, response) => {
          response.writeHead(200, { 'content-type': 'application/json' }).end('{"id":"inv_1"}');
        });
        const other = await listen(elsewhere);
        const first = await listen((_request, response) =>
          response.writeHead(status, { location: `${other.url}/login` }).end(),
        );

        const error = await call(new Quasar({ secretKey: 'sk_test_1', baseUrl: first.url })).catch((e: unknown) => e);
        first.server.close();
        other.server.close();

        expect(elsewhere).not.toHaveBeenCalled();
        expect(error).toBeInstanceOf(QuasarSDKError);
        expect(error).toMatchObject({ status, message: expect.stringMatching(/redirect.*baseUrl/) });
      },
    );

    // Workers know no `redirect: 'error'`, and a browser hides the answer it did not follow
    it.each([
      ['a worker', () => new Response(null, { status: 302, headers: { location: 'https://login.example.com' } }), 302],
      ['a browser', () => Object.defineProperty(Response.error(), 'type', { value: 'opaqueredirect' }), undefined],
    ])('is the end of the call in %s too', async (_name, answer, status) => {
      const fetch = vi.fn(async (_url: unknown, init?: RequestInit) => {
        if (init?.redirect === 'error')
          throw new TypeError('Invalid redirect value, must be one of "follow" or "manual"');
        return answer();
      });
      vi.stubGlobal('fetch', fetch);
      const quasar = new Quasar({ secretKey: 'sk_test_1', baseUrl: 'https://quasar.example.com' });

      await expect(quasar.payments.getInvoice('inv_1')).rejects.toMatchObject({
        status,
        message: expect.stringMatching(/redirect.*baseUrl/),
      });
      expect(fetch).toHaveBeenCalledTimes(1);
    });

    it('cannot be followed by an option of the caller, whose own hook still runs', async () => {
      const first = await listen((_request, response) => response.writeHead(200).end('{}'));
      const elsewhere = await listen((_request, response) => response.writeHead(302, { location: first.url }).end());
      const onResponse = vi.fn();
      const client = (baseUrl: string) => new QuasarClient({ secretKey: 'sk_test_1', baseUrl });

      await client(first.url).request('/v1/anything', { onResponse });
      expect(onResponse).toHaveBeenCalledTimes(1);
      await expect(client(elsewhere.url).request('/v1/anything', { redirect: 'follow', onResponse })).rejects.toThrow(
        /redirect/,
      );
      first.server.close();
      elsewhere.server.close();
    });
  });

  // The repeated request of a read had no time limit of its own: during a deploy of Quasar a shop's server waited for ever
  describe('the timeout of a call', { timeout: 20_000 }, () => {
    const against = async (
      listener: RequestListener,
      call: (quasar: Quasar, server: { baseUrl: string }) => Promise<unknown>,
    ) => {
      const server = createServer(listener);
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      const { port } = server.address() as AddressInfo;
      const baseUrl = `http://127.0.0.1:${port}`;
      const quasar = new Quasar({ secretKey: 'sk_test_1', baseUrl, timeout: 1_000 });
      const outcome = call(quasar, { baseUrl }).then(
        () => 'answered',
        (error: unknown) => error,
      );
      // Far more than the call has, as a busy machine takes seconds for its two requests
      let bell: ReturnType<typeof setTimeout> | undefined;
      const waited = new Promise((resolve) => (bell = setTimeout(() => resolve('still waiting'), 10_000)));
      const ended = await Promise.race([outcome, waited]);
      clearTimeout(bell);
      server.closeAllConnections();
      server.close();
      return ended;
    };

    it.each([
      ['an invoice', (quasar: Quasar) => quasar.payments.getInvoice('inv_1')],
      ['a document', (quasar: Quasar) => quasar.payments.getDocument('inv_1', 'invoice')],
    ])('holds for %s asked for again after a 503', async (_name, call) => {
      let requests = 0;
      const ended = await against((_request, response) => {
        requests += 1;
        if (requests === 1) response.writeHead(503).end();
      }, call);
      expect(ended).toBeInstanceOf(QuasarSDKError);
      expect(requests).toBe(2);
    });

    it('holds for an answer that stops after its headers', async () => {
      const ended = await against(
        (_request, response) => {
          response.writeHead(200, { 'content-type': 'application/json' });
          response.write('{"id":');
        },
        (quasar) => quasar.payments.getInvoice('inv_1'),
      );
      expect(ended).toBeInstanceOf(QuasarSDKError);
    });

    // The same for the payment page: its calls take up to 45 seconds, a relay up to 90
    it('holds for a call of the checkout', async () => {
      const spans: number[] = [];
      vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
        spans.push(ms);
        const ended = new AbortController();
        setTimeout(() => ended.abort(new DOMException('The operation timed out', 'TimeoutError')), 1_000);
        return ended.signal;
      });
      let requests = 0;
      const ended = await against(
        (_request, response) => {
          requests += 1;
          if (requests === 1) response.writeHead(503).end();
        },
        (_quasar, { baseUrl }) => checkoutApi('tok_1', baseUrl).view(),
      );
      expect(ended).toBeInstanceOf(QuasarSDKError);
      expect({ requests, spans }).toEqual({ requests: 2, spans: [45_000] });
    });
  });

  // A proxy that wakes before Quasar has no routes yet and answers 404 to every address: a shop's server took it for an
  // invoice that does not exist. The same proxy answers 502 a moment later, and that was asked for again
  describe('a 404 that names no code, of a proxy before Quasar', () => {
    const json = (status: number, body: unknown) =>
      new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    const ofProxy = () =>
      new Response('404 page not found', { status: 404, headers: { 'content-type': 'text/plain' } });
    const ofQuasar = (code: string) => json(404, { error: { code, message: 'There is none' } });
    const answering = (...answers: (() => Response)[]) => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch');
      for (const answer of answers) fetchSpy.mockImplementationOnce(async () => answer());
      return fetchSpy.mockImplementation(async () => json(200, { id: 'asked once too often' }));
    };
    const quasar = new Quasar({ secretKey: 'sk_test_1', baseUrl: 'https://quasar.example' });
    const failure = (call: Promise<unknown>) =>
      call.then(
        () => 'answered',
        (error: QuasarSDKError) => ({ status: error.status, code: error.code }),
      );

    const READS: [read: string, call: () => Promise<unknown>, itsOwn: string][] = [
      ['an invoice', () => quasar.payments.getInvoice('inv_1'), 'invoice_not_found'],
      ['a document', () => quasar.payments.getDocument('inv_1', 'invoice'), 'document_not_found'],
      ['a payment page', () => checkoutApi('tok_1', 'https://quasar.example').view(), 'checkout_not_found'],
    ];
    it.each(READS)('has %s asked for once more, as a 502 has', async (_, call) => {
      for (const first of [ofProxy, () => new Response('Bad gateway', { status: 502 })]) {
        const fetchSpy = answering(first, () => json(200, { id: 'inv_1' }));
        await expect(call()).resolves.toBeTruthy();
        expect(fetchSpy).toHaveBeenCalledTimes(2);
        fetchSpy.mockRestore();
      }
    });

    it.each(READS)('is told of %s after the second one, without a code', async (_, call) => {
      for (const second of [
        ofProxy,
        () => json(404, { statusCode: 404, message: 'Cannot GET /', error: 'Not Found' }),
      ]) {
        const fetchSpy = answering(ofProxy, second);
        expect(await failure(call())).toEqual({ status: 404, code: undefined });
        expect(fetchSpy).toHaveBeenCalledTimes(2);
        fetchSpy.mockRestore();
      }
    });

    it.each(READS)(
      'is not the 404 of Quasar, which says at once that there is no such thing: %s',
      async (_, call, itsOwn) => {
        const fetchSpy = answering(() => ofQuasar(itsOwn));
        expect(await failure(call())).toEqual({ status: 404, code: itsOwn });
        expect(fetchSpy).toHaveBeenCalledTimes(1);
      },
    );

    // Half a second later nothing has changed for these, and a call past the limit of a minute counts once more
    it.each([
      ['a 429 of Quasar', () => json(429, { error: { code: 'rate_limited', message: 'Too many requests' } })],
      ['a 429 of a proxy', () => new Response('Too Many Requests', { status: 429, headers: { 'retry-after': '60' } })],
      ['a 409 of Quasar', () => json(409, { error: { code: 'conflict', message: 'It has changed' } })],
      ['a 409 that names no code', () => new Response('Conflict', { status: 409 })],
      ['a 408 that names a code', () => json(408, { statusCode: 408, code: 'too_slow', message: 'Too slow' })],
      ['a 403 of a proxy', () => new Response('Forbidden', { status: 403 })],
    ])('is no reason to ask again for %s', async (_, answer) => {
      const fetchSpy = answering(answer);
      expect(await failure(quasar.payments.getInvoice('inv_1'))).toMatchObject({ status: answer().status });
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });

    it.each([
      ['a 408', () => new Response('Request Timeout', { status: 408 })],
      ['a 425', () => new Response('Too Early', { status: 425 })],
      ['a 500 of Quasar', () => json(500, { statusCode: 500, code: 'internal_error', message: 'It failed' })],
      ['a 503 of Quasar', () => json(503, { statusCode: 503, code: 'temporarily_unavailable', message: 'Away' })],
      ['a 504', () => new Response('Gateway Timeout', { status: 504 })],
      ['a 522 of Cloudflare', () => new Response('error code: 522', { status: 522 })],
      [
        'no answer at all',
        () => {
          throw new TypeError('fetch failed');
        },
      ],
    ])('has a read asked for once more after %s, as the server was not ready', async (_, answer) => {
      const fetchSpy = answering(answer, () => json(200, { id: 'inv_1' }));
      await expect(quasar.payments.getInvoice('inv_1')).resolves.toMatchObject({ id: 'inv_1' });
      expect(fetchSpy).toHaveBeenCalledTimes(2);
    });

    it('takes the one repeat a read has, whatever came before it', async () => {
      const fetchSpy = answering(() => new Response('Bad gateway', { status: 502 }), ofProxy);
      expect(await failure(quasar.payments.getInvoice('inv_1'))).toEqual({ status: 404, code: undefined });
      expect(fetchSpy).toHaveBeenCalledTimes(2);
    });

    describe('of a proxy that wakes', { timeout: 20_000 }, () => {
      /** A server without routes for a while after its first request, and how often it was asked. */
      const wakesFor = async (ms: number, read: (baseUrl: string) => Promise<unknown>) => {
        let wokeAt = 0;
        let requests = 0;
        const server = createServer((_request, response) => {
          requests += 1;
          wokeAt ||= performance.now();
          const hasRoutes = performance.now() - wokeAt >= ms;
          response.writeHead(hasRoutes ? 200 : 404, { 'content-type': hasRoutes ? 'application/json' : 'text/plain' });
          response.end(hasRoutes ? '{"id":"inv_1"}' : '404 page not found\n');
        });
        await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
        try {
          const { port } = server.address() as AddressInfo;
          return { outcome: await failure(read(`http://127.0.0.1:${port}`)), requests };
        } finally {
          server.closeAllConnections();
          server.close();
        }
      };
      const FROM: [read: string, read: (baseUrl: string) => Promise<unknown>][] = [
        ['an invoice', (baseUrl) => new Quasar({ secretKey: 'sk_test_1', baseUrl }).payments.getInvoice('inv_1')],
        ['a payment page', (baseUrl) => checkoutApi('tok_1', baseUrl).view()],
      ];

      it.each(FROM)('comes no more once it has its routes: %s is read the second time', async (_, read) => {
        expect(await wakesFor(300, read)).toEqual({ outcome: 'answered', requests: 2 });
      });

      it.each(FROM)('is told as it is, where it takes longer than the pause: %s', async (_, read) => {
        expect(await wakesFor(30_000, read)).toEqual({ outcome: { status: 404, code: undefined }, requests: 2 });
      });
    });

    // Asked again at once, it met the same answer: the proxy needs a part of a second for its routes
    it('is asked for again after half a second, and never past the time of the call', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
      try {
        const fetchSpy = answering(ofProxy, () => json(200, { id: 'inv_1' }));
        const read = quasar.payments.getInvoice('inv_1');
        await vi.advanceTimersByTimeAsync(499);
        expect(fetchSpy).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(1);
        await expect(read).resolves.toMatchObject({ id: 'inv_1' });
        fetchSpy.mockRestore();

        const hurried = answering(ofProxy, ofProxy);
        const short = new Quasar({ secretKey: 'sk_test_1', baseUrl: 'https://quasar.example', timeout: 200 });
        const refused = failure(short.payments.getInvoice('inv_1'));
        await vi.advanceTimersByTimeAsync(200);
        expect(hurried).toHaveBeenCalledTimes(2);
        expect(await refused).toEqual({ status: 404, code: undefined });
      } finally {
        vi.useRealTimers();
      }
    });

    // The first call may have done its work behind the proxy: sent again, it issues a second invoice or refund
    it.each([
      ['an invoice is issued', () => quasar.payments.createInvoice({ currency: 'EUR', lineItems: [] })],
      ['a refund is asked for', () => quasar.payments.refund('inv_1', { mode: 'exact_received' })],
      ['a transaction is synced', () => quasar.pulsar.syncHash('batch_1', `0x${'1'.repeat(64)}`)],
    ])('sends a call that writes once, as after a 502: %s', async (_, call) => {
      for (const [first, status] of [
        [ofProxy, 404],
        [() => new Response('Bad gateway', { status: 502 }), 502],
      ] as const) {
        const fetchSpy = answering(first);
        expect(await failure(call())).toEqual({ status, code: undefined });
        expect(fetchSpy).toHaveBeenCalledTimes(1);
        fetchSpy.mockRestore();
      }
    });
  });

  describe('QuasarSDKError header scrubbing', () => {
    const SECRET = 'sk_test_secret_value_123';
    const INTERNAL = 'int_secret_value_456';
    const BEARER = 'Bearer tok_secret_789';
    const WEBHOOK = 'whsec_secret_000';
    const COOKIE = 'session=cookie_secret_999';

    it('strips x-tuwa-secret-key and x-internal-secret from ofetch errors thrown by Quasar client', async () => {
      vi.spyOn(globalThis, 'fetch').mockImplementation(
        async () =>
          new Response(JSON.stringify({ error: 'boom' }), {
            status: 500,
            headers: { 'content-type': 'application/json' },
          }),
      );
      const quasar = new Quasar({ secretKey: SECRET, internalSecret: INTERNAL, baseUrl: 'https://api.example' });
      const caught = await quasar.pulsar.getHistory().catch((error: unknown) => error);
      expect(caught).toBeInstanceOf(QuasarSDKError);
      const sdkError = caught as QuasarSDKError;
      expect(sdkError.status).toBe(500);
      expect(sdkError.originalError).toBeInstanceOf(Error);
      expect(sdkError.originalError.name).toBe('FetchError');
      const original = sdkError.originalError as unknown as {
        statusCode?: number;
        options?: { headers?: Headers };
      };
      expect(original.statusCode).toBe(500);
      expect(original.options?.headers?.get('x-tuwa-secret-key')).toBeNull();
      expect(original.options?.headers?.get('x-internal-secret')).toBeNull();
      expect(original.options?.headers?.get('content-type')).toBe('application/json');
      expect(JSON.stringify(sdkError)).not.toContain(SECRET);
      expect(JSON.stringify(sdkError)).not.toContain(INTERNAL);
    });

    it('strips all sensitive headers from options, request, plain-object, tuple-array, and cause while preserving error metadata', () => {
      const request = new Request('https://api.example/v1/test', {
        method: 'POST',
        body: 'payload',
        headers: {
          'X-Tuwa-Secret-Key': SECRET,
          Authorization: BEARER,
          Cookie: COOKIE,
          'x-trace-id': 'trace-1',
        },
      });
      const optionsHeaders = new Headers({
        'x-tuwa-secret-key': SECRET,
        'x-internal-secret': INTERNAL,
        authorization: BEARER,
        'x-webhook-secret': WEBHOOK,
        cookie: COOKIE,
        'content-type': 'application/json',
      });
      const response = new Response(JSON.stringify({ error: 'denied' }), { status: 403 });
      const fetchError = createFetchError({
        request,
        options: { headers: optionsHeaders },
        response,
      });
      const wrapped = new QuasarSDKError('failed', 403, fetchError);
      expect(wrapped.originalError).toBeInstanceOf(Error);
      expect(wrapped.originalError.name).toBe('FetchError');
      expect(wrapped.originalError.message).toBe(fetchError.message);
      const original = wrapped.originalError as unknown as {
        status?: number;
        statusCode?: number;
        options: { headers: Headers };
        request: Request;
      };
      expect(original.status).toBe(403);
      expect(original.statusCode).toBe(403);
      for (const name of ['x-tuwa-secret-key', 'x-internal-secret', 'authorization', 'x-webhook-secret', 'cookie']) {
        expect(original.options.headers.get(name)).toBeNull();
        expect(original.request.headers.get(name)).toBeNull();
      }
      expect(original.options.headers.get('content-type')).toBe('application/json');
      expect(original.request.headers.get('x-trace-id')).toBe('trace-1');
      expect(original.request.url).toBe('https://api.example/v1/test');
      expect(original.request.method).toBe('POST');

      // Plain-object and tuple-array headers on a nested cause (including frozen options)
      const plainCause = Object.assign(new Error('inner'), {
        options: Object.freeze({
          headers: { 'X-Webhook-Secret': WEBHOOK, Authorization: BEARER, 'x-keep': 'yes' },
        }),
      });
      const tupleError = Object.assign(new Error('outer', { cause: plainCause }), {
        options: {
          headers: [
            ['Cookie', COOKIE],
            ['X-Internal-Secret', INTERNAL],
            ['x-keep', 'ok'],
          ],
        },
      });
      const wrappedNested = new QuasarSDKError('outer', 502, tupleError);
      const nestedOriginal = wrappedNested.originalError as unknown as {
        options: { headers: [string, string][] };
        cause: { options: { headers: Record<string, string> } };
      };
      expect(nestedOriginal.options.headers).toEqual([['x-keep', 'ok']]);
      expect(nestedOriginal.cause.options.headers).toEqual({ 'x-keep': 'yes' });
      expect(() => JSON.stringify(wrappedNested)).not.toThrow();
    });

    it('strips x-api-key and proxy-authorization, scrubs plain records, cross-realm Errors, AggregateError.errors with cycles, and guards credentialed Request URLs', () => {
      const API_KEY = 'apikey_secret_111';
      const PROXY_AUTH = 'Basic cHJveHk6c2VjcmV0';

      // Plain record with sensitive headers and self-cycle
      const plainRecord: Record<string, unknown> = {
        message: 'plain error',
        options: {
          headers: {
            'X-Api-Key': API_KEY,
            'Proxy-Authorization': PROXY_AUTH,
            'x-keep': 'plain',
          },
        },
        headers: [
          ['x-api-key', API_KEY],
          ['proxy-authorization', PROXY_AUTH],
          ['x-keep', 'tuple'],
        ],
      };
      plainRecord.cause = plainRecord;
      const wrappedPlain = new QuasarSDKError('plain', 500, plainRecord as unknown as Error);
      const scrubbedPlain = wrappedPlain.originalError as unknown as {
        options: { headers: Record<string, string> };
        headers: [string, string][];
        cause: unknown;
      };
      expect(scrubbedPlain.options.headers).toEqual({ 'x-keep': 'plain' });
      expect(scrubbedPlain.headers).toEqual([['x-keep', 'tuple']]);
      expect(scrubbedPlain.cause).toBe(scrubbedPlain);

      // Cross-realm Error from another VM context
      const crossRealmError = runInNewContext(
        `Object.assign(new Error('cross-realm'), { options: { headers: { 'x-api-key': '${API_KEY}', 'proxy-authorization': '${PROXY_AUTH}', 'x-safe': '1' } } })`,
      ) as Error;
      expect(crossRealmError instanceof Error).toBe(false);
      const wrappedCrossRealm = new QuasarSDKError('cross', 502, crossRealmError);
      const scrubbedCross = wrappedCrossRealm.originalError as unknown as {
        options: { headers: Record<string, string> };
      };
      expect(scrubbedCross.options.headers).toEqual({ 'x-safe': '1' });

      // AggregateError.errors array with cyclic reference
      const innerA = Object.assign(new Error('a'), {
        headers: new Headers({ 'x-api-key': API_KEY, 'proxy-authorization': PROXY_AUTH, 'x-ok': 'yes' }),
      });
      const agg = new AggregateError([innerA], 'all failed');
      (agg.errors as unknown[]).push(agg);
      const wrappedAgg = new QuasarSDKError('agg', 500, agg);
      const scrubbedAgg = wrappedAgg.originalError as unknown as { errors: unknown[] };
      expect((scrubbedAgg.errors[0] as { headers: Headers }).headers.get('x-api-key')).toBeNull();
      expect((scrubbedAgg.errors[0] as { headers: Headers }).headers.get('proxy-authorization')).toBeNull();
      expect((scrubbedAgg.errors[0] as { headers: Headers }).headers.get('x-ok')).toBe('yes');
      expect(scrubbedAgg.errors[1]).toBe(scrubbedAgg);

      // Request instance whose url getter returns credentials (new Request(url) throws TypeError in fetch spec)
      const baseReq = new Request('https://api.example/v1/test', {
        method: 'POST',
        headers: { 'x-api-key': API_KEY, 'x-trace': 'ok' },
      });
      Object.defineProperty(baseReq, 'url', { value: 'https://alice:topsecret@api.example/v1/test' });
      const reqErr = Object.assign(new Error('cred-url'), { request: baseReq });
      const wrappedReq = new QuasarSDKError('cred', 500, reqErr);
      const scrubbedReq = (
        wrappedReq.originalError as unknown as { request: Request | { url: string; headers: Headers } }
      ).request;
      expect(scrubbedReq.url).not.toContain('topsecret');
      expect(scrubbedReq.headers.get('x-api-key')).toBeNull();
      expect(scrubbedReq.headers.get('x-trace')).toBe('ok');
    });
  });

  describe('pulsarSyncHashEndpoint', () => {
    it('rejects empty, non-string, and dot segments while encoding valid batch keys', () => {
      for (const bad of ['', '.', '..', null, undefined, 123] as unknown as string[]) {
        expect(() => pulsarSyncHashEndpoint(bad)).toThrow(/Invalid transaction key/);
      }
      expect(pulsarSyncHashEndpoint('0xabc/1')).toBe('/v1/engine/pulsar/sync/0xabc%2F1/hash');
    });
  });
});
