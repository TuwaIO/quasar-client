import { runInNewContext } from 'node:vm';

import { createFetchError } from 'ofetch';
import { beforeEach, describe, expect, it, vi } from 'vitest';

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
