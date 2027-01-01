import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import YAML from 'yaml';

const REPO_ROOT = fileURLToPath(new URL('../../../../', import.meta.url));
const TSX_BIN = join(REPO_ROOT, 'node_modules', '.bin', process.platform === 'win32' ? 'tsx.cmd' : 'tsx');

let tempDir: string;
let rawYaml: string;
let spec: {
  info?: { description?: string };
  paths?: Record<string, Record<string, unknown>>;
  components?: { schemas?: Record<string, { enum?: string[] }> };
};

beforeAll(() => {
  tempDir = mkdtempSync(join(tmpdir(), 'quasar-openapi-test-'));
  const outputPath = join(tempDir, 'quasar-openapi.yaml');
  execFileSync(TSX_BIN, [join(REPO_ROOT, 'scripts', 'generate-openapi.ts'), outputPath], {
    cwd: REPO_ROOT,
    stdio: 'pipe',
  });
  rawYaml = readFileSync(outputPath, 'utf8');
  spec = YAML.parse(rawYaml);
});

afterAll(() => {
  if (tempDir) rmSync(tempDir, { recursive: true, force: true });
});

describe('generated Quasar OpenAPI specification', () => {
  // Quasar ignores the former PAYMENTS_ENABLED flag and reads PAYMENTS_MODE (on | admin | off).
  it('documents PAYMENTS_MODE instead of the ignored PAYMENTS_ENABLED variable', () => {
    expect(rawYaml.includes('PAYMENTS_ENABLED')).toBe(false);
    expect(spec.info?.description).toContain('PAYMENTS_MODE=on');
    expect(spec.info?.description).toContain('PAYMENTS_MODE=admin');
  });

  // All live integration and checkout /v1/ routes served by the Quasar engine must appear in the OpenAPI spec.
  it('documents the live sync retry, test-ping, webhook relay listen, and checkout RPC routes', () => {
    const paths = spec.paths ?? {};

    const retryOp = paths['/v1/engine/pulsar/sync/retry/{txKey}']?.post as
      { responses?: Record<string, unknown>; parameters?: Array<{ name?: string; in?: string }> } | undefined;
    expect(retryOp).toBeDefined();
    expect(retryOp?.parameters).toEqual(
      expect.arrayContaining([expect.objectContaining({ name: 'txKey', in: 'path' })]),
    );
    expect(retryOp?.responses).toHaveProperty('201');
    expect(retryOp?.responses).toHaveProperty('404');
    expect(retryOp?.responses).toHaveProperty('409');
    expect(retryOp?.responses).toHaveProperty('429');

    const pingOp = paths['/v1/engine/test-ping']?.get as
      { responses?: Record<string, unknown>; security?: Array<Record<string, unknown>> } | undefined;
    expect(pingOp).toBeDefined();
    expect(pingOp?.security).toEqual(expect.arrayContaining([{ SecretKey: [] }, { PublicKey: [] }]));
    expect(pingOp?.responses).toHaveProperty('200');

    const listenOp = paths['/v1/engine/webhooks/listen']?.get as
      | {
          responses?: Record<string, { content?: Record<string, unknown> }>;
          security?: Array<Record<string, unknown>>;
        }
      | undefined;
    expect(listenOp).toBeDefined();
    expect(listenOp?.security).toEqual(expect.arrayContaining([{ WebhookSecret: [] }]));
    expect(listenOp?.responses?.['200']?.content).toHaveProperty('text/event-stream');

    const rpcOp = paths['/v1/payments/checkout/{token}/rpc/{chain}']?.post as
      { responses?: Record<string, unknown>; parameters?: Array<{ name?: string; in?: string }> } | undefined;
    expect(rpcOp).toBeDefined();
    expect(rpcOp?.parameters).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'token', in: 'path' }),
        expect.objectContaining({ name: 'chain', in: 'path' }),
      ]),
    );
    expect(rpcOp?.responses).toHaveProperty('200');
    expect(rpcOp?.responses).toHaveProperty('413');
    expect(rpcOp?.responses).toHaveProperty('502');
  });

  // Quasar answers `invalid_request` to an invoice of an app in any other currency
  it('names the currencies an app can invoice in', () => {
    expect(spec.components?.schemas?.PaymentsCurrency?.enum).toEqual(['USD', 'EUR']);
  });

  // A failed transaction that may have gone through is sent again only once somebody looked it up
  it('describes a failed transaction the network has not called failed', () => {
    for (const name of ['EvmTransaction', 'SolanaTransaction']) {
      expect(JSON.stringify(spec.components?.schemas?.[name])).toMatch(/"mightHaveLanded":\{"type":"boolean"/);
    }
  });

  // An erasure and an export leave the invoices alone, so the answer says how many of them keep the address
  it('tells how many invoices keep an address after its erasure and beside its export', () => {
    type Field = { type: string[]; properties?: object };
    type Schema = { required: string[]; properties: Record<'invoices' | 'notice', Field> };
    const schemas = spec.components?.schemas as unknown as Record<'AddressErasure' | 'AddressExport', Schema>;
    for (const { required, properties } of [schemas.AddressErasure, schemas.AddressExport]) {
      // `null` stands for more invoices than one request can search, never for none
      expect(properties.invoices.type).toEqual(['object', 'null']);
      expect(Object.keys(properties.invoices.properties ?? {})).toEqual([
        'refunds',
        'paid',
        'transfers',
        'open',
        'sanctions',
        'unpaid',
      ]);
      expect(properties.notice.type).toEqual(['string', 'null']);
      // An older Quasar answers without the two
      expect(required).not.toContain('invoices');
      expect(required).not.toContain('notice');
    }
  });

  it('says what a company invoice needs of the buyer', () => {
    const { description } = spec.paths?.['/v1/payments/checkout/{token}/buyer']?.post as { description: string };
    expect(description).toContain(
      'a name, an address line and a country, and outside the United States and its territories a tax ID',
    );
  });

  // Quasar names the wallets that sent the money with each transfer (`data.payments`), never in the review itself
  it('describes a review as Quasar sends it', () => {
    const event = spec.components?.schemas?.PaymentWebhookEvent as unknown as {
      properties: { data: { properties: Record<'review' | 'payments', { properties?: object; items?: object }> } };
    };
    const { review, payments } = event.properties.data.properties;
    expect(Object.keys(review.properties ?? {})).toEqual([
      'reason',
      'txHash',
      'chainId',
      'late',
      'transactionAddresses',
      'screeningIncomplete',
    ]);
    expect(JSON.stringify(payments)).toContain('InvoicePayment');
  });

  // Both a payment and coin without a sender can have had more addresses than Quasar screens, each in its own words
  it('tells when not every wallet that paid was screened, on the invoice and in its review', () => {
    const schemas = spec.components?.schemas as unknown as {
      Invoice: { properties: { aml: { properties: Record<string, { description?: string; required?: string[] }> } } };
      PaymentWebhookEvent: {
        properties: { data: { properties: { review: { properties: Record<string, { description?: string }> } } } };
      };
    };
    const { aml } = schemas.Invoice.properties;
    expect(Object.keys(aml.properties)).toEqual(['status', 'reasons', 'coverage', 'screeningIncomplete']);
    expect(aml.properties.screeningIncomplete?.required).toEqual(['accounts', 'limit']);
    expect(aml.properties.screeningIncomplete?.description).toContain('came from more wallets than Quasar screens');
    const { review } = schemas.PaymentWebhookEvent.properties.data.properties;
    expect(review.properties.screeningIncomplete?.description).toMatch(
      /^`aml`: .*more wallets than Quasar screens.* `unverified_arrival`: .*more smart accounts than Quasar screens/,
    );
  });

  // No later try helps a refund on such a network, unlike a network that does not answer for a moment (503)
  it('names the refusal of a refund on a network the app reads with nothing', () => {
    for (const path of ['invoices/{id}/refunds/preview', 'invoices/{id}/refunds', 'unmatched-transfers/{id}/refund']) {
      const { responses } = spec.paths?.[`/v1/payments/${path}`]?.post as {
        responses: Record<string, { description: string }>;
      };
      expect(responses['409'].description).toContain('`no_rpc` with `error.reason` `read_no_rpc`');
    }
  });

  // A shop with a checkout of its own learnt from a refused price alone that a method it offered could not be paid
  it('says why the checkout offers a method to no new invoice', () => {
    type Field = { type: string | string[]; description: string; enum?: unknown[] };
    const { PaymentMethod } = spec.components?.schemas as unknown as {
      PaymentMethod: {
        required: string[];
        properties: { notOffered: Field & { required: string[]; properties: Record<string, Field> } };
      };
    };
    expect(PaymentMethod.required).toContain('notOffered');
    const { type, description, required, properties } = PaymentMethod.properties.notOffered;
    expect(type).toEqual(['object', 'null']);
    expect(description).toContain('`null` while it offers it');
    expect(required).toEqual(['code', 'message', 'currency']);
    // The rate a price in EUR reads besides can keep a method from the invoices in EUR alone
    expect(properties.currency.enum).toEqual(['EUR', null]);
    for (const code of [
      'no_rpc',
      'price_no_rpc',
      'method_not_priced',
      'payee_unsigned',
      'testnet_required',
      'mainnet_required',
      'mainnet_disabled_on_node',
      'rouble_asset',
      'token_retired',
    ]) {
      expect(properties.code.description).toContain(`\`${code}\``);
    }
  });

  // Nobody checks what a shop writes there, and the addendum of Quasar Cloud leaves these data out
  it('says what may not stand in the notes and the lines of an invoice, in each request that takes them', () => {
    type Node = { $ref?: string; description?: string; items?: Node; properties?: Record<string, Node> };
    type Operation = { requestBody?: { content: Record<string, { schema: Node }> } };
    const schemas = spec.components?.schemas as unknown as Record<string, Node>;
    const fieldsOf = (node?: Node): Record<string, Node | undefined> =>
      (node?.$ref ? schemas[node.$ref.replace('#/components/schemas/', '')] : node)?.properties ?? {};
    const payments = Object.entries(spec.paths ?? {}).filter(([path]) => path.startsWith('/v1/payments/'));
    const texts = payments.flatMap(([path, operations]) =>
      Object.values(operations as Record<string, Operation>).flatMap(({ requestBody }) => {
        // The description of the invoice itself is the name of its one line, where only an amount is given
        const { description, notes, lineItems } = fieldsOf(requestBody?.content['application/json']?.schema);
        const line = fieldsOf(lineItems?.items);
        const written = { description, notes, 'line name': line.name, 'line description': line.description };
        return Object.entries(written).flatMap(([name, field]) =>
          field ? [[`${path} ${name}`, field.description] as const] : [],
        );
      }),
    );
    expect(texts.map(([where]) => where)).toEqual(
      expect.arrayContaining(
        ['description', 'notes', 'line name', 'line description'].map((name) => `/v1/payments/invoices ${name}`),
      ),
    );
    const SENTENCE =
      "In TUWA Quasar Cloud, write nothing here about a buyer's health or other special categories of personal data: the Data Processing Addendum does not allow it.";
    expect(texts.filter(([, description]) => !description?.endsWith(` ${SENTENCE}`))).toEqual([]);
  });
});
