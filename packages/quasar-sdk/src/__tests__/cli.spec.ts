import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  buildListenRequest,
  DEFAULT_FORWARD_URL,
  handleSseMessage,
  parseArgs,
  parseEnvFile,
  resolveListenSecret,
  sanitizeForTerminal,
} from '../cli';

describe('Quasar CLI - Webhook Local Dev Relay', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  describe('parseEnvFile', () => {
    it('parses unquoted and quoted values, ignoring comments and blank lines', () => {
      const sampleEnv = `
# This is a comment
QUASAR_WEBHOOK_SECRET=whsec_abc123456789
NEXT_PUBLIC_QUASAR_BASE_URL="https://custom.api.tuwa.io"
QUASAR_WEBHOOK_FORWARD_TO='http://localhost:4000/api/webhooks'
EMPTY_LINE=
      `;

      const parsed = parseEnvFile(sampleEnv);

      expect(parsed.QUASAR_WEBHOOK_SECRET).toBe('whsec_abc123456789');
      expect(parsed.NEXT_PUBLIC_QUASAR_BASE_URL).toBe('https://custom.api.tuwa.io');
      expect(parsed.QUASAR_WEBHOOK_FORWARD_TO).toBe('http://localhost:4000/api/webhooks');
      expect(parsed['# This is a comment']).toBeUndefined();
    });
  });

  describe('parseArgs', () => {
    it('defaults to undefined when no options provided', () => {
      const options = parseArgs([]);
      expect(options.command).toBeUndefined();
      expect(options.secret).toBeUndefined();
      expect(options.forwardTo).toBeUndefined();
    });

    it('parses listen command and long flags correctly', () => {
      const options = parseArgs([
        'listen',
        '--secret',
        'whsec_test_secret',
        '--forward-to',
        'http://localhost:3000/api/webhooks/quasar',
        '--api-url',
        'https://api.tuwa.io',
      ]);

      expect(options.command).toBe('listen');
      expect(options.secret).toBe('whsec_test_secret');
      expect(options.forwardTo).toBe('http://localhost:3000/api/webhooks/quasar');
      expect(options.apiUrl).toBe('https://api.tuwa.io');
    });

    it('parses short flags correctly (-s, -f, -a, -e)', () => {
      const options = parseArgs([
        'listen',
        '-s',
        'whsec_short',
        '-f',
        'http://localhost:8080/hook',
        '-a',
        'http://localhost:3001',
        '-e',
        '.env.test',
      ]);

      expect(options.command).toBe('listen');
      expect(options.secret).toBe('whsec_short');
      expect(options.forwardTo).toBe('http://localhost:8080/hook');
      expect(options.apiUrl).toBe('http://localhost:3001');
      expect(options.envFile).toBe('.env.test');
    });

    it('parses help and version flags', () => {
      expect(parseArgs(['--help']).help).toBe(true);
      expect(parseArgs(['-h']).help).toBe(true);
      expect(parseArgs(['--version']).version).toBe(true);
      expect(parseArgs(['-v']).version).toBe(true);
    });
  });

  describe('buildListenRequest', () => {
    it('sends the signing secret in the x-webhook-secret header, not in the URL', () => {
      const { url, init } = buildListenRequest({ apiUrl: 'https://api.tuwa.io/', secret: 'whsec_abc+/=' });

      expect(url).toBe('https://api.tuwa.io/v1/engine/webhooks/listen');
      expect(url).not.toContain('whsec_');
      expect(init.headers).toEqual({
        Accept: 'text/event-stream',
        'Cache-Control': 'no-cache',
        'x-webhook-secret': 'whsec_abc+/=',
      });
      expect(init.redirect).toBe('error');
    });
  });

  describe('handleSseMessage', () => {
    it('ignores ping and keepalive events', async () => {
      const mockFetch = vi.fn();
      globalThis.fetch = mockFetch;

      await handleSseMessage('ping', ':keepalive', DEFAULT_FORWARD_URL);
      await handleSseMessage('ping', '', DEFAULT_FORWARD_URL);
      await handleSseMessage('message', ':keepalive', DEFAULT_FORWARD_URL);

      expect(mockFetch).not.toHaveBeenCalled();
    });

    it('forwards payload event to forwardTo URL with correct headers', async () => {
      const mockFetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
      });
      globalThis.fetch = mockFetch;

      const rawPayload = JSON.stringify({
        deliveryId: 'del_123',
        event: 'transaction:success',
        timestamp: 1720000000,
        data: {
          txKey: '0xabc',
          status: 'Success',
        },
        signature: 'sha256_mock_signature',
      });

      await handleSseMessage('payload', rawPayload, 'http://localhost:3000/api/webhooks/quasar');

      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/webhooks/quasar',
        expect.objectContaining({
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-quasar-signature': 'sha256_mock_signature',
            'x-quasar-event': 'transaction:success',
            'x-quasar-delivery-id': 'del_123',
          },
          body: JSON.stringify({
            txKey: '0xabc',
            status: 'Success',
          }),
          signal: expect.any(AbortSignal),
        }),
      );
    });

    it('handles target server error without crashing', async () => {
      const mockFetch = vi.fn().mockRejectedValue(new Error('ECONNREFUSED: connect ECONNREFUSED 127.0.0.1:3000'));
      globalThis.fetch = mockFetch;

      const rawPayload = JSON.stringify({
        deliveryId: 'del_fail',
        event: 'transaction:failed',
        timestamp: 1720000000,
        data: { error: 'Reverted' },
        signature: 'sig_123',
      });

      // Should not throw
      await expect(
        handleSseMessage('payload', rawPayload, 'http://localhost:3000/api/webhooks/quasar'),
      ).resolves.not.toThrow();

      expect(mockFetch).toHaveBeenCalled();
    });

    it('returns revoked and stops without forwarding when the relay sends a revoked event', async () => {
      const mockFetch = vi.fn();
      globalThis.fetch = mockFetch;
      const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

      const result = await handleSseMessage('revoked', JSON.stringify({ endpointId: 'ep_1' }), DEFAULT_FORWARD_URL);

      expect(result).toBe('revoked');
      expect(mockFetch).not.toHaveBeenCalled();
      expect(errSpy).toHaveBeenCalledWith(expect.stringContaining('revoked'));
    });

    it('strips ANSI escape sequences and control characters before writing untrusted event data to the terminal', async () => {
      const mockFetch = vi.fn().mockResolvedValue({ ok: true, status: 200 });
      globalThis.fetch = mockFetch;
      const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

      const rawPayload = JSON.stringify({
        deliveryId: 'del_ansi',
        event: '\x1b[31mspoofed\x1b[0m\r\nFAKE',
        timestamp: 1720000000,
        data: { ok: true },
        signature: 'sig',
      });

      await handleSseMessage('payload', rawPayload, 'http://localhost:3000/\x1b]0;evil\x07hook');

      const logged = String(logSpy.mock.calls[0]?.[0] ?? '');
      expect(logged).toContain('spoofedFAKE');
      expect(logged).not.toContain('\x1b]0;evil');
      expect(logged).not.toContain('\r');
      expect(logged).not.toContain('\n');
      expect(sanitizeForTerminal('\x1b[31mhi\x1b[0m\t\r\n\x07')).toBe('hi');
    });
  });

  describe('resolveListenSecret', () => {
    // A developer names another endpoint on the command line than the one of the project's file: the relay listened to
    // the endpoint of the file and forwarded its events, and said nothing of it
    it('takes the secret of the command line before the environment, and the environment before the file', () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const everywhere = { cliSecret: 'whsec_cli', processEnvSecret: 'whsec_env', fileEnvSecret: 'whsec_file' };

      expect(resolveListenSecret(everywhere)).toBe('whsec_cli');
      expect(resolveListenSecret({ ...everywhere, cliSecret: undefined })).toBe('whsec_env');
      expect(resolveListenSecret({ fileEnvSecret: 'whsec_file' })).toBe('whsec_file');
      expect(resolveListenSecret({})).toBeUndefined();
      expect(warnSpy).toHaveBeenCalledTimes(1);
    });

    it('warns of a secret on the command line, and says when it replaces the one of the environment', () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const said = () => String(warnSpy.mock.calls.at(-1)?.[0]);

      resolveListenSecret({ cliSecret: 'whsec_cli' });
      expect(said()).toContain('process listings');
      expect(said()).not.toContain('instead of');

      resolveListenSecret({ cliSecret: 'whsec_cli', fileEnvSecret: 'whsec_file' });
      expect(said()).toContain('instead of');
      expect(said()).not.toContain('whsec_');
    });
  });
});
