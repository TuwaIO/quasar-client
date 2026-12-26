/**
 * @file Generates the OpenAPI 3.1 description of the endpoints of the Quasar API that `@tuwaio/quasar-sdk` calls, from
 * Zod schemas checked against the Pulsar transaction types, with `@asteasolutions/zod-to-openapi`.
 *
 * Output: `quasar-openapi.yaml` in the public folder of the docs hub checkout next to this repository
 * (`../docs/apps/docs-hub/public/`), served at `docs.tuwa.io/quasar/api`. Pass another path as the first argument.
 * Run: `pnpm openapi:gen`
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  extendZodWithOpenApi,
  getOpenApiMetadata,
  OpenApiGeneratorV31,
  OpenAPIRegistry,
} from '@asteasolutions/zod-to-openapi';
import { OrbitAdapter, TuwaErrorState } from '@tuwaio/orbit-core';
import type {
  BaseTransaction,
  EvmTransaction,
  SolanaTransaction,
  StarknetTransaction,
  Transaction,
} from '@tuwaio/pulsar-core';
import { TransactionStatus, TransactionTracker } from '@tuwaio/pulsar-core';
import * as YAML from 'yaml';
import { z } from 'zod';

import { BASE_API_URL, PULSAR_HISTORY_ENDPOINT, PULSAR_SYNC_ENDPOINT } from '../packages/quasar-sdk/src';
import { registerPayments } from './openapi/payments';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// ---------------------------------------------------------------------------
// Bootstrap: extend Zod with .openapi() method
// ---------------------------------------------------------------------------
extendZodWithOpenApi(z);

// Each schema declared as a component, by its name. A field written as `Component.optional().openapi({ description })`
// puts its description on the shared component itself, so every other use of the component reads the field's text:
// the document is refused below when a component says something other than its declaration.
const declaredComponents = new Map<string, z.ZodType>();
const declareOpenApi = z.ZodType.prototype.openapi;
z.ZodType.prototype.openapi = function (this: z.ZodType, ...args: unknown[]) {
  const schema = (declareOpenApi as (...rest: unknown[]) => z.ZodType).apply(this, args);
  if (typeof args[0] === 'string') declaredComponents.set(args[0], schema);
  return schema;
} as typeof declareOpenApi;

// ---------------------------------------------------------------------------
// Registry
// ---------------------------------------------------------------------------
const registry = new OpenAPIRegistry();

// ---------------------------------------------------------------------------
// Security: secret key of a Quasar app
// ---------------------------------------------------------------------------
const secretKeyAuth = registry.registerComponent('securitySchemes', 'SecretKey', {
  type: 'apiKey',
  in: 'header',
  name: 'x-tuwa-secret-key',
  description:
    'Secret key of the Quasar app (`sk_live_...` for a live app, `sk_test_...` for a test app). Send it from your server only.',
});

const publicKeyAuth = registry.registerComponent('securitySchemes', 'PublicKey', {
  type: 'apiKey',
  in: 'header',
  name: 'x-tuwa-public-key',
  description: 'Public key of the Quasar app (`pk_live_...` for a live app, `pk_test_...` for a test app). Read-only.',
});

const webhookSecretAuth = registry.registerComponent('securitySchemes', 'WebhookSecret', {
  type: 'apiKey',
  in: 'header',
  name: 'x-webhook-secret',
  description:
    'Signing secret of an active localhost webhook endpoint (`whsec_...`), used by the local webhook relay CLI.',
});

// ---------------------------------------------------------------------------
// Schemas
// ---------------------------------------------------------------------------

// --- Enums ---
const TransactionTrackerSchema: z.ZodType<TransactionTracker> = z
  .enum([
    TransactionTracker.Ethereum,
    TransactionTracker.Safe,
    TransactionTracker.Solana,
    TransactionTracker.ERC4337,
    TransactionTracker.EIP5792,
  ])
  .openapi('TransactionTracker', {
    description:
      'The tracking strategy used for monitoring the transaction. `eip5792`: a batch of calls sent with `wallet_sendCalls`, synced by its batch ID and tracked on-chain once the app sends the hash of its transaction (`POST /v1/engine/pulsar/sync/{txKey}/hash`).',
  });

const TransactionStatusSchema: z.ZodType<TransactionStatus> = z
  .enum([TransactionStatus.Failed, TransactionStatus.Success, TransactionStatus.Replaced])
  .openapi('TransactionStatus', { description: 'Terminal status of a processed transaction.' });

// --- Error State ---
const ErrorStateSchema: z.ZodType<TuwaErrorState> = z
  .object({
    message: z.string().max(1000).openapi({ description: 'Error message (at most 1,000 characters).' }),
    raw: z.record(z.string(), z.unknown()).openapi({ description: 'Raw error payload (at most 4 KiB as UTF-8 JSON).' }),
  })
  .openapi('TuwaErrorState', { description: 'Error details if the transaction failed.' });

const hexString = () =>
  z
    .string()
    .startsWith('0x', { message: 'String must start with 0x' })
    .regex(/^0x[a-fA-F0-9]*$/, { message: 'Must be a valid hex string' });
const BoundedHexSchema = (maxLength: number) => hexString().max(maxLength) as unknown as z.ZodType<`0x${string}`>;

// The engine bounds the fields it indexes, as an entry of an index holds at most 2,704 bytes: an address or a hash
// takes 128 characters, the name of an app 256, a chain ID given as text 64
const IndexedHexSchema = BoundedHexSchema(128);
const TextLabelSchema = z.union([
  z.string().max(256),
  z.tuple([z.string().max(256), z.string().max(256), z.string().max(256), z.string().max(256)]),
]);

// --- Base Transaction ---
const BaseTransactionSchema = z.object({
  appName: z.string().max(256).optional(),
  chainId: z.union([z.number(), z.string().max(64)]).openapi({
    description:
      'EVM chain ID (1), or for Solana the CAIP-2 chain ID with the genesis hash ("solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp", Pulsar 0.9 and later); transactions synced by older Pulsar versions carry "solana:mainnet".',
  }),
  description: TextLabelSchema.optional().openapi({
    description:
      'User-facing description. Single string or [pending, success, error, replaced] (at most 256 characters each).',
  }),
  error: ErrorStateSchema.optional(),
  finishedTimestamp: z.number().optional().openapi({ description: 'On-chain timestamp (seconds) when finalized.' }),
  from: z.string().max(128).openapi({ description: "Sender's wallet address." }),
  isError: z.boolean().optional().openapi({ description: 'Whether the transaction is in a failed state.' }),
  mightHaveLanded: z.boolean().optional().openapi({
    description:
      '`true` on a `Failed` transaction when the network has not said that it failed: Quasar stopped following it without an answer. It may have gone through, or still may, so look it up in a block explorer before it is sent again. `null` in the history on any other transaction. Quasar sets it: sent with a sync, it is not taken.',
  }),
  isTrackedModalOpen: z.boolean().optional(),
  localTimestamp: z.number().openapi({ description: 'Local timestamp (seconds) when initiated by user.' }),
  payload: (
    z.record(z.string(), z.union([z.string(), z.number()])) as unknown as z.ZodType<Record<string, string | number>>
  )
    .optional()
    .openapi({ description: 'Arbitrary custom data associated with the transaction (at most 4 KiB as UTF-8 JSON).' }),
  pending: z.boolean().openapi({ description: 'Whether the transaction is awaiting on-chain confirmation.' }),
  status: TransactionStatusSchema.optional(),
  title: TextLabelSchema.optional().openapi({
    description:
      'User-facing title. Single string or [pending, success, error, replaced] (at most 256 characters each).',
  }),
  tracker: TransactionTrackerSchema,
  txKey: z.string().min(1).max(256).openapi({
    description:
      'Unique key of the transaction, set by Pulsar (for example the transaction hash). At most 256 characters, an EIP-5792 batch ID too (its standard allows up to 4,096 bytes).',
  }),
  type: z.string().max(256).openapi({
    description: 'Application-specific transaction category (e.g. "SWAP", "APPROVE"; at most 256 characters).',
  }),
  connectorType: z
    .string()
    .max(256)
    .openapi({ description: 'Connector type of the wallet, e.g. "evm:metamask" (at most 256 characters).' }),
  requiredConfirmations: z.number().optional().openapi({ description: 'Number of confirmations required.' }),
  confirmations: z
    .union([z.number(), z.string().max(256), z.null()])
    .optional()
    .openapi({ description: 'Number of confirmations or finality status.' }),
  syncStatus: z
    .enum(['synced', 'pending-sync'])
    .optional()
    .openapi({ description: 'Status of cloud synchronization.' }),
});

// PHANTOM TYPE CHECK: Enforces 1:1 alignment with pulsar-core BaseTransaction
// eslint-disable-next-line @typescript-eslint/no-unused-vars
const _checkBaseTx: z.ZodType<BaseTransaction> = BaseTransactionSchema;

// --- EVM Transaction ---
const EvmTransactionSchema = BaseTransactionSchema.extend({
  adapter: z.literal(OrbitAdapter.EVM),
  hash: IndexedHexSchema.optional().openapi({ description: 'On-chain transaction hash (0x-prefixed).' }),
  input: BoundedHexSchema(65_536)
    .optional()
    .openapi({ description: 'Contract interaction data payload (0x-prefixed hex, at most 65,536 characters).' }),
  maxFeePerGas: z.string().max(256).optional().openapi({ description: 'EIP-1559 max fee per gas (wei).' }),
  maxPriorityFeePerGas: z
    .string()
    .max(256)
    .optional()
    .openapi({ description: 'EIP-1559 max priority fee per gas (wei).' }),
  nonce: z.number().optional().openapi({ description: 'Transaction nonce.' }),
  replacedTxHash: IndexedHexSchema.optional().openapi({
    description:
      'Hash of the transaction that replaced this one (`status` `Replaced`); for a Safe transaction, the `safeTxHash` of the one executed instead.',
  }),
  replacedReason: z.enum(['repriced', 'cancelled', 'replaced', 'unknown']).optional().openapi({
    description:
      'What took the nonce of this one (`status` `Replaced`): `repriced` is the same transaction with higher fees, `cancelled` sends nothing to the sender, `replaced` is any other transaction, `unknown` was not found. Quasar reads it on the chain: sent with a sync, it is not taken.',
  }),
  replaces: IndexedHexSchema.optional().openapi({
    description: 'Hash of the transaction this one replaced, when it is a speed-up of it.',
  }),
  sender: IndexedHexSchema.optional().openapi({
    description:
      'The sender as the chain reports it, which owns the nonce: another address than `from`, the wallet, for a relayed transaction. Quasar reads it on the chain: sent with a sync, it is not taken.',
  }),
  to: IndexedHexSchema.optional().openapi({ description: "Recipient's address or contract address." }),
  value: z.string().max(256).optional().openapi({ description: 'Native currency amount in wei.' }),
  bundlerUrl: z
    .string()
    .max(2048)
    .optional()
    .openapi({ description: 'Custom bundler RPC URL for ERC-4337 UserOperation tracking (at most 2,048 characters).' }),
  pimlicoApiKey: z
    .string()
    .max(256)
    .optional()
    .openapi({ description: 'Pimlico API key for ERC-4337 UserOperation tracking.' }),
}).openapi('EvmTransaction');

// PHANTOM TYPE CHECK: Enforces 1:1 alignment with pulsar-core EvmTransaction
// eslint-disable-next-line @typescript-eslint/no-unused-vars
const _checkEvmTx: z.ZodType<EvmTransaction> = EvmTransactionSchema;
// The check above lets a field pulsar-core gained go undescribed: this one names it
type Undescribed<Of, Schema extends z.ZodTypeAny> = Exclude<keyof Of, keyof z.infer<Schema>>;
// eslint-disable-next-line @typescript-eslint/no-unused-vars
const _evmTxDescribed: Record<Undescribed<EvmTransaction, typeof EvmTransactionSchema>, never> = {};

// --- Solana Transaction ---
const SolanaTransactionSchema = BaseTransactionSchema.extend({
  adapter: z.literal(OrbitAdapter.SOLANA),
  fee: z.number().optional().openapi({ description: 'Transaction fee in lamports.' }),
  instructions: z
    .array(z.unknown())
    .optional()
    .openapi({ description: 'Transaction instructions (at most 16 KiB as UTF-8 JSON).' }),
  recentBlockhash: z.string().max(256).optional().openapi({ description: 'Recent blockhash used.' }),
  slot: z.number().optional().openapi({ description: 'Slot in which the transaction was processed.' }),
  confirmationStatus: z.enum(['processed', 'confirmed', 'finalized']).optional().openapi({
    description:
      'Commitment the transaction reached. Quasar records `confirmed` once a supermajority voted on it and `finalized` when it marks it `Success`.',
  }),
  lastValidBlockHeight: z.number().int().optional().openapi({
    description:
      'Last block height at which the blockhash of the transaction is valid (saved by `signAndSendSolanaTx` of `@tuwaio/pulsar-solana`). When the chain passes it and the signature is still unknown, Quasar marks the transaction `Failed` as expired; without it, after one hour.',
  }),
}).openapi('SolanaTransaction');

// PHANTOM TYPE CHECK: Enforces 1:1 alignment with pulsar-core SolanaTransaction
// eslint-disable-next-line @typescript-eslint/no-unused-vars
const _checkSolanaTx: z.ZodType<SolanaTransaction> = SolanaTransactionSchema;
// eslint-disable-next-line @typescript-eslint/no-unused-vars
const _solanaTxDescribed: Record<Undescribed<SolanaTransaction, typeof SolanaTransactionSchema>, never> = {};

// --- Starknet Transaction (reserved in pulsar-core; Quasar has no Starknet tracker) ---
const StarknetTransactionSchema = BaseTransactionSchema.extend({
  adapter: z.literal(OrbitAdapter.Starknet),
  actualFee: z
    .object({ amount: z.string(), unit: z.string() })
    .optional()
    .openapi({ description: 'Actual fee paid for the transaction.' }),
  contractAddress: z.string().optional().openapi({ description: 'Contract address interacted with.' }),
}).openapi('StarknetTransaction', {
  description:
    'Reserved by the Pulsar types for a Starknet adapter. Neither Pulsar nor Quasar tracks Starknet transactions: a sync of one is refused (`400`).',
});

// PHANTOM TYPE CHECK: Enforces 1:1 alignment with pulsar-core StarknetTransaction
// eslint-disable-next-line @typescript-eslint/no-unused-vars
const _checkStarknetTx: z.ZodType<StarknetTransaction> = StarknetTransactionSchema;
// eslint-disable-next-line @typescript-eslint/no-unused-vars
const _starknetTxDescribed: Record<Undescribed<StarknetTransaction, typeof StarknetTransactionSchema>, never> = {};

// --- Unified Transaction (discriminated union) ---
const TransactionSchema = z
  .discriminatedUnion('adapter', [EvmTransactionSchema, SolanaTransactionSchema, StarknetTransactionSchema])
  .openapi('Transaction', {
    description: 'A blockchain transaction tracked by Pulsar. Discriminated by `adapter` field.',
  });

// PHANTOM TYPE CHECK: Enforces 1:1 alignment with pulsar-core Transaction union
// eslint-disable-next-line @typescript-eslint/no-unused-vars
const _checkTx: z.ZodType<Transaction> = TransactionSchema;

registry.register('Transaction', TransactionSchema);

// --- Request schemas ---
const CreateTransactionRequestSchema = TransactionSchema.and(
  z.object({
    appInvoiceId: z.string().max(256).optional().openapi({
      description:
        "ID of the Payments invoice this transaction pays (at most 256 characters). It must be an invoice of the same app, or the sync is refused with `400`. A payment is taken past the quota of the organization too, as the buyer's money has already moved: up to 50 such syncs of one invoice and 1,000 of the organization in 30 days, while the invoice waits for a payment and for a day after it was paid or closed.",
    }),
  }),
).openapi('CreateTransactionRequest', {
  description: 'Request body for syncing a new pending transaction to the cloud.',
});
registry.register('CreateTransactionRequest', CreateTransactionRequestSchema);

// --- Response schemas ---
const SuccessCreateResponseSchema = z
  .object({
    success: z.literal(true),
    txKey: z.string().openapi({ description: 'Key of the synced transaction.' }),
    mode: z.enum(['fast', 'lazy']).openapi({
      description:
        'The transaction is tracked the same way in both. `fast`: the organization had quota for the sync. `lazy`: the sync was taken past the quota.',
    }),
    duplicate: z.literal(true).optional().openapi({ description: 'Quasar already had this `txKey`; no new record.' }),
  })
  .openapi('SuccessCreateResponse');
registry.register('SuccessCreateResponse', SuccessCreateResponseSchema);

const BatchHashRequestSchema = z
  .object({
    hash: z
      .string()
      .regex(/^0x[a-fA-F0-9]{64}$/)
      .openapi({ description: 'Hash of the transaction that executed the batch.', example: `0x${'ab'.repeat(32)}` }),
  })
  .openapi('BatchHashRequest');
registry.register('BatchHashRequest', BatchHashRequestSchema);

const BatchHashResponseSchema = z
  .object({
    success: z.literal(true),
    txKey: z.string().openapi({ description: 'The batch ID.' }),
    hash: z.string().openapi({ description: 'The hash Quasar tracks the batch by.' }),
    duplicate: z.literal(true).optional().openapi({ description: 'Quasar already had this hash.' }),
  })
  .openapi('BatchHashResponse');
registry.register('BatchHashResponse', BatchHashResponseSchema);

const HealthResponseSchema = z
  .object({
    success: z.boolean(),
    status: z.string().openapi({ description: '`operational`, or `degraded_replica` when the read replica is down.' }),
    database: z.string(),
    readReplica: z.string(),
    redis: z.string(),
    workers: z.string(),
    workerBacklog: z.number(),
    checkout: z.enum(['open', 'paused']).openapi({
      description:
        '`open` while payment pages start new payments. `paused` from the moment the database reaches the size its operator set (`CHECKOUT_PAUSE_DATABASE_GB`) until it is under 95% of that size: payment pages start no new payment (quotes, wallet confirmations, buyer details and gasless relays answer `503 checkout_paused`) and no new invoice is issued (`invoices_paused`). Payments already started and transfers that arrive are recorded as usual. Callers inside the node also get `checkoutPause`: `databaseBytes` and `thresholdBytes`, `null` when not known or not set.',
    }),
    checkoutPause: z.object({ databaseBytes: z.number().nullable(), thresholdBytes: z.number().nullable() }).optional(),
    latency: z.string(),
    timestamp: z.string(),
  })
  .openapi('HealthResponse');
registry.register('HealthResponse', HealthResponseSchema);

const PaginatedHistoryResponseSchema = z
  .object({
    success: z.boolean().openapi({ description: 'Always `true` in a 200 answer.' }),
    docs: z.array(TransactionSchema).openapi({ description: 'Array of transaction documents for the current page.' }),
    totalDocs: z.number().openapi({
      description:
        'Matching documents, counted up to 10,001: the pages reach back 10,000 transactions, and more than that reads as 10,001.',
    }),
    totalPages: z.number().openapi({
      description: 'Pages within the 10,000 transactions the history reaches back; the last one may be shorter.',
    }),
    page: z.number().openapi({ description: 'Current page number (1-indexed).' }),
    hasNextPage: z.boolean().openapi({ description: 'Whether a next page exists.' }),
    hasPrevPage: z.boolean().openapi({ description: 'Whether a previous page exists.' }),
  })
  .openapi('PaginatedHistoryResponse', {
    description: 'Paginated response containing transaction history.',
  });
registry.register('PaginatedHistoryResponse', PaginatedHistoryResponseSchema);

const ErrorResponseSchema = z
  .object({
    error: z.string().optional().openapi({ description: 'Error message.' }),
    message: z.string().optional().openapi({ description: 'Error message (NestJS errors).' }),
    statusCode: z.number().int().optional().openapi({ description: 'The HTTP status (NestJS errors).' }),
    code: z
      .string()
      .optional()
      .openapi({ description: 'A stable code where a client acts on it, such as `data_processing_required`.' }),
  })
  .openapi('ErrorResponse');
registry.register('ErrorResponse', ErrorResponseSchema);

const RateLimitErrorResponseSchema = ErrorResponseSchema.extend({
  reason: z.string().optional().openapi({
    description:
      "Which daily limit of Quasar Cloud refused the request: `organization_daily_limit`, the organization's own, or `node_daily_limit`, the one such organizations share.",
  }),
  limit: z
    .number()
    .int()
    .positive()
    .optional()
    .openapi({ description: 'The daily limit of the organization in quota units (`organization_daily_limit`).' }),
  hours: z
    .number()
    .int()
    .positive()
    .optional()
    .openapi({ description: 'Whole hours until the daily limits start again at 00:00 UTC.' }),
  retryAfterSeconds: z
    .number()
    .int()
    .positive()
    .optional()
    .openapi({ description: 'Seconds until the next request may succeed (matches the `Retry-After` header).' }),
}).openapi('RateLimitErrorResponse');
registry.register('RateLimitErrorResponse', RateLimitErrorResponseSchema);

// --- The erasure and the export of what an app keeps of a wallet address (the rights of the person behind it) ---
const ErasedAddressSchema = z.string().min(1).max(100).openapi({
  description:
    'The wallet address of the person: an EVM address (`0x` and 40 hex digits, in any letter case) or a Solana address. It goes in the body only, never in the path or the query.',
  example: '0x52908400098527886E0F7030069857D2E4169EE7',
});

const AddressEraseRequestSchema = z
  .object({
    address: ErasedAddressSchema,
    block: z.boolean().optional().default(false).openapi({
      description:
        'Refuse the syncs of transactions from the address from now on (`403 address_blocked`). The app keeps only a keyed hash of the address for that, never the address.',
    }),
    dryRun: z
      .boolean()
      .optional()
      .default(false)
      .openapi({ description: 'Only count what would be erased; nothing is erased or blocked.' }),
  })
  .strict()
  .openapi('AddressEraseRequest');
registry.register('AddressEraseRequest', AddressEraseRequestSchema);

/** A count of the invoices that keep an address in one of the ways they do. */
const invoicesThat = (what: string) =>
  z
    .number()
    .int()
    .openapi({ description: `Invoices that ${what}.` });
/** What an erasure and an export say of the invoices of a Payments app, which neither of them touches. */
const invoicesKeepingAddress = (when = '') => ({
  invoices: z
    .object({
      refunds: invoicesThat('sent a refund to the address'),
      paid: invoicesThat('were paid, from this address or from another one'),
      transfers: invoicesThat('got money that paid nothing'),
      open: invoicesThat('can still be paid'),
      sanctions: invoicesThat(
        'were closed without a payment, and a check found the address on a sanctions list or under a special measure',
      ),
      unpaid: invoicesThat('were closed without a payment, and there is no more to them'),
    })
    .nullable()
    .optional()
    .openapi({
      description: `How many invoices of the app keep the address, each counted once, by the first of these that is true of it; \`null\` where the app has more invoices than one request can search${when}. Left out by older versions of Quasar.`,
    }),
  notice: z
    .string()
    .nullable()
    .optional()
    .openapi({
      description: `What stays in the invoices and how it is copied or taken out, in words; \`null\` where no invoice keeps the address${when}. Left out by older versions of Quasar.`,
    }),
});

const AddressErasureSchema = z
  .object({
    erasure: z.string().nullable().openapi({
      description:
        'The ID of the record in `address_erasures`; `null` in a dry run or when nothing matched and no new block was added (counted in the daily counter instead).',
    }),
    transactions: z
      .number()
      .int()
      .openapi({ description: 'The transactions that name the address and are erased (in a dry run, would be).' }),
    deliveries: z.number().int().openapi({ description: 'Their webhook deliveries, erased with them.' }),
    keptPayments: z.number().int().openapi({
      description: 'Payments of invoices and refunds that name the address: accounting records, which stay.',
    }),
    keptReason: z
      .enum(['invoice_records'])
      .nullable()
      .openapi({ description: '`invoice_records` while `keptPayments` stay; otherwise `null`.' }),
    blocked: z.boolean().openapi({ description: 'Whether the app refuses the syncs of the address now.' }),
    dryRun: z.boolean().openapi({ description: 'Whether this was a dry run.' }),
    erasedAt: z
      .string()
      .nullable()
      .openapi({ description: 'When the address was erased (ISO 8601); `null` in a dry run.' }),
    listedAt: z.string().nullable().openapi({
      description:
        "Since when the app's own denied list holds the address, or `null` when it does not (an erasure leaves that list to the merchant).",
    }),
    logged: z.boolean().openapi({
      description: "Whether the app's change log keeps an addition or removal of the address on its denied list.",
    }),
    ...invoicesKeepingAddress(),
  })
  .openapi('AddressErasure');
registry.register('AddressErasure', AddressErasureSchema);

const AddressExportRequestSchema = z
  .object({
    address: ErasedAddressSchema,
    cursor: z
      .string()
      .min(1)
      .max(500)
      .optional()
      .openapi({ description: 'The `next` of the page before; none for the first page.' }),
  })
  .strict()
  .openapi('AddressExportRequest');
registry.register('AddressExportRequest', AddressExportRequestSchema);

const ExportedDeliverySchema = z
  .object({
    id: z.string(),
    eventType: z.string().openapi({ description: 'The webhook event the delivery carried.' }),
    txKey: z.string().openapi({ description: 'The key of its transaction.' }),
    httpStatus: z.string().nullable().openapi({ description: 'The HTTP status the endpoint answered.' }),
    success: z.boolean().openapi({ description: 'Whether the endpoint took it.' }),
    attempts: z.string().nullable().openapi({ description: 'How many times it was sent.' }),
    requestPayload: z.unknown().openapi({ description: 'The body sent to the endpoint.' }),
    createdAt: z.string().openapi({ description: 'When it was recorded (ISO 8601).' }),
  })
  .openapi('ExportedDelivery');
registry.register('ExportedDelivery', ExportedDeliverySchema);

const DeniedListSectionSchema = z
  .object({
    entry: z
      .object({
        app: z.string(),
        namespace: z.enum(['eip155', 'solana']),
        address: z.string(),
        addedAt: z.string(),
      })
      .nullable(),
    history: z.array(z.object({ change: z.enum(['added', 'removed']), at: z.string() })),
    notice: z.string(),
  })
  .openapi('AddressDeniedListSection', {
    description:
      "What the app's own denied list and its change log keep of the address, on the first page of an export only.",
  });
registry.register('AddressDeniedListSection', DeniedListSectionSchema);

const AddressExportSchema = z
  .object({
    export: z.string().nullable().openapi({
      description:
        'The ID of the record of this page in `address_erasures`, or `null` when nothing matched or the same page was already exported within 24 hours (counted in the daily counter instead).',
    }),
    transactions: z
      .array(
        TransactionSchema.and(
          z.object({
            kept: z.boolean().openapi({
              description: 'Whether an erasure keeps this transaction: a payment of an invoice or a refund.',
            }),
          }),
        ),
      )
      .openapi({
        description:
          'The transactions that name the address, oldest first, with the fields of the history; at most 500 a page.',
      }),
    deliveries: z
      .array(ExportedDeliverySchema)
      .openapi({ description: 'The webhook deliveries of these transactions, as they were sent.' }),
    next: z.string().nullable().openapi({ description: 'The cursor of the next page; `null` on the last one.' }),
    total: z
      .number()
      .int()
      .nullable()
      .openapi({ description: 'How many transactions name the address, on the first page only; `null` after it.' }),
    deniedList: DeniedListSectionSchema.nullable(),
    ...invoicesKeepingAddress(', and on every page after the first'),
  })
  .openapi('AddressExport');
registry.register('AddressExport', AddressExportSchema);

const AddressRateLimitedSchema = ErrorResponseSchema.extend({
  reason: z.string().optional().openapi({
    description:
      '`address_requests_limited_organization` where all apps of the organization share one hourly limit (Quasar Cloud).',
  }),
  retryAfterSeconds: z.number().int().optional().openapi({
    description: 'Seconds until the app may erase or export again (`address_requests_limited`; matches `Retry-After`).',
  }),
  minutes: z
    .number()
    .int()
    .optional()
    .openapi({ description: 'Whole minutes rounded up until the app may try again.' }),
  limit: z.number().int().optional().openapi({
    description:
      'The hourly limit in Quasar Cloud: 10 for all apps of the organization together, or 60 for each app once the organization has bought quota or TUWA has approved it.',
  }),
}).openapi('AddressRateLimited');
registry.register('AddressRateLimited', AddressRateLimitedSchema);

const AddressBlocksLimitedSchema = ErrorResponseSchema.extend({
  scope: z
    .enum(['app', 'node'])
    .openapi({ description: 'Whether the app block cap (`app`, 100) or the daily node cap (`node`) was reached.' }),
  limit: z.number().int().optional().openapi({ description: 'Per-app block limit (100) when `scope` is `app`.' }),
}).openapi('AddressBlocksLimited');
registry.register('AddressBlocksLimited', AddressBlocksLimitedSchema);

const RetryTrackingResponseSchema = z
  .object({
    success: z.literal(true),
    txKey: z.string().openapi({ description: 'Key of the transaction scheduled for tracking retry.' }),
    message: z.string().openapi({ example: 'Transaction tracking retry scheduled.' }),
  })
  .openapi('RetryTrackingResponse');
registry.register('RetryTrackingResponse', RetryTrackingResponseSchema);

const TestPingResponseSchema = z
  .object({
    success: z.literal(true),
    message: z.string().openapi({ example: 'Engine Connection Verified' }),
    timestamp: z.number().openapi({ description: 'Server Unix timestamp in milliseconds.' }),
    engine: z.object({
      authenticated: z.literal(true),
      publicKey: z.string().nullable().openapi({ description: 'Public key header sent on the request, or `null`.' }),
      remainingQuota: z.number().openapi({ description: 'Remaining quota units for the organization.' }),
      credentialType: z
        .string()
        .nullable()
        .openapi({ description: 'Authenticated credential kind (`public`, `secret`, or `internal`), or `null`.' }),
      environment: z.string().nullable().openapi({ description: 'App environment (`live` or `test`), or `null`.' }),
    }),
  })
  .openapi('TestPingResponse');
registry.register('TestPingResponse', TestPingResponseSchema);

const WebhookRelayReadyEventSchema = z
  .object({
    endpointId: z.string().openapi({ description: 'ID of the active localhost webhook endpoint.' }),
    url: z.string().openapi({ description: 'Configured localhost forwarding URL of the endpoint.' }),
    timestamp: z.number().openapi({ description: 'Unix timestamp in milliseconds when the stream opened.' }),
  })
  .openapi('WebhookRelayReadyEvent');
registry.register('WebhookRelayReadyEvent', WebhookRelayReadyEventSchema);

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

registry.registerPath({
  method: 'post',
  path: PULSAR_SYNC_ENDPOINT,
  summary: 'Sync a transaction',
  description:
    'Sends a transaction created by Pulsar to Quasar, which tracks it on the server until it reaches a final status and then sends the webhooks of the app. Used by `quasar.pulsar.syncCreate`.',
  tags: ['Pulsar'],
  security: [{ [secretKeyAuth.name]: [] }],
  request: {
    body: {
      content: {
        'application/json': {
          schema: CreateTransactionRequestSchema,
        },
      },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Synced; tracking started (`mode: fast`).',
      content: { 'application/json': { schema: SuccessCreateResponseSchema } },
    },
    202: {
      description: 'Synced past the quota of the organization (`mode: lazy`).',
      content: { 'application/json': { schema: SuccessCreateResponseSchema } },
    },
    400: {
      description:
        'The body is not a valid transaction, exceeds the safety limits, or names `adapter: starknet` (Quasar has no Starknet tracker).',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    401: {
      description: 'Missing or invalid key.',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    402: {
      description:
        '`quota_exhausted`: the quota of the organization is used up past the small allowance a sync has (admission also reserves webhook delivery quota for active endpoints; work under way finishes with `mode: lazy` within the allowance).',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    403: {
      description:
        "Public key (read-only), disabled app, app being deleted, or IP address or origin not allowed by the app settings. In Quasar Cloud also an organization whose data processing is not set up (`code: data_processing_required`): transactions are accepted once an owner concludes the Data Processing Addendum, and the standard contractual clauses where they apply, in the dashboard. `address_blocked`: the app erased the data of the sending wallet at its owner's request and refuses its transactions from then on (`POST /v1/engine/pulsar/address/erase` with `block: true`).",
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    422: {
      description:
        'The app has no provider to track this transaction, such as an RPC endpoint, an Alchemy key or a QuickNode key for its chain; nothing is stored. Quasar Cloud tracks transactions only through the providers of the app.',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    429: {
      description:
        "Too many requests per second, or a daily limit of Quasar Cloud (`node_daily_limit`, with `Retry-After`, `reason`, `hours` and `retryAfterSeconds`): `reason` is `organization_daily_limit` when the request does not fit in the organization's own limit, and `node_daily_limit` when it does not fit in the limit such organizations share. Neither applies once the organization has bought quota or TUWA has approved it.",
      content: { 'application/json': { schema: RateLimitErrorResponseSchema } },
    },
  },
});

// Exposes the live tracking retry endpoint so integrators can re-enqueue failed or stuck transactions.
registry.registerPath({
  method: 'post',
  path: `${PULSAR_SYNC_ENDPOINT}/retry/{txKey}`,
  summary: 'Retry transaction tracking',
  description:
    'Re-enqueues a failed transaction, a `Replaced` transaction without a known replacement hash, or a pending transaction stuck for at least 45 minutes. Costs the same quota as a sync once accepted (10 units on a live app, 5 on a test app); a refused call costs nothing. Rate-limited to once per minute per transaction.',
  tags: ['Pulsar'],
  security: [{ [secretKeyAuth.name]: [] }],
  request: {
    params: z.object({
      txKey: z
        .string()
        .min(1)
        .max(256)
        .openapi({ description: 'Unique key (`txKey`) of the transaction to re-track.' }),
    }),
  },
  responses: {
    201: {
      description: 'Tracking retry scheduled.',
      content: { 'application/json': { schema: RetryTrackingResponseSchema } },
    },
    400: {
      description: '`invalid_request`: missing `txKey`.',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    401: {
      description: 'Missing or invalid key.',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    402: {
      description: '`quota_exhausted`: the quota of the organization is used up past the sync allowance.',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    403: {
      description:
        'Public key (read-only), disabled app, app being deleted, IP address or origin not allowed, or `data_processing_required`.',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    404: {
      description: '`transaction_not_found`: this app has no transaction with this `txKey`.',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    409: {
      description:
        '`retry_not_possible`: the transaction is still being tracked (pending less than 45 minutes) or already reached a final `Success` or resolved `Replaced` status.',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    429: {
      description:
        '`retry_too_soon` (retried less than a minute ago), too many requests per second, or `node_daily_limit`.',
      content: { 'application/json': { schema: RateLimitErrorResponseSchema } },
    },
  },
});

registry.registerPath({
  method: 'post',
  path: `${PULSAR_SYNC_ENDPOINT}/{txKey}/hash`,
  summary: 'Send the hash of an EIP-5792 batch',
  description:
    'Sends the hash of the transaction that executed an EIP-5792 batch (`tracker: eip5792`), which was synced by its batch ID. Quasar then tracks the batch on-chain by the hash, like an Ethereum transaction; the record keeps the batch ID as `txKey`. A batch whose hash never arrives is marked `Failed` an hour after it was synced. Used by `quasar.pulsar.syncHash`; `watchBatchHashes` reads the hashes from a Pulsar store.',
  tags: ['Pulsar'],
  security: [{ [secretKeyAuth.name]: [] }],
  request: {
    params: z.object({
      txKey: z
        .string()
        .min(1)
        .max(256)
        .openapi({ description: 'The batch ID, the `txKey` of the transaction (at most 256 characters).' }),
    }),
    body: { content: { 'application/json': { schema: BatchHashRequestSchema } }, required: true },
  },
  responses: {
    200: {
      description: 'The hash is recorded and on-chain tracking started, or Quasar already had it (`duplicate: true`).',
      content: { 'application/json': { schema: BatchHashResponseSchema } },
    },
    400: {
      description: 'The hash is malformed, or the transaction is not an EIP-5792 batch.',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    401: {
      description: 'Missing or invalid key.',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    404: {
      description: 'The app has no transaction with this `txKey`.',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    403: {
      description:
        'Public key (read-only), disabled app, app being deleted, or IP address or origin not allowed by the app settings. In Quasar Cloud also an organization whose data processing is not set up (`code: data_processing_required`): transactions are accepted once an owner concludes the Data Processing Addendum, and the standard contractual clauses where they apply, in the dashboard.',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    409: {
      description: 'The batch has another hash, or it is already final.',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    429: {
      description:
        'Too many requests per second for the app. No daily limit refuses the hash of a batch already tracked.',
      content: { 'application/json': { schema: RateLimitErrorResponseSchema } },
    },
  },
});

registry.registerPath({
  method: 'get',
  path: PULSAR_HISTORY_ENDPOINT,
  summary: 'Read the transaction history',
  description:
    'Returns the transactions of the app, newest first, filtered by every given filter. The pages reach back 10,000 transactions: filter by `status`, `chainId`, `walletAddress` or `txKey` to reach older ones. Used by `quasar.pulsar.getHistory`.',
  tags: ['Pulsar'],
  security: [{ [secretKeyAuth.name]: [] }],
  request: {
    query: z.object({
      page: z.coerce.number().optional().default(1).openapi({ description: 'Page number (1-indexed).', example: 1 }),
      limit: z.coerce
        .number()
        .optional()
        .default(10)
        .openapi({ description: 'Transactions per page, at most 100.', example: 10 }),
      walletAddress: z
        .string()
        .optional()
        .openapi({ description: 'Sender address. EVM addresses match in any letter case, Solana addresses exactly.' }),
      chainId: z.string().optional().openapi({
        description:
          'Chain of the transactions: an EVM chain ID, or a Solana chain ID in either form ("solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp" or "solana:mainnet"), which match the same cluster.',
        example: '1',
      }),
      status: z
        .string()
        .optional()
        .openapi({ description: 'Final status: `Success`, `Failed` or `Replaced`.', example: 'Success' }),
      txKey: z.string().optional().openapi({ description: 'Key of one transaction.' }),
      appName: z
        .string()
        .optional()
        .openapi({ description: 'Application name passed when the transaction was synced.' }),
    }),
  },
  responses: {
    200: {
      description: 'Paginated transaction history.',
      content: { 'application/json': { schema: PaginatedHistoryResponseSchema } },
    },
    400: {
      description:
        '`invalid_status` (not one of the final statuses), `page_too_deep` (a page past the 10,000 transactions the history reaches back).',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    401: {
      description: 'Missing or invalid key.',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    402: {
      description: 'The quota of the organization is used up.',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    403: {
      description:
        'A public key: the history is read with the secret key, from your server. Also a disabled app, an app being deleted, or an IP address or origin not allowed by the app settings.',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    429: {
      description: 'Too many requests per second for the app.',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

const ADDRESS_ERASURE_GUIDE = 'https://github.com/TuwaIO/quasar-community/blob/main/docs/ADDRESS_ERASURE.md';

/** The answers the erasure and the export share, besides their own 200, 400 and 503. */
const addressResponses = (what: 'Erasing' | 'Exporting') => ({
  401: {
    description: 'Missing or invalid key.',
    content: { 'application/json': { schema: ErrorResponseSchema } },
  },
  403: {
    description: `\`secret_key_required\`: a public key. ${what} needs the secret key of the app; call it from your server. Also a disabled app, an app being deleted, or an IP address or origin not allowed by the app settings. Never refused for the quota or for the data processing of the organization.`,
    content: { 'application/json': { schema: ErrorResponseSchema } },
  },
  404: {
    description: '`app_not_found`: the app is gone.',
    content: { 'application/json': { schema: ErrorResponseSchema } },
  },
  409: {
    description: '`app_deleting`: the app is being deleted, and its data with it.',
    content: { 'application/json': { schema: ErrorResponseSchema } },
  },
  429: {
    description:
      '`address_requests_limited`: an app erases or exports at most 10 times a minute. Quasar Cloud also has an hourly limit: 10 for all apps of an organization together, or 60 for each app once the organization has bought quota or TUWA has approved it. Dry runs do not count against the hourly limit. A refused request erased and exported nothing and is not queued: send it again after the time in `retryAfterSeconds`, `minutes` and the `Retry-After` header. Also too many requests per second for the app.',
    content: { 'application/json': { schema: AddressRateLimitedSchema } },
  },
});

registry.registerPath({
  method: 'post',
  path: '/v1/engine/pulsar/address/erase',
  summary: 'Erase a wallet address',
  description: `Erases what the app keeps of a wallet address when the person behind it asks to be forgotten (GDPR Article 17): the transactions that name it (as the sender, the recipient, the smart account or the contract, or in the call data, the instructions of a Solana transaction, the title, the description, the payload or the error) and their webhook deliveries. Payments of invoices and refunds that name it stay as accounting records (\`keptPayments\`). The invoices of a Payments app stay as they are: \`invoices\` counts those that keep the address and \`notice\` says what that means. With \`block: true\` the app also refuses the syncs of the address from then on; \`dryRun: true\` only counts what would go. Free: an erasure costs no quota. An erasure runs 30 seconds at most; an app that keeps more is erased by the operator, as [the erasure guide](${ADDRESS_ERASURE_GUIDE}) describes. Each erasure is recorded, never with the address.`,
  tags: ['Pulsar'],
  security: [{ [secretKeyAuth.name]: [] }],
  request: {
    body: { content: { 'application/json': { schema: AddressEraseRequestSchema } }, required: true },
  },
  responses: {
    200: {
      description: 'Erased, or counted in a dry run.',
      content: { 'application/json': { schema: AddressErasureSchema } },
    },
    400: {
      description:
        '`invalid_request` (the body names `address` and, as `true` or `false`, `block` and `dryRun`, nothing else; `issues` says what is wrong) or `address_invalid` (neither an EVM nor a Solana address).',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    ...addressResponses('Erasing'),
    409: {
      description:
        '`app_deleting`: the app is being deleted, and its data with it. `address_blocks_limited` (`scope: app` or `node`): the app reached 100 blocked addresses or the daily node block budget was reached; nothing was erased and the address was not blocked (call again with `block: false` to erase immediately without blocking).',
      content: { 'application/json': { schema: z.union([ErrorResponseSchema, AddressBlocksLimitedSchema]) } },
    },
    503: {
      description:
        '`erase_too_large`: nothing was erased, because the app keeps too many transactions to erase the address within 30 seconds; the operator erases it by hand.',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

registry.registerPath({
  method: 'post',
  path: '/v1/engine/pulsar/address/export',
  summary: 'Export a wallet address',
  description: `Gives a copy of what the app keeps of a wallet address, for the person behind it (GDPR Articles 15 and 20), a page at a time: the transactions that name it, found exactly as an erasure finds them, with their webhook deliveries, and whether an erasure would keep each one. The invoices of a Payments app are not in it: \`invoices\` counts those that keep the address and \`notice\` says how to get a copy of what they keep. Ask for the next page with the \`next\` of the page before, until it is \`null\`. An export gives at most 10,000 transactions; each page takes one of the app's 10 erasures and exports per minute (and one of the hourly limit in Quasar Cloud) and runs 30 seconds at most. A larger export is done by the operator, as [the erasure guide](${ADDRESS_ERASURE_GUIDE}) describes. Free: an export costs no quota. Each page that finds data is recorded, never with the address; empty pages and identical repeats within 24 hours increment the daily counter instead.`,
  tags: ['Pulsar'],
  security: [{ [secretKeyAuth.name]: [] }],
  request: {
    body: { content: { 'application/json': { schema: AddressExportRequestSchema } }, required: true },
  },
  responses: {
    200: {
      description: 'A page of the export.',
      content: { 'application/json': { schema: AddressExportSchema } },
    },
    400: {
      description:
        '`invalid_request` (the body names `address` and, after the first page, `cursor`, nothing else; `issues` says what is wrong), `address_invalid` (neither an EVM nor a Solana address) or `invalid_cursor` (a cursor other than the `next` of a page).',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    ...addressResponses('Exporting'),
    503: {
      description:
        '`export_too_large`: more than 10,000 transactions name the address, or reading them takes longer than 30 seconds; the operator exports them by hand.',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

registry.registerPath({
  method: 'get',
  path: '/v1/engine/monitoring/health',
  summary: 'Check the health of the API',
  description: 'Public, without a key. Used by `preFlightTxCheck` from `@tuwaio/quasar-sdk/react`.',
  tags: ['Monitoring'],
  responses: {
    200: {
      description: 'The database and Redis respond.',
      content: { 'application/json': { schema: HealthResponseSchema } },
    },
    503: {
      description: 'The primary database or Redis does not respond.',
    },
  },
});

// Verifies API key connectivity and returns credential kind, environment, and remaining quota.
registry.registerPath({
  method: 'get',
  path: '/v1/engine/test-ping',
  summary: 'Verify API key connectivity',
  description:
    'Confirms that a public or secret key reaches the engine and returns its credential type, app environment, and remaining organization quota. Uses 0.01 quota units per call.',
  tags: ['Monitoring'],
  security: [{ [secretKeyAuth.name]: [] }, { [publicKeyAuth.name]: [] }],
  responses: {
    200: {
      description: 'Authenticated engine connection details.',
      content: { 'application/json': { schema: TestPingResponseSchema } },
    },
    401: {
      description: '`missing_api_key` or `invalid_api_key`.',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    402: {
      description: '`quota_exhausted`: the quota of the organization is used up.',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    403: {
      description: 'Disabled app, app being deleted, or IP address or origin not allowed by the app settings.',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    429: {
      description: 'Too many requests per second or daily limit.',
      content: { 'application/json': { schema: RateLimitErrorResponseSchema } },
    },
  },
});

// Documents the SSE local webhook relay stream consumed by `quasar-sdk listen`.
registry.registerPath({
  method: 'get',
  path: '/v1/engine/webhooks/listen',
  summary: 'Stream localhost webhooks over SSE',
  description:
    'Server-Sent Events stream for the local webhook relay (`npx @tuwaio/quasar-sdk listen`). Authenticates with the signing secret of an active `localhost` webhook endpoint in the `x-webhook-secret` header (never in the URL). Emits an initial `ready` event, forwarded webhook deliveries, periodic heartbeats, and a `revoked` event if the secret is rolled or the endpoint is disabled. Streams close after 1 hour at most; at most 3 concurrent listeners per endpoint.',
  tags: ['Webhooks'],
  security: [{ [webhookSecretAuth.name]: [] }],
  responses: {
    200: {
      description: 'Server-Sent Events stream (`ready`, webhook delivery, and `revoked` events).',
      content: { 'text/event-stream': { schema: WebhookRelayReadyEventSchema } },
    },
    401: {
      description: 'Missing, malformed (must start with `whsec_`), invalid, or inactive localhost signing secret.',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    429: {
      description:
        '`rate_limited`: more than 10 invalid signing secret attempts from one address in 10 minutes, or the endpoint already has 3 active listeners.',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

registerPayments(registry, secretKeyAuth.name);

// ---------------------------------------------------------------------------
// Generate & Write
// ---------------------------------------------------------------------------
const generator = new OpenApiGeneratorV31(registry.definitions);

const document = generator.generateDocument({
  openapi: '3.1.0',
  info: {
    title: 'TUWA Quasar API',
    version: '1.0.0',
    // Self-hosted servers enable Payments via PAYMENTS_MODE (on | admin); the former PAYMENTS_ENABLED flag is ignored.
    description:
      "The endpoints of the Quasar API that `@tuwaio/quasar-sdk` calls: syncing Pulsar transactions (EVM and Solana), which Quasar then tracks on the server, and reading their history; and, for a Payments app, invoices and refunds paid in crypto straight to your wallets, with the checkout that the buyer's browser calls with a checkout token. Quasar Cloud serves it at `https://api.tuwa.io`; a self-hosted Quasar server serves the same endpoints at its own URL (Payments where it runs with `PAYMENTS_MODE=on` or `PAYMENTS_MODE=admin`).",
    contact: {
      name: 'TUWA Team',
      url: 'https://github.com/TuwaIO',
    },
    license: {
      name: 'Apache-2.0',
      url: 'https://www.apache.org/licenses/LICENSE-2.0',
    },
  },
  servers: [
    {
      url: BASE_API_URL,
      description: 'Quasar Cloud',
    },
  ],
  tags: [
    {
      name: 'Pulsar',
      description: 'Transaction sync and history.',
    },
    {
      name: 'Invoices',
      description:
        'Invoices of a Payments app: issue, read, cancel, accept a payment that needs review, correct, documents, quotes and methods.',
    },
    {
      name: 'Refunds',
      description:
        "Refunds sent from your wallet, verified by Quasar, with credit notes.\n\n**Senders on a sanctions list.** Quasar Cloud screens the wallets that pay every app (AML mode `block`); an app of a self-hosted node chooses its mode: `block`, `flag` or `off`. When the screening of a wallet that sent a payment or a transfer finds it on a sanctions list (Quasar's copy of the OFAC list, the Chainalysis sanctions oracle, or the GoPlus signal `sanctioned` while the app's signals count it), Quasar refuses to refund that payment or transfer, to that wallet or to any other address, and to accept a payment from it that waits for review. This holds in every AML mode. In a mode that screens, Quasar decides by a screening made when the request comes: once the wallet is no longer on a list, refunds and acceptance work as usual. With AML screening off, Quasar screens nothing and goes by what earlier screenings of the app found: a wallet they found on a sanctions list gets no refund and no acceptance until screening is on again and finds it on no list. The refusal is `409` with the code `sender_sanctioned`. While a source that could find a sanction does not answer, an earlier finding still refuses, and a request without one may wait: `409` with the code `screening_unavailable`. Quasar does not report anything to OFAC for you: if US sanctions bind you, the law may require you to block such funds and report them to OFAC within 10 business days. Ask your lawyer what applies to you.\n\n**Transfers whose sender Quasar cannot tell.** When coin reaches the invoice's own address or your payout wallet inside a contract call, Quasar cannot tell who sent it, so it puts the invoice on review and screens the addresses that its transaction shows instead: the address that sent the transaction, the address it was sent to (except the EntryPoint contracts of ERC-4337) and the smart accounts of its user operations, up to 10 of them. More coin in the same asset that arrives this way while the invoice is on review joins the coin on review: its transaction is screened as it arrives, and `invoice.needs_review` is sent again, a new event with its own `id` and `seq`, whose `amountPaid` is the new total on review and whose `data.review` names the transaction of that coin and the addresses it shows (`txHash` is `null` when Quasar found the coin by the balance of the address and not by a transaction). You accept all of the coin on review together, except that when several transfers are on review, you may leave out those whose transaction shows an address on a sanctions list and accept the rest. At least one transfer must remain: leaving out all of them is refused (`409` with the code `no_coin_to_accept`), and leaving out a transfer without a standing sanctions finding is refused (`409` with the code `coin_cannot_be_excluded`). A left-out coin is recorded in the invoice ledger as not credited, stays out of the receipt, and is not sent back through Quasar; while that address is on a sanctions list, Quasar leaves it out of collections. When you accept the remaining coin, Quasar screens the transactions of all of it again and records each address with its role. If any of them is on a sanctions list, the acceptance is refused while the address is there (`409` with the code `arrival_sanctioned`). When a transaction holds user operations of more than 10 smart accounts, its screening cannot be complete, and the acceptance is refused in every AML mode that screens (`409` with the code `arrival_screening_incomplete`): you can mark the coin as not a payment for the invoice in the dashboard, which does not move it. Other findings are recorded with the role of the address and do not stop the acceptance. The invoice carries `reviewVersion`, which changes whenever what is on review changes. An acceptance names the `reviewVersion` it was decided on (`400` without it), and one that names an older one is refused (`409` with the code `review_changed`), also when coin joins while the acceptance screens the addresses: read the invoice again and decide on what is on review now. With AML screening off, Quasar records the addresses with their roles and screens none of them: a sanctions finding recorded while the app screened still refuses the acceptance, until screening is on again and finds the address on no list. Coin whose transaction Quasar cannot find is not screened.",
    },
    {
      name: 'Checkout',
      description: "The buyer's browser, with the checkout token of an invoice (no key).",
    },
    {
      name: 'Webhooks',
      description: 'Payment events (`payments.v1`) sent to your endpoints.',
    },
    {
      name: 'Monitoring',
      description: 'Health of the API.',
    },
  ],
});

// A component that took the description of a field using it misdescribes every other place it is used
const misdescribed = Object.entries(document.components?.schemas ?? {}).flatMap(([name, component]) => {
  const declared = declaredComponents.get(name);
  if (!declared || '$ref' in component) return [];
  const own = getOpenApiMetadata(declared).description;
  return component.description === own
    ? []
    : [`  ${name}: ${JSON.stringify(component.description)} instead of ${JSON.stringify(own)}`];
});
if (misdescribed.length > 0) {
  console.error(
    `✖ These components carry the description of a field that uses them. Describe such a field elsewhere, never as \`Component.optional().openapi({ description })\`:\n${misdescribed.join('\n')}`,
  );
  process.exit(1);
}

const yamlOutput = YAML.stringify(document, { lineWidth: 120 });

// The fields of a refusal lie in `error` next to its code. `details` is where the SDK gathers them: whoever reads the
// answer without the SDK finds no such field
const gathered = [...new Set(JSON.stringify(document).match(/\bdetails\.[a-zA-Z]+/g))];
if (gathered.length > 0) {
  console.error(`✖ Name a field of a refusal as it is answered, \`error.<field>\`, not \`${gathered.join('`, `')}\`.`);
  process.exit(1);
}
const outputPath = process.argv[2]
  ? path.resolve(process.argv[2])
  : path.resolve(__dirname, '..', '..', 'docs', 'apps', 'docs-hub', 'public', 'quasar-openapi.yaml');

if (!fs.existsSync(path.dirname(outputPath))) {
  console.error(
    `✖ ${path.dirname(outputPath)} does not exist. Clone TuwaIO/docs next to this repository or pass a path.`,
  );
  process.exit(1);
}
fs.writeFileSync(outputPath, yamlOutput, 'utf-8');

console.log(`✅ OpenAPI spec generated → ${path.relative(process.cwd(), outputPath)}`);
