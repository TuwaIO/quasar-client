/**
 * @file The Payments API (`/v1/payments`, secret key) and the checkout API (`/v1/payments/checkout/:token`, checkout
 * token) in the OpenAPI description, and the `payments.v1` webhook. Every response schema is checked against the type
 * `@tuwaio/quasar-sdk` returns for it (phantom type checks), so the description and the SDK cannot drift apart.
 */

import type { OpenAPIRegistry, RouteConfig } from '@asteasolutions/zod-to-openapi';
import { z } from 'zod';

import type {
  ArrivalScreeningIncomplete,
  Invoice,
  InvoiceArrivalAddress,
  InvoiceAttempt,
  InvoiceCorrection,
  InvoiceDetails,
  InvoiceDocumentRef,
  InvoiceLedger,
  InvoiceOtherAsset,
  InvoicePayment,
  InvoicePaymentsAml,
  InvoiceSeller,
  InvoiceTransfersPastCap,
  InvoiceUnverifiedArrival,
  InvoiceWalletConfirmation,
  InvoiceWithCheckout,
  PaymentMethod,
  PaymentQuote,
  PaymentsList,
  PaymentWebhookEvent,
  PaymentWebhookExcludedArrival,
  Refund,
  RefundPreview,
  RefundStart,
  UnmatchedTransfer,
} from '../../packages/quasar-sdk/src';
import type {
  CheckoutPayment,
  CheckoutQuote,
  CheckoutRejectedPayment,
  CheckoutReview,
  CheckoutStatusEvent,
  CheckoutView,
  PayerProofConfirmation,
  PayerProofMessage,
} from '../../packages/quasar-sdk/src/checkout';

/**
 * The fields of a type its description leaves out. The checks against `z.ZodType` let an optional field pass, so one that Quasar
 * sends stood in the SDK and not in the description: {@link NOTHING} fits only when none is left out.
 */
type LeftOut<Type, Schema extends z.ZodTypeAny> = { [Field in Exclude<keyof Type, keyof z.infer<Schema>>]: never };
const NOTHING = {};
/** `true` when a description names every value of a union; otherwise the values it leaves out, which `true` does not fit. */
type NamesAll<Union, Named> = [Exclude<Union, Named>] extends [never] ? true : Exclude<Union, Named>;

const P = '/v1/payments';
const dateTime = (description: string) => z.string().openapi({ format: 'date-time', description });
const money = (description: string) => z.string().openapi({ description, example: '49.00' });
/**
 * For the texts of an invoice where a shop says in its own words what it sells and to whom. It names the cloud, as one
 * reference serves both editions: a node of one's own has no such addendum.
 */
const NO_SPECIAL_CATEGORIES =
  "In TUWA Quasar Cloud, write nothing here about a buyer's health or other special categories of personal data: the Data Processing Addendum does not allow it.";

/**
 * Registers the schemas, routes and webhook of Payments.
 *
 * @param registry - The registry of the description.
 * @param secretKey - Name of the secret key security scheme.
 */
export function registerPayments(registry: OpenAPIRegistry, secretKey: string): void {
  // -------------------------------------------------------------------------
  // Enums and shared parts
  // -------------------------------------------------------------------------
  const Currency = z.enum(['USD', 'EUR']).openapi('PaymentsCurrency', { description: 'Fiat currency.' });
  const Locale = z
    .enum(['en', 'uk', 'zh-CN', 'es', 'it', 'de'])
    .openapi('InvoiceLocale', { description: 'Language of the invoice, its documents and emails.' });
  const TaxCategory = z.enum(['S', 'Z', 'E', 'AE', 'K', 'G', 'O']).openapi('TaxCategory', {
    description:
      'VAT category (EN 16931 UNCL5305): `S` standard, `Z` zero rated, `E` exempt (needs a reason: `taxExemptionReason`, or the one in the settings of the app), `AE` reverse charge, `K` intra-community, `G` export, `O` outside the scope of VAT.',
  });
  const InvoiceStatus = z
    .enum([
      'open',
      'processing',
      'paid',
      'underpaid',
      'needs_review',
      'partially_refunded',
      'refunded',
      'expired',
      'cancelled',
    ])
    .openapi('InvoiceStatus', {
      description:
        "`open` until paid; `processing` while a payment is confirmed; `paid`, `underpaid` (the buyer may top it up), `needs_review` (the merchant accepts the payment or refunds it; the money is already in the merchant's wallet, the status does not mean that TUWA has it), `partially_refunded`, `refunded`; `expired` or `cancelled` without a payment (`expired` up to 30 minutes after `dueAt` while a payment sent before it confirms; a payment that still arrives later makes it `needs_review`, `late`).",
    });
  const Environment = z.enum(['live', 'test']).openapi('PaymentsEnvironment', {
    description: 'Live or test: the key that issued it decides. Test invoices are paid on test networks.',
  });

  const PaymentsError = z
    .object({
      error: z
        .object({
          code: z.string().openapi({ description: 'Stable code, for example `invoice_not_found`.' }),
          message: z.string(),
          issues: z
            .array(z.object({ path: z.string(), message: z.string() }))
            .optional()
            .openapi({ description: 'The fields at fault of an `invalid_request`, for example `buyer.country`.' }),
        })
        .catchall(z.unknown()),
    })
    .openapi('PaymentsError', {
      description:
        'A refused Payments call: `{ error: { code, message, issues?, … } }` with its HTTP status. Its other fields, such as `reason` or `refundId`, lie in `error` next to `code` and `message`, and the responses name them `error.<field>`; a `QuasarSDKError` of `@tuwaio/quasar-sdk` holds them in `details`.',
    });
  registry.register('PaymentsError', PaymentsError);
  const refused = (description: string) => ({
    description,
    content: { 'application/json': { schema: PaymentsError } },
  });
  // The engine checks the key and the app before the Payments API answers, and refuses in the shape of its other routes
  const KeyRefusal = z
    .object({
      statusCode: z.number().int(),
      code: z.string().openapi({
        description:
          'Stable code to branch on. `401`: `missing_api_key`, `invalid_api_key`, `organization_not_found`. `403`: `public_key_read_only`, `app_disabled`, `app_deleting`, `ip_not_allowed`, `origin_not_allowed`, `data_processing_required`. `429`: `rate_limited`, `too_many_invalid_keys`, `node_daily_limit`. `503`: `quota_unavailable`, `rate_limiter_unavailable`, `temporarily_unavailable`.',
      }),
      error: z.string().openapi({ description: 'The phrase of the status, for example `Forbidden`.' }),
      message: z.string().openapi({ description: 'What happened and what to do.' }),
    })
    .openapi('KeyRefusal', {
      description:
        'A refusal of the key or the app before the Payments API answers: `401` for a missing or unknown key; `403` for a public key on a write, a disabled app, an app being deleted, or an IP address or origin the app does not allow.',
    });
  registry.register('KeyRefusal', KeyRefusal);

  const Buyer = z
    .object({
      name: z.string().optional(),
      email: z.string().optional().openapi({
        description:
          'Quasar Cloud sends the invoice, receipt and credit notes to it while the organization has quota and stays within 1,000 buyer emails per 24 hours; skipped emails are recorded as `email.skipped` in the invoice ledger and are not resent automatically.',
      }),
      addressLine1: z.string().optional(),
      addressLine2: z.string().optional(),
      postalCode: z.string().optional(),
      city: z.string().optional(),
      region: z.string().optional(),
      country: z.string().optional().openapi({ description: 'ISO 3166-1 alpha-2, for example `DE`.' }),
      registrationNumber: z.string().optional(),
      taxId: z.string().optional().openapi({ description: 'Needed for a reverse-charge invoice.' }),
      externalId: z.string().optional().openapi({ description: 'Your ID of the buyer; filter invoices by it.' }),
    })
    .openapi('Buyer', {
      description:
        'The buyer (EN 16931 BT-44 to BT-55). An e-invoice is issued only when the fields it needs are there; otherwise the invoice is a plain PDF and `eInvoiceSkipped` names what was missing.',
    });

  const LineInput = z
    .object({
      name: z.string().openapi({ description: `At most 200 characters. ${NO_SPECIAL_CATEGORIES}` }),
      description: z
        .string()
        .optional()
        .openapi({ description: `At most 1,000 characters. ${NO_SPECIAL_CATEGORIES}` }),
      quantity: z.string().optional().openapi({ description: 'Defaults to `1`.' }),
      unitPrice: money('Price of one unit in the invoice currency.'),
      taxCategory: TaxCategory.optional(),
      taxRate: z.string().optional().openapi({ description: 'VAT rate in percent, for example `21`.' }),
      unitCode: z.string().optional().openapi({ description: 'UN/ECE Recommendation 20 unit code (`C62`, `HUR`).' }),
    })
    .openapi('InvoiceLineInput');

  const terms = {
    lineItems: z.array(LineInput).optional().openapi({
      description:
        'The lines, 1 to 100; or give `amount`. All the text the invoice prints is at most 20,000 characters in total: the names and descriptions, `notes`, `buyerReference`, `orderReference`, `taxExemptionReason` and the buyer.',
    }),
    amount: money('A total as one line; or give `lineItems`.').optional(),
    description: z
      .string()
      .optional()
      .openapi({ description: `Name of the \`amount\` line. ${NO_SPECIAL_CATEGORIES}` }),
    currency: Currency.optional(),
    locale: Locale.optional(),
    buyer: Buyer.optional(),
    expectedPayer: z.string().optional().openapi({ description: 'CAIP-10 account you expect to pay.' }),
    buyerReference: z.string().optional().openapi({ description: 'BT-10.' }),
    orderReference: z.string().optional().openapi({ description: 'BT-13.' }),
    metadata: z
      .record(z.string(), z.unknown())
      .optional()
      .openapi({ description: 'Your data, at most 8 KiB as JSON.' }),
    successUrl: z.string().optional(),
    cancelUrl: z.string().optional(),
    notes: z
      .string()
      .optional()
      .openapi({ description: `Printed on the invoice. At most 2,000 characters. ${NO_SPECIAL_CATEGORIES}` }),
    pricesIncludeTax: z.boolean().optional(),
    reverseCharge: z.boolean().optional(),
    taxExemptionReason: z.string().optional().openapi({
      description:
        'Why the lines of category `E` are exempt from tax, printed on the invoice; at most 500 characters. Without it the invoice takes the reason from the settings of the app (Business & documents), if the default tax category there is `E`. An invoice with lines of category `E` and no reason from either is refused with `exemption_reason_required`.',
    }),
  };

  // -------------------------------------------------------------------------
  // Invoices
  // -------------------------------------------------------------------------
  const InvoiceLine = z.object({
    name: z.string(),
    description: z.string().optional(),
    quantity: z.string(),
    unitPrice: z.string(),
    taxCategory: TaxCategory,
    taxRate: z.string(),
    net: z.string(),
    unitCode: z.string().optional(),
  });

  const text = z.string().nullable().optional();
  const InvoiceSeller = z
    .object({
      legalName: text,
      tradingName: text,
      address: text.openapi({ description: 'The postal address as one text, as the checkout shows it.' }),
      addressLine1: text,
      addressLine2: text,
      postalCode: text,
      city: text,
      country: text.openapi({ description: 'ISO 3166-1 alpha-2.' }),
      registrationNumber: text,
      taxId: text,
      supportEmail: text,
      website: text,
    })
    .openapi('InvoiceSeller', {
      description:
        "The seller as printed, from the app's payment settings when the invoice was issued. Invoices issued before the address had its parts carry only `address`.",
    });
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _checkSeller: z.ZodType<InvoiceSeller> = InvoiceSeller;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _wholeSeller: LeftOut<InvoiceSeller, typeof InvoiceSeller> = NOTHING;

  const InvoicePaymentsAml = z.object({
    status: z.string(),
    reasons: z.array(z.string()),
    coverage: z.string().nullable(),
    screeningIncomplete: z
      .object({
        accounts: z.number().int().openapi({ description: 'How many wallets the payment came from.' }),
        limit: z.number().int().openapi({ description: 'How many of them Quasar screens.' }),
      })
      .optional()
      .openapi({
        description:
          'Set when a payment came from more wallets than Quasar screens, with or without `reasons`: the others were not screened, so the `status` is never `passed`. In the AML mode that blocks, the payment waits for your review: check the wallets yourself (`senders` of `payments`). Absent when every wallet was screened.',
      }),
  });
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _checkInvoicePaymentsAml: z.ZodType<InvoicePaymentsAml> = InvoicePaymentsAml;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _wholeInvoicePaymentsAml: LeftOut<InvoicePaymentsAml, typeof InvoicePaymentsAml> = NOTHING;

  const Invoice = z
    .object({
      id: z.string(),
      object: z.literal('invoice'),
      number: z.string().nullable().openapi({ description: 'Series number; `TEST-` for test invoices.' }),
      status: InvoiceStatus,
      environment: Environment.nullable(),
      currency: Currency,
      locale: Locale.nullable(),
      issuedAt: dateTime('When it was issued.').nullable(),
      issuedBy: z.enum(['api', 'dashboard']).optional().openapi({
        description:
          'Where the invoice was issued: `api` with the secret key of the app, `dashboard` by a person in the dashboard or the admin panel. Of an invoice that replaces another (`replaces`) it says where the first one of the chain was issued, not who corrected it: a correction changes the buyer, never the lines, the amounts or the `metadata`. Left out when that is not known. No field means unknown, never `api`.',
      }),
      supplyDate: dateTime('Date of supply (BT-72).').nullable(),
      dueAt: dateTime(
        'When it stops being payable. A payment Quasar learned of before it (handed over to `/submit`, sent through the `paymaster` route after `relay/authorize`, or a Solana Pay transfer in a block before it: an invoice quoted in a Solana method stays open until Quasar has read its Solana Pay reference at least 30 seconds past `dueAt`) may still confirm for up to 30 minutes after it: the invoice stays payable meanwhile, so `expired` and the `invoice.expired` webhook can come up to 30 minutes after `dueAt`. Confirmed in time, it pays the invoice as usual, except in an asset not pegged to the invoice currency when its block is more than 60 seconds past the end of the locked quote (`needs_review`, `quote_expired`). A payment handed over after `dueAt`, or one that confirms after the invoice expired (Quasar reads a payment whose tracker lost sight of it again for 24 hours), needs review as late, with its AML screening.',
      ).nullable(),
      seller: InvoiceSeller.nullable(),
      buyer: Buyer.extend({ companyInvoice: z.boolean().optional() }).nullable(),
      expectedPayer: z.string().nullable(),
      buyerReference: z.string().nullable(),
      orderReference: z.string().nullable(),
      lineItems: z.array(InvoiceLine),
      pricesIncludeTax: z.boolean().nullable(),
      subtotal: money('Total without VAT.'),
      taxTotal: money('VAT.'),
      rounding: money('Rounding.'),
      total: money('Total to pay.'),
      taxBreakdown: z.array(
        z.object({ taxCategory: TaxCategory, taxRate: z.string(), taxable: z.string(), tax: z.string() }),
      ),
      notes: z.string().nullable(),
      reverseCharge: z.boolean().nullable(),
      taxExemptionReason: z.string().nullable(),
      metadata: z.record(z.string(), z.unknown()).nullable(),
      successUrl: z.string().nullable(),
      cancelUrl: z.string().nullable(),
      checkoutToken: z.string().nullable().openapi({
        description: 'The checkout token while the invoice can be paid (`open`, `processing`, `underpaid`).',
      }),
      payUrl: z
        .string()
        .nullable()
        .openapi({ description: 'The payment page while it can be paid: the link its emails carry.' }),
      receivingAddress: z.string().nullable().optional().openapi({
        description:
          "The address of its own the invoice is paid to (ERC-5564), on the networks the payout wallet's meta-address record names: given at its first quote on one of them and kept for good; only the merchant's keys (from the payout wallet's signature and a password) open it. `null` while it has none: it is paid to the wallets of its methods. Left out by Quasar versions before invoice addresses.",
      }),
      quote: z
        .object({
          methodId: z.string().nullable(),
          payer: z.string(),
          cryptoAmountExpected: z.string().nullable(),
          amountDue: z.string().nullable().openapi({
            description:
              'What must still arrive while the invoice takes a payment: the whole price, or the rest of an `underpaid` invoice. `null` otherwise.',
          }),
          amountToSend: z.string().nullable().openapi({
            description:
              'What the buyer sends: what must still arrive (the whole price, or the rest of an `underpaid` invoice), grossed up for a transfer fee.',
          }),
          lockedAt: z.string().nullable(),
          expiresAt: z.string().nullable(),
          rate: z.unknown(),
          reference: z.string().nullable(),
        })
        .nullable()
        .openapi({ description: 'The locked quote, once a buyer chose how to pay. Token amounts in base units.' }),
      settlement: z
        .object({
          methodId: z.string().nullable().openapi({
            description: 'The payment method paid with (`GET /methods`): its token and network read `amountPaid`.',
          }),
          chainId: z.string().nullable(),
          txHash: z.string().nullable().openapi({
            description:
              "The last transfer; `payments` of the invoice names them all. One transaction may pay several invoices (an exchange's batch withdrawal to several invoice addresses): it is then the `txHash` of each. `null` for coin that no transaction names: the balance of the invoice's own address showed it (`unverifiedArrivals` lists it with its block).",
          }),
          blockRef: z.string().nullable().openapi({ description: 'Block or slot of the last transfer.' }),
          amountPaid: z.string().nullable().openapi({ description: 'What arrived in all, in base units.' }),
          originWallet: z.string().nullable(),
          paidAt: z.string().nullable(),
          overpaid: z.string().openapi({
            description:
              'Base units received beyond what was due; `refundExcess` says what of them a refund can return.',
          }),
        })
        .nullable()
        .openapi({ description: 'The payment, once there is one.' }),
      reviewReason: z.string().nullable().openapi({
        description:
          "Why the payment waits for you: `overpaid` when the app flags overpayments, `quote_expired` when it arrived after its locked quote expired (in an asset not pegged to the invoice currency, a block more than 60 seconds past the end of the quote), `payment_reverted` when a payment Quasar credited is gone from the chain (the invoice keeps its status: check the transaction, `payment.reverted` names it, the replacement of a corrected invoice is marked too), `refund_reverted` when a confirmed refund of its payment is gone from the chain (`refund.reverted` names it: the refund, what the invoice was refunded and its credit note, if it has one, stay, and Quasar takes no second refund for it: send the money again outside it; `payment_reverted` wins when the payment itself went too). `unverified_arrival` when coin reached the own address of the invoice or your payout wallet inside a contract call (an exchange withdrawal, a Safe, a smart account), which Quasar cannot confirm and which names no sender: check it in a block explorer (at the payout wallet, by its transaction), then accept it; in an AML mode that screens, Quasar screens the addresses its transaction shows instead of a sender (`unverifiedArrivals` of the invoice), and no refund goes back through Quasar without a sender. More such coin that comes at the same address, in the same asset, while the invoice waits for you is added to what is on review, each with its own `invoice.needs_review`. Accepting decides on all of the coin on review together, except that when several transfers are on review you may leave out those whose transaction shows an address on a sanctions list (`excludeArrivals` on `POST /invoices/{id}/accept`) and accept the rest. If it is not the buyer's payment, mark it as not a payment for the invoice in the dashboard (in the admin panel of a self-hosted node; this API has no route for it): Quasar credits nothing and moves nothing, the coin stays where it arrived, and the ledger records the decision (`invoice.arrival_dismissed`, which sends no webhook). The invoice is open again, with no webhook of its own; when its due date has passed it expires at once with `invoice.expired`, and when it was cancelled before the coin came it is cancelled again with a second `invoice.cancelled`. Both carry `data.notAPayment: true`. A transfer Quasar could tie to no invoice never puts the invoice under review: it is an unmatched transfer of its own (`/unmatched-transfers`). A payment under review because it came late (handed over after `dueAt`, or arrived after the invoice expired or was cancelled) has no reason here: the ledger marks it `late` (screened like any payment: a sender the screening blocks waits as an AML review).",
      }),
      reviewVersion: z.string().nullable().openapi({
        description:
          'What the review the invoice waits for you on is at, while it is `needs_review`: send the one you read as `reviewVersion` when you accept the payment. More coin added to what is on review, another payment, a new review after one ended: each changes it, and an acceptance made on another one is refused (`review_changed`), so that nothing is accepted unseen. `null` when the invoice is not under review.',
      }),
      aml: InvoicePaymentsAml.nullable().openapi({
        description:
          'The AML result of the payments, once one was screened: the most serious of the screenings of the wallets they came from (`status`: `passed`, `flagged`, `blocked` or `failed`; `coverage`: what screened that wallet), and in `reasons` the reasons of that screening, then each sanction of another of those wallets or of an earlier part.',
      }),
      receiptNumber: z.string().nullable(),
      eInvoiceSkipped: z.array(z.string()).nullable().openapi({
        description:
          'What the e-invoice lacked when the invoice was issued as a plain PDF, for example `buyer.country`.',
      }),
      refundedTotal: money('Refunded so far.'),
      refundLimit: money(
        'The most all refunds may return together: the total, or for an underpaid invoice that expired the value of what arrived at the quoted rate; once refunded, what all its refunds returned.',
      ),
      refundShort: z.string().optional().openapi({
        description:
          'What refunds that arrived short delivered, of those nothing completes yet: a new refund has that much less to return. With `GET /invoices/{id}` only.',
      }),
      replaces: z.string().nullable(),
      replacedBy: z.string().nullable(),
      createdAt: dateTime('When it was created.'),
      updatedAt: dateTime('When it last changed.'),
    })
    .openapi('Invoice', {
      description:
        'An invoice. Fiat amounts are decimal strings in the invoice currency; token amounts are in base units.',
    });
  // PHANTOM TYPE CHECK: Enforces alignment with the Invoice type of @tuwaio/quasar-sdk
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _checkInvoice: z.ZodType<Invoice> = Invoice;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _wholeInvoice: LeftOut<Invoice, typeof Invoice> = NOTHING;
  registry.register('Invoice', Invoice);

  // A refund in the coin sent from an invoice address pays the gas of its transaction from what the address holds
  const lessFeeSentence =
    "A refund in the network's coin sent from an invoice address without sponsored gas is less what the address sets aside for its network fee, the most that fee can cost; the refund preview says how much.";
  const sendAtMostField = () =>
    z.string().optional().openapi({
      description:
        "For a refund in the network's coin, the most its sender can send, in base units: an invoice address pays the gas of its own transaction from what it holds, so it can send what it holds less that gas. The refund then sends no more, its amount in the invoice currency falls in the same proportion (rounded to the nearest cent), and `networkFee` says what was set aside for the fee; a larger number changes nothing. A refund in a token is refused with `send_at_most_coin_only`, and one that would be worth less than a cent with `nothing_left_after_fee`.",
    });

  const Refund = z
    .object({
      id: z.string(),
      object: z.literal('refund'),
      invoiceId: z.string(),
      status: z.enum(['requested', 'submitted', 'confirmed', 'failed', 'withdrawn']).openapi({
        description:
          '`requested` waits for its transaction; `withdrawn` was taken back before anything was sent for it.',
      }),
      amount: z.string(),
      currency: z.string(),
      mode: z.enum(['fiat_value', 'exact_received', 'excess']).openapi({
        description: `\`fiat_value\` (an amount in the invoice currency at the price of the day), \`exact_received\` (the payment as it came) or \`excess\` (the overpaid excess alone, as it came: no credit note, no refunded total, the invoice keeps its status). ${lessFeeSentence}`,
      }),
      cryptoAmount: z.string().openapi({ description: 'What has to arrive, in base units.' }),
      amountToSend: z.string().optional().openapi({
        description:
          'What to send, in base units, as `instructions.amount` says it: `cryptoAmount`, and for a token that takes a fee on transfers more by that fee, so that `cryptoAmount` arrives.',
      }),
      networkFee: z.string().nullable().optional().openapi({
        description:
          'What was set aside for the network fee of a refund in the coin whose sender pays its gas from what it holds (`sendAtMost`), the most that fee can cost, in base units: `cryptoAmount` is that much less than the refund was priced at. `null` for any other refund.',
      }),
      assetId: z.string(),
      chainId: z.string(),
      to: z.string().openapi({
        description:
          'Where it goes: the address that paid (or sent the unmatched transfer), or the one named instead (`to` of the request). Send it to no other address.',
      }),
      txHash: z.string().nullable(),
      from: z.string().nullable(),
      reason: z.string().nullable(),
      failureReason: z.string().nullable().openapi({
        description:
          'Why it failed. `amount_short_closed` marks a short refund closed without sending the rest (`POST /refunds/{id}/close-short`): `status` stays `failed`, `deliveredCryptoAmount` and `deliveredAmount` record what reached the buyer, and `creditNoteNumber` names the credit note when one was issued.',
      }),
      deliveredCryptoAmount: z.string().optional().openapi({
        description:
          'For a refund that arrived short (`failureReason` `amount_short` or `amount_short_closed`), the token amount that actually reached the buyer, in base units.',
      }),
      deliveredAmount: z.string().optional().openapi({
        description:
          'For a refund that arrived short (`failureReason` `amount_short` or `amount_short_closed`), the value of what reached the buyer in the invoice currency. Omitted for `excess` and unmatched-transfer refunds.',
      }),
      replacedBy: z.string().nullable().optional().openapi({
        description: 'The transaction that took the place of a cancelled one, when Quasar knows it.',
      }),
      creditNoteNumber: z.string().nullable().openapi({
        description:
          'Its credit note, once confirmed or once a short refund is closed without sending the rest (`amount_short_closed`); none for an `excess` refund, an unmatched transfer or a payment that stayed on a corrected invoice.',
      }),
      unmatchedTransfer: z.string().nullable().openapi({
        description: 'The unmatched transfer it returns to its sender, or `null` for a refund of the invoice.',
      }),
      createdAt: z.string(),
      updatedAt: z.string().nullable().optional().openapi({ description: 'When it last changed.' }),
      confirmedAt: z.string().nullable(),
    })
    .openapi('Refund', {
      description:
        'A refund. You send it from your wallet; Quasar verifies the transaction and issues the credit note. A refund of the overpaid excess (`mode` `excess`) or of an unmatched transfer (`unmatchedTransfer`) has none: neither returns money that paid the invoice. Nor has a refund on an invoice a correction replaced: the credit note of the correction credited all of it.',
    });
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _checkRefund: z.ZodType<Refund> = Refund;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _wholeRefund: LeftOut<Refund, typeof Refund> = NOTHING;
  registry.register('Refund', Refund);

  const InvoicePayment = z
    .object({
      txHash: z.string().nullable().openapi({
        description:
          'Transaction hash or Solana signature; `null` only for coin found by the balance of the address it reached, which no transaction names.',
      }),
      chainId: z.string().nullable(),
      amount: z.string().openapi({ description: 'What it credited, in base units of the token of `methodId`.' }),
      methodId: z.string().nullable().openapi({ description: 'The payment method paid with (`GET /methods`).' }),
      senders: z.array(z.string()).openapi({
        description:
          'The addresses that sent it: none for coin the merchant accepted, which nothing names the sender of.',
      }),
      blockRef: z.string().nullable(),
      at: z.string().openapi({
        description: 'When it was mined, or when it was verified (or the coin was held) if the network named no time.',
      }),
      revertedAt: z.string().optional().openapi({
        description:
          'When the network dropped or reverted the transfer after it was credited. Such a transfer no longer pays the invoice; absent while it stands.',
      }),
      acceptedArrival: z.object({ address: z.string(), acceptedAt: z.string() }).optional().openapi({
        description:
          "Coin a contract sent inside its own call, which Quasar could not credit, and which the merchant accepted on review: the address the coin reached (the invoice's own, or the payout wallet) and when the merchant accepted it. Absent for a transfer Quasar credited.",
      }),
    })
    .openapi('InvoicePayment', {
      description: 'A transfer credited to an invoice, or coin the merchant accepted on review (`acceptedArrival`).',
    });
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _checkInvoicePayment: z.ZodType<InvoicePayment> = InvoicePayment;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _wholeInvoicePayment: LeftOut<InvoicePayment, typeof InvoicePayment> = NOTHING;

  // The asset of an amount that may be in another one than the invoice asks for, as Quasar names it
  const namedAsset = z.object({
    assetId: z.string().openapi({ description: 'CAIP-19 asset ID.' }),
    symbol: z
      .string()
      .optional()
      .openapi({ description: 'Symbol where Quasar knows it from a method, preset or native coin.' }),
    decimals: z.number().int().optional().openapi({ description: 'Decimals, given with `symbol`.' }),
  });

  const InvoiceAttempt = z
    .object({
      txHash: z.string().nullable(),
      chainId: z.string().nullable(),
      reason: z.string().openapi({
        description: 'Why it did not pay the invoice, such as `reverted`, `no_matching_transfer` or `payer_mismatch`.',
      }),
      amount: z.string().nullable().openapi({
        description: 'What it carried to you without paying anything, when it did: base units of `asset`.',
      }),
      asset: namedAsset.nullable().optional().openapi({
        description:
          'The asset of `amount`: the one asked for by the quote the transfer matched, which the invoice may not ask for any more. `null` without an amount, and for a transfer recorded before Quasar kept its asset.',
      }),
      senders: z.array(z.string()),
      unmatchedTransfer: z.string().nullable().openapi({
        description:
          'The unmatched transfer it became, for a refund to its sender (`GET /invoices/:id/unmatched-transfers`).',
      }),
      at: z.string(),
    })
    .openapi('InvoiceAttempt', { description: 'A transaction that was tied to an invoice and did not pay it.' });
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _checkInvoiceAttempt: z.ZodType<InvoiceAttempt> = InvoiceAttempt;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _wholeInvoiceAttempt: LeftOut<InvoiceAttempt, typeof InvoiceAttempt> = NOTHING;

  const InvoiceWalletConfirmation = z
    .object({
      account: z.string().openapi({ description: 'The wallet, as a CAIP-10 account on the network it signed on.' }),
      kind: z.string().openapi({
        description:
          "`eoa`, `eip1271` and `eip6492` signed an EIP-4361 message; `authorization` (a wallet's own key) and `authorization_eip1271` (a deployed smart wallet) signed the EIP-3009 authorization of a relayed payment.",
      }),
      chainId: z.string(),
      signature: z.string().nullable().openapi({
        description:
          "The signature of a wallet's own key (`eoa`, `authorization`: 65 bytes), whole; `null` for a smart wallet's, of which Quasar keeps only `signatureSha256` and `signatureBytes`.",
      }),
      signatureSha256: z.string().nullable().openapi({
        description:
          "The SHA-256 of the signature's bytes (the signature decoded from hex, not its hex text), as 64 lowercase hex characters with no `0x`. Set for every confirmation Quasar writes; `null` only for a record it cannot read.",
      }),
      signatureBytes: z.number().int().nullable().openapi({
        description:
          'The length of the signature in bytes. Set for every confirmation Quasar writes; `null` only for a record it cannot read.',
      }),
      acceptedAtBlock: z.string().nullable().openapi({
        description:
          "The block on `chainId`, as a decimal number, at which the smart wallet's contract accepted the signature; `null` for a signature of a wallet's own key, which no contract checks.",
      }),
      message: z
        .string()
        .nullable()
        .openapi({ description: 'The EIP-4361 message it signed; `null` for an authorization.' }),
      domain: z.string().nullable(),
      nonce: z.string().nullable(),
      at: z.string(),
    })
    .openapi('InvoiceWalletConfirmation', {
      description:
        "What a wallet signed to confirm an invoice. A wallet that confirms may still not be the one that pays: `senders` of `payments` names who did. Of a smart wallet's signature Quasar keeps only its SHA-256 and its length.",
    });
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _checkInvoiceWalletConfirmation: z.ZodType<InvoiceWalletConfirmation> = InvoiceWalletConfirmation;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _wholeInvoiceWalletConfirmation: LeftOut<InvoiceWalletConfirmation, typeof InvoiceWalletConfirmation> = NOTHING;

  const ArrivalAddressRole = z.enum(['tx_from', 'tx_to', 'tx_self', 'user_operation']).openapi('ArrivalAddressRole', {
    description:
      'The role of an address in the transaction of coin that nobody can tell the sender of: it sent the transaction (`tx_from`), the transaction was sent to it (`tx_to`), it sent the transaction to itself (`tx_self`, an account that delegated its code), or it is the smart account of a user operation the transaction executed (`user_operation`).',
  });

  const InvoiceArrivalAddress = z
    .object({
      address: z.string().openapi({ description: 'The address, EIP-55.' }),
      roles: z.array(ArrivalAddressRole).openapi({ description: 'Its roles in the transaction.' }),
      screening: z
        .object({ status: z.string(), reasons: z.array(z.string()), coverage: z.string().nullable() })
        .optional()
        .openapi({
          description:
            'What its screening found when the coin was held, in the form of `aml` of an invoice; absent when it was not screened then, as while the app had AML off.',
        }),
    })
    .openapi('InvoiceArrivalAddress', {
      description:
        'An address that the transaction of coin held for review shows. Quasar screens these addresses instead of the sender, which nobody can tell: the address that sent the transaction, the one it was sent to (never an EntryPoint of ERC-4337) and the smart accounts of its user operations, up to 10 of them.',
    });
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _checkInvoiceArrivalAddress: z.ZodType<InvoiceArrivalAddress> = InvoiceArrivalAddress;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _wholeInvoiceArrivalAddress: LeftOut<InvoiceArrivalAddress, typeof InvoiceArrivalAddress> = NOTHING;

  const ArrivalScreeningIncomplete = z
    .object({
      accounts: z.number().int().openapi({ description: 'How many smart accounts of user operations it showed.' }),
      limit: z.number().int().openapi({ description: 'How many of them Quasar screens.' }),
    })
    .openapi('ArrivalScreeningIncomplete', {
      description:
        'The transaction holds user operations of more smart accounts than Quasar screens: the screening is not complete, and the coin is not accepted in an AML mode that screens (`arrival_screening_incomplete`).',
    });
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _checkArrivalScreeningIncomplete: z.ZodType<ArrivalScreeningIncomplete> = ArrivalScreeningIncomplete;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _wholeArrivalScreeningIncomplete: LeftOut<ArrivalScreeningIncomplete, typeof ArrivalScreeningIncomplete> =
    NOTHING;

  const InvoiceOtherAsset = z
    .object({
      assetId: z.string().openapi({ description: 'Its CAIP-19 asset ID.' }),
      symbol: z.string().optional().openapi({
        description:
          "Its symbol, where Quasar knows it: a payment method of the app, a built-in preset or the coin of the network. Nothing is read from the network, as a token's contract may name itself anything: without a symbol, the amount is in base units of the token at the address of `assetId`.",
      }),
      decimals: z.number().int().optional().openapi({ description: 'Its decimals, given with its symbol.' }),
      quoted: z
        .object({
          assetId: z.string().openapi({ description: 'The CAIP-19 asset ID of the payment method of the quote.' }),
          symbol: z.string().openapi({ description: 'The symbol of that payment method.' }),
        })
        .optional()
        .openapi({
          description:
            "What the quote asked for when the coin was told: the asset of its payment method and the method's symbol. A later quote does not change it. Absent on coin told before Quasar recorded it.",
        }),
    })
    .openapi('InvoiceOtherAsset', {
      description:
        "The asset of coin of another asset or network than the invoice's latest quote asked for, set on such coin: it pays nothing whatever its amount, holds nothing and does not change the invoice, and the buyer's page is not told of it. `amount` is in base units of this asset. The addresses its transaction shows are screened as those of dust.",
    });
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _checkInvoiceOtherAsset: z.ZodType<InvoiceOtherAsset> = InvoiceOtherAsset;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _wholeInvoiceOtherAsset: LeftOut<InvoiceOtherAsset, typeof InvoiceOtherAsset> = NOTHING;

  const InvoiceUnverifiedArrival = z
    .object({
      id: z.string().optional().openapi({
        description:
          'Ledger event ID of the arrival: pass it in `excludeArrivals` of `POST /invoices/{id}/accept` to leave out a coin on review whose transaction shows an address on a sanctions list.',
      }),
      chainId: z.string().openapi({ description: 'CAIP-2 chain of the coin.' }),
      address: z.string().openapi({ description: 'The address it reached.' }),
      amount: z
        .string()
        .nullable()
        .openapi({ description: 'What reached it, in base units of the coin; `null` when Quasar could not read it.' }),
      blockNumber: z.string().openapi({ description: 'The block it arrived in.' }),
      txHash: z.string().nullable().openapi({ description: 'Its transaction, when one names the address.' }),
      at: dateTime('When Quasar recorded it.'),
      transactionAddresses: z.array(InvoiceArrivalAddress).optional().openapi({
        description:
          'The addresses its transaction shows, for coin held for review and for dust; absent when Quasar found no transaction.',
      }),
      screeningIncomplete: ArrivalScreeningIncomplete.optional(),
      held: z.literal(true).optional().openapi({
        description:
          'Set on every coin the invoice waits on now (`reviewReason` `unverified_arrival`): accepting the payment decides on all of it, and when several transfers are on review you may leave out those with a standing sanctions finding with `excludeArrivals`. Absent on every coin once the invoice waits on none.',
      }),
      excluded: z.literal(true).optional().openapi({
        description:
          'Set on a coin left out when the rest of the coin on review was accepted (`POST /invoices/{id}/accept` with `excludeArrivals`): it is not credited, stays out of the receipt and is not sent back through Quasar, and stays listed on the invoice at every later status.',
      }),
      excludedAt: dateTime('When the coin was left out on acceptance. Set with `excluded`.').optional(),
      dust: z.literal(true).optional().openapi({
        description:
          "Set on dust: coin under 1% of what the quote asked for, in the coin it asked for. Nothing holds it and it does not change the invoice; the buyer's page is not told of it. The addresses its transaction shows are screened by the sources that cost no quota (the OFAC list, the FinCEN special measures, your own list of denied addresses and the Chainalysis oracle), never GoPlus.",
      }),
      otherAsset: InvoiceOtherAsset.optional(),
    })
    .openapi('InvoiceUnverifiedArrival', {
      description:
        "Coin that reached the address an invoice is paid to inside a contract call, which nothing could credit: the invoice's own address, which you check in a block explorer, or your payout wallet, where you check the transaction. Coin of another asset or network than the quote asked for is listed too, with its asset (`otherAsset`).",
    });
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _checkInvoiceUnverifiedArrival: z.ZodType<InvoiceUnverifiedArrival> = InvoiceUnverifiedArrival;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _wholeInvoiceUnverifiedArrival: LeftOut<InvoiceUnverifiedArrival, typeof InvoiceUnverifiedArrival> = NOTHING;

  const InvoiceTransfersPastCap = z
    .object({
      source: z.enum(['invoice_address', 'solana_pay']).openapi({
        description:
          'Which watcher counted these transfers: `invoice_address` (the own address of the invoice) or `solana_pay` (the payout wallet on Solana Pay).',
      }),
      asset: namedAsset,
      count: z.number().int().openapi({ description: 'How many transfers were counted.' }),
      amount: z.string().openapi({ description: 'Combined amount of those transfers in base units of `asset`.' }),
      firstBlock: z.string().openapi({ description: 'First block (EVM) or slot (Solana) seen among them.' }),
      lastBlock: z.string().openapi({ description: 'Last block (EVM) or slot (Solana) seen among them.' }),
      txHashes: z.array(z.string()).openapi({ description: 'Up to the first 20 transaction hashes or signatures.' }),
      incomplete: z.literal(true).optional().openapi({
        description:
          'Set when more transfers arrived than the watcher could safely remember without double-counting: further transfers are not added to `count` or `amount`.',
      }),
      listed: z
        .object({
          count: z.number().int(),
          amount: z.string(),
          txHashes: z.array(z.string()),
          lists: z.array(z.string()),
        })
        .optional()
        .openapi({
          description: 'Transfers among them whose sender appeared on a node list (`ofac`, `merchant`, `fincen:…`).',
        }),
      unchecked: z
        .object({
          count: z.number().int(),
          amount: z.string(),
          reasons: z.array(z.enum(['lists_stale', 'aml_off', 'no_sender'])),
        })
        .optional()
        .openapi({ description: 'Transfers among them that no list check could clear, with ordered reasons why.' }),
      checks: z
        .object({
          firstAt: z.string(),
          lastAt: z.string(),
          ofac: z.object({ first: z.string().nullable(), last: z.string().nullable() }),
          measures: z.object({ first: z.number().nullable(), last: z.number().nullable() }),
        })
        .optional()
        .openapi({ description: 'Timestamps and list versions of the first and last sender checks.' }),
    })
    .openapi('InvoiceTransfersPastCap', {
      description:
        'Non-paying transfers counted by asset once a watcher passed its per-invoice non-paying limit. Transfers that pay the invoice still pass as usual.',
    });
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _checkTransfersPastCap: z.ZodType<InvoiceTransfersPastCap> = InvoiceTransfersPastCap;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _wholeTransfersPastCap: LeftOut<InvoiceTransfersPastCap, typeof InvoiceTransfersPastCap> = NOTHING;

  const InvoiceDetails = Invoice.extend({
    refunds: z
      .array(Refund)
      .openapi({ description: 'Its five newest refunds and every refund still under way, newest first.' }),
    refundsTotal: z.number().int().openapi({ description: 'How many refunds it has.' }),
    creditNotesTotal: z.number().int().openapi({
      description:
        'How many credit notes it has: one per correction, per confirmed refund of its payment, one for a refund that arrived short and its top-up together, and one for a short refund closed without sending the rest (`amount_short_closed`), and none for a refund of the overpaid excess alone, of a transfer tied to no invoice or on an invoice a correction replaced.',
    }),
    payments: z.array(InvoicePayment).openapi({
      description:
        'Every transfer credited to it, oldest first, also through a correction: an invoice paid in parts has several.',
    }),
    attempts: z.array(InvoiceAttempt).openapi({
      description: 'The ten newest transactions that did not pay it, newest first; the ledger has them all.',
    }),
    attemptsTotal: z.number().int().openapi({ description: 'How many transactions did not pay it.' }),
    walletConfirmations: z
      .array(InvoiceWalletConfirmation)
      .openapi({ description: 'What the wallets that confirmed it signed, oldest first.' }),
    pendingPayments: z.number().int().optional().openapi({
      description:
        'Payments handed over (to `/submit`, through the gasless relay or a sponsored smart wallet) and still on their way. `invoice.processing` comes in the same step as `invoice.paid`, `invoice.underpaid` or `invoice.needs_review`: there is no earlier webhook, read this.',
    }),
    refundExcess: z.string().optional().openapi({
      description:
        'The overpaid excess left to send back alone with a refund of mode `excess`, in base units; `0` when there is none, and when no refund of the payment goes back through Quasar: its coin names no sender (held as `unverified_arrival`, accepted or not), or its payment method was deleted. `settlement.overpaid` still says how much arrived beyond what was due.',
    }),
    unverifiedArrivals: z.array(InvoiceUnverifiedArrival).optional().openapi({
      description:
        'Coin that reached the address it is paid to inside a contract call and nothing could credit, and coin of another asset or network than the quote asked for (`otherAsset`): the five latest, the latest first, and after them the coin the invoice waits on (`held`) when it is older, plus any coin left out on acceptance (`excluded`), which stays listed at every later status including `paid`. The replacement of a corrected paid invoice carries its payment over, so it lists the arrivals of the invoice it replaces too, through every correction.',
    }),
    transfersPastCap: z.array(InvoiceTransfersPastCap).optional().openapi({
      description:
        'Non-paying transfers counted by asset once a watcher passed its per-invoice non-paying limit, ordered by asset ID.',
    }),
    expiredWhileCheckoutPaused: z.literal(true).optional().openapi({
      description:
        'Set when the invoice expired while its payment page could not start new payments (the node had paused them), as `checkoutPaused` of `invoice.expired` tells.',
    }),
  }).openapi('InvoiceDetails');
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _checkInvoiceDetails: z.ZodType<InvoiceDetails> = InvoiceDetails;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _wholeInvoiceDetails: LeftOut<InvoiceDetails, typeof InvoiceDetails> = NOTHING;

  const InvoiceWithCheckout = z
    .object({ invoice: Invoice, checkoutToken: z.string().nullable(), payUrl: z.string().nullable() })
    .openapi('InvoiceWithCheckout');
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _checkWithCheckout: z.ZodType<InvoiceWithCheckout> = InvoiceWithCheckout;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _wholeWithCheckout: LeftOut<InvoiceWithCheckout, typeof InvoiceWithCheckout> = NOTHING;

  const InvoiceCorrection = InvoiceWithCheckout.extend({ replaced: Invoice }).openapi('InvoiceCorrection');
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _checkCorrection: z.ZodType<InvoiceCorrection> = InvoiceCorrection;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _wholeCorrection: LeftOut<InvoiceCorrection, typeof InvoiceCorrection> = NOTHING;

  const listOf = <T extends z.ZodType>(item: T, name: string) =>
    z
      .object({ object: z.literal('list'), data: z.array(item), nextCursor: z.string().nullable() })
      .openapi(name, { description: 'A page, newest first; pass `nextCursor` as `cursor` for the next.' });
  const InvoiceList = listOf(Invoice, 'InvoiceList');
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _checkInvoiceList: z.ZodType<PaymentsList<Invoice>> = InvoiceList;
  const RefundList = listOf(Refund, 'RefundList');
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _checkRefundList: z.ZodType<PaymentsList<Refund>> = RefundList;
  const InvoiceDocumentRef = z
    .object({
      kind: z.enum(['invoice', 'receipt', 'credit_note']),
      format: z.enum(['pdf', 'ubl']).openapi({ description: '`ubl` is the e-invoice.' }),
      number: z.string(),
      refundId: z
        .string()
        .nullable()
        .openapi({ description: 'The refund a credit note credits; `null` otherwise and for a correction.' }),
      issuedAt: z.string(),
    })
    .openapi('InvoiceDocumentRef');
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _checkDocumentRef: z.ZodType<InvoiceDocumentRef> = InvoiceDocumentRef;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _wholeDocumentRef: LeftOut<InvoiceDocumentRef, typeof InvoiceDocumentRef> = NOTHING;
  const InvoiceDocumentList = listOf(InvoiceDocumentRef, 'InvoiceDocumentList');
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _checkDocumentList: z.ZodType<PaymentsList<InvoiceDocumentRef>> = InvoiceDocumentList;

  const InvoiceLedger = z
    .object({
      object: z.literal('list'),
      data: z.array(
        z.object({
          id: z.string(),
          seq: z.number(),
          type: z.string().openapi({
            description:
              'What happened, for example `invoice.issued`, `quote.locked`, `payer.confirmed`, `aml.screened`, `payment.verified`, `invoice.paid`, `receipt.issued` or `email.skipped`. Quasar adds types: pass over one you do not know.',
          }),
          data: z.unknown(),
          actor: z.string(),
          chainId: z.string().nullable(),
          txHash: z.string().nullable(),
          createdAt: z.string(),
          prevHash: z.string().nullable(),
          hash: z.string(),
        }),
      ),
      total: z.number().int().openapi({ description: 'How many steps the whole ledger has.' }),
      nextCursor: z.string().nullable().openapi({ description: 'Pass it as `cursor` for the next page.' }),
      summary: z
        .object({
          createdBy: z.string().nullable(),
          stepTimes: z.object({ quoted: z.string().nullable(), receipt: z.string().nullable() }),
        })
        .openapi({
          description:
            'Who created the invoice (the actor of `invoice.issued`) and when its first quote was locked and its receipt issued.',
        }),
      verification: z
        .union([
          z.object({ valid: z.literal(true), events: z.number() }),
          z.object({ valid: z.literal(false), seq: z.number(), reason: z.enum(['sequence', 'link', 'hash', 'head']) }),
        ])
        .optional(),
    })
    .openapi('InvoiceLedger', {
      description:
        'A page of the ledger, oldest first: each step hashes itself with `prevHash`. `verification` (the whole chain) with `?verify=true`.',
    });
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _checkLedger: z.ZodType<InvoiceLedger> = InvoiceLedger;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _wholeLedger: LeftOut<InvoiceLedger, typeof InvoiceLedger> = NOTHING;

  const RefundStart = z
    .object({
      refund: Refund,
      instructions: z.object({
        chainId: z.string(),
        assetId: z.string(),
        to: z.string().nullable(),
        amount: z.string(),
        decimals: z.number(),
        symbol: z.string(),
      }),
    })
    .openapi('RefundStart', { description: 'The refund and the transfer to make from your wallet.' });
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _checkRefundStart: z.ZodType<RefundStart> = RefundStart;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _wholeRefundStart: LeftOut<RefundStart, typeof RefundStart> = NOTHING;

  const RefundPreview = z
    .object({
      amount: z.string(),
      currency: z.string(),
      cryptoAmount: z.string().openapi({ description: 'What would arrive now, in base units.' }),
      amountToSend: z.string().optional().openapi({
        description:
          'What the refund would send now, in base units: `cryptoAmount`, and for a token that takes a fee on transfers more by that fee.',
      }),
      symbol: z.string(),
      decimals: z.number(),
      received: z.string().nullable().openapi({ description: 'What the payment brought, in base units.' }),
      atPaymentRate: z.string().nullable().openapi({
        description: 'This amount at the rate of the payment, in base units; `null` for `exact_received`.',
      }),
      exactPossible: z.boolean().openapi({
        description:
          'Whether `exact_received` would be taken now: it returns the whole invoice, so nothing may be refunded yet.',
      }),
      networkFee: z.string().nullable().optional().openapi({
        description:
          'What would be set aside for the network fee of a refund in the coin whose sender pays its gas from what it holds (`sendAtMost`), the most that fee can cost, in base units; `null` when it would send what it is priced at.',
      }),
    })
    .openapi('RefundPreview');
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _checkRefundPreview: z.ZodType<RefundPreview> = RefundPreview;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _wholeRefundPreview: LeftOut<RefundPreview, typeof RefundPreview> = NOTHING;

  const UnmatchedTransferStatus = z.enum(['awaiting_refund', 'refunding', 'refunded', 'voided']);
  const UnmatchedTransfer = z
    .object({
      id: z.string(),
      invoice: z.string().openapi({ description: 'The invoice whose address it reached.' }),
      status: UnmatchedTransferStatus,
      reason: z
        .enum([
          'payer_mismatch',
          'payer_unconfirmed',
          'reference_missing',
          'already_paid',
          'quote_changed',
          'too_many_parts',
        ])
        .openapi({
          description:
            "`already_paid`: a payment under the invoice's quote reached it after it was paid; `quote_changed`: a payment under an earlier quote landed after the invoice was quoted in another asset, network or recipient; `too_many_parts`: the invoice took 10 parts already, so the rest cannot be paid in parts any more; `payer_mismatch`: from another wallet than the one the quote was for; `payer_unconfirmed`: from the quoted wallet, which never confirmed the invoice; `reference_missing`: a Solana Pay transfer without the invoice's reference (some wallets drop it) whose amount alone does not tie it to the invoice.",
        }),
      late: z.boolean(),
      chainId: z.string(),
      assetId: z.string(),
      symbol: z.string(),
      decimals: z.number(),
      txHash: z.string(),
      amount: z.string().openapi({ description: 'What it carried, in base units.' }),
      valueMinor: z.string().nullable().openapi({ description: "Its value at the quote's rate, in minor units." }),
      currency: z.string().nullable(),
      sender: z.string().openapi({ description: 'The wallet it came from (CAIP-10): the refund goes back to it.' }),
      senders: z.array(z.string()),
      screening: z.string().nullable().openapi({
        description:
          'The status of the screening of its senders when it was held (`blocked`, `flagged`), if they were screened.',
      }),
      screeningBlocksRefund: z.boolean().openapi({
        description:
          'Whether that screening keeps it from going back through Quasar: it was blocked for a GoPlus signal or for no reason named. Held for a sanction, a special measure or your own list alone, it goes where a screening made now lets it; with AML off nothing is screened, and a sanction it was held for keeps it (`screeningSanctioned`).',
      }),
      screeningSanctioned: z.boolean().openapi({
        description:
          'Whether that screening named a sanctions list. While a screening made now names a wallet that sent it, its refund is refused to any address (`sender_sanctioned`); once the list names none of them, it goes back. With AML off nothing is screened, and a sanction this screening named refuses the refund until screening is on again.',
      }),
      voidedBy: z.string().nullable().openapi({ description: 'The invoice it paid, once voided.' }),
      createdAt: z.string(),
      updatedAt: z.string(),
    })
    .openapi('UnmatchedTransfer', {
      description:
        'A transfer that reached the address of an invoice without being tied to it by proof: it paid nothing and the invoice stays as it was. The money is in your wallet: refund it as a whole to the wallet that sent it, or to the address the buyer gives you when a contract or several wallets sent it.',
    });
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _checkUnmatchedTransfer: z.ZodType<UnmatchedTransfer> = UnmatchedTransfer;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _wholeUnmatchedTransfer: LeftOut<UnmatchedTransfer, typeof UnmatchedTransfer> = NOTHING;
  const UnmatchedTransfers = z.object({ unmatchedTransfers: z.array(UnmatchedTransfer) });
  const UnmatchedTransferPage = z
    .object({
      unmatchedTransfers: z.array(UnmatchedTransfer),
      nextCursor: z.string().nullable().openapi({ description: 'Pass it as `cursor` for the next page.' }),
    })
    .openapi('UnmatchedTransferPage', { description: 'A page, newest first.' });

  const PaymentQuote = z
    .object({
      object: z.literal('quote'),
      methodId: z.string(),
      symbol: z.string(),
      chainId: z.string(),
      amount: z.string(),
      currency: Currency,
      cryptoAmount: z.string(),
      amountToSend: z.string(),
      transferFee: z
        .object({ bps: z.number(), maxFee: z.string().nullable(), source: z.enum(['contract', 'method']) })
        .nullable(),
      decimals: z.number(),
      markupBps: z.number(),
      discountBps: z.number(),
      rates: z.unknown(),
      quotedAt: z.string(),
    })
    .openapi('PaymentQuote');
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _checkQuote: z.ZodType<PaymentQuote> = PaymentQuote;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _wholeQuote: LeftOut<PaymentQuote, typeof PaymentQuote> = NOTHING;

  const PaymentMethod = z
    .object({
      id: z.string(),
      object: z.literal('payment_method'),
      name: z.string(),
      symbol: z.string(),
      chainId: z.string().openapi({ description: 'CAIP-2 chain ID.' }),
      assetId: z.string().nullable().openapi({ description: 'CAIP-19 asset ID.' }),
      decimals: z.number(),
      recipient: z.string(),
      minAmount: z.union([z.string(), z.number()]).nullable(),
      maxAmount: z.union([z.string(), z.number()]).nullable(),
      markup: z.union([z.string(), z.number()]).nullable(),
      discount: z.union([z.string(), z.number()]).nullable(),
      gasless: z.string().nullable(),
      featured: z.boolean().openapi({ description: 'Marked "Popular" in the checkout.' }),
      notOffered: z
        .object({
          code: z.string().openapi({
            description:
              'Stable code of the refusal: `no_rpc` (the app has no RPC endpoint of the network of the method), `price_no_rpc` (none of the network its price is read on, often another one), `method_not_priced` (nothing prices it), `payee_unsigned` (its receiving wallet has not signed its payout record), `testnet_required` or `mainnet_required` (a test app takes test networks only, a live one main networks only), `mainnet_disabled_on_node` (the node takes test networks only), `rouble_asset` (an asset backed by the Russian rouble, in which no invoice is paid), `token_retired` (another token has taken the place of this one on its network: add a payment method in that one, which the message names).',
          }),
          message: z.string().openapi({
            description:
              'The refusal in words, in English and for you, not for the buyer. Where an RPC endpoint is missing it names the network and where to add one.',
          }),
          currency: z.enum(['EUR']).nullable().openapi({
            description:
              '`EUR` when only invoices in EUR are refused, whose price also reads the EUR/USD rate; `null` when every invoice is.',
          }),
        })
        .nullable()
        .openapi({
          description:
            'Why the checkout does not offer the method to a new invoice, whatever its total: a price in it is refused now, for every invoice or for those in EUR alone (`currency`). `null` while it offers it. A checkout of your own leaves the method out of the same invoices.',
        }),
    })
    .openapi('PaymentMethod');
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _checkMethod: z.ZodType<PaymentMethod> = PaymentMethod;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _wholeMethod: LeftOut<PaymentMethod, typeof PaymentMethod> = NOTHING;

  // -------------------------------------------------------------------------
  // Merchant routes
  // -------------------------------------------------------------------------
  const security = [{ [secretKey]: [] }];
  const idParam = (name: string, description: string) => z.object({ [name]: z.string().openapi({ description }) });
  const idempotencyHeader = z.object({
    'Idempotency-Key': z.string().optional().openapi({
      description:
        '1–255 characters: a retry with the same key returns what the first call created, with the same link.',
    }),
  });
  const json = <T extends z.ZodType>(schema: T) => ({ content: { 'application/json': { schema } } });
  const NOT_CHECKED =
    '`quota_unavailable`, `rate_limiter_unavailable`, `temporarily_unavailable`: the node cannot check the key, the limits or the quota right now, and nothing was done. Try again in a moment.';
  const unavailable = (codes?: string) => ({
    description: codes ? `${codes} ${NOT_CHECKED}` : NOT_CHECKED,
    content: { 'application/json': { schema: z.union([PaymentsError, KeyRefusal]) } },
  });
  const forbidden = (codes: string) => ({
    description: `${codes}; or a \`KeyRefusal\` of the key or the app.`,
    content: { 'application/json': { schema: z.union([PaymentsError, KeyRefusal]) } },
  });
  const QuotaRefusal = KeyRefusal.extend({ code: z.literal('quota_exhausted') }).openapi('QuotaRefusal', {
    description:
      "The organization's quota is used up. The reads (`GET`) and `POST /refunds/{id}/submit` (a refund your wallet already sent) of the secret key of a payments app are answered anyway.",
  });
  const common = {
    401: { description: 'Missing or invalid key.', ...json(KeyRefusal) },
    402: { description: '`quota_exhausted`: the quota of the organization is used up.', ...json(QuotaRefusal) },
    403: forbidden(
      '`secret_key_required` (a public key), `not_a_payments_app`, `payments_disabled` (the node does not run Payments for the organization)',
    ),
    429: {
      description: 'Too many requests per second. No daily limit of Quasar Cloud refuses this request.',
    },
    503: unavailable(),
  };
  // What starts new business of the organization waits for its agreement on data and for TUWA where it reviews the country
  const newBusiness = forbidden(
    "`secret_key_required` (a public key), `not_a_payments_app`, `payments_disabled` (the node does not run Payments for the organization), `data_processing_required` (an owner accepts the Data Processing Addendum in the dashboard first), `payments_country_required`, `payments_review_required`, `payments_request_required`, `payments_country_not_supported` (what the organization's country needs before Payments opens: the message says what to do, with `error.country`, `error.region` and `error.reason` where they help)",
  );
  // The daily limits refuse only what issues, corrects or prices something new, or replaces a link again; a read, a
  // refund, a cancellation and the acceptance of a payment on review are never refused for the day
  const DAILY_LIMIT =
    'Too many requests per second, or a daily limit of Quasar Cloud (`node_daily_limit`, with `Retry-After`, `reason`, `hours` and `retryAfterSeconds`)';
  const NONE_APPLIES = 'applies once the organization has bought quota or TUWA has approved it.';
  const OF_LINKS =
    '`organization_link_limit` when the organization has made the most new payment links it may in a day (`limit`), and `node_link_limit` when such organizations together have';
  const OF_UNITS =
    "`organization_daily_limit` when the request does not fit in the organization's own limit of quota units (`limit`), and `node_daily_limit` when it does not fit in the limit such organizations share";
  const dailyUnits = {
    429: { description: `${DAILY_LIMIT}: \`reason\` is ${OF_UNITS}. Neither ${NONE_APPLIES}` },
  };
  const dailyPayLinks = {
    429: {
      description: `${DAILY_LIMIT}: \`reason\` is ${OF_LINKS}; or ${OF_UNITS}. No invoice was issued or changed and no invoice number was taken, and invoices already issued can still be paid. Issuing an invoice, correcting an open one and replacing its link again each take one payment link; the correction of a paid invoice and a request repeated with the same \`Idempotency-Key\` take none. None of these limits ${NONE_APPLIES}`,
    },
  };
  const dailyReplacements = {
    429: {
      description: `${DAILY_LIMIT}: \`reason\` is ${OF_LINKS}. The link stays as it was. The first replacement of a link takes no payment link of the day, so a link that leaked can be replaced even then. Neither limit ${NONE_APPLIES}`,
    },
  };
  const invalid = (codes = '') => refused(`\`invalid_request\` with \`issues\`${codes ? `, ${codes}` : ''}.`);
  const route = (
    method: 'get' | 'post',
    path: string,
    tag: string,
    summary: string,
    description: string,
    extra: Pick<RouteConfig, 'request' | 'responses'>,
  ) => registry.registerPath({ method, path: `${P}${path}`, tags: [tag], summary, description, security, ...extra });

  const CreateInvoiceRequest = z
    .object({
      ...terms,
      dueAt: dateTime(
        'When it stops being payable; or give `expiresInMinutes`. A payment sent before it may still confirm for up to 30 minutes after it.',
      ).optional(),
      expiresInMinutes: z.number().int().optional().openapi({ description: 'From 5 minutes to 90 days.' }),
      supplyDate: dateTime('Date of supply. Defaults to the issue date.').optional(),
    })
    .openapi('CreateInvoiceRequest');

  route(
    'post',
    '/invoices',
    'Invoices',
    'Issue an invoice',
    'Issues a numbered invoice and sends `invoice.issued`; its PDF (and e-invoice, when on and the buyer details allow) follows within a second or two (`invoice.document_issued` in the ledger): until then `invoice.issued` carries `document: null` and `documentPending` (`render`, or `buyer` while the checkout collects the buyer details). Used by `quasar.payments.createInvoice`.',
    {
      request: { headers: idempotencyHeader, body: { ...json(CreateInvoiceRequest), required: true } },
      responses: {
        201: { description: 'The invoice, its checkout token and payment page.', ...json(InvoiceWithCheckout) },
        400: refused(
          '`invalid_request` with `issues` (one for `lineItems` when the text the invoice prints is over 20,000 characters), `invalid_lines`, `seller_details_missing` (a live invoice of an app whose settings lack the legal name, the address, the country or the support email of the seller), `privacy_notice_missing` (a live invoice of an app whose checkout settings link no privacy notice of the seller), `buyer_reference_required`, `buyer_tax_id_required` (a reverse charge without it), `exemption_reason_required` (a line of category `E` without one), `invalid_idempotency_key`.',
        ),
        409: refused(
          "`idempotency_mismatch`: the `Idempotency-Key` issued an invoice with another amount or currency (`error.invoiceId`, `error.number`), so send a new key for a new invoice; `seller_country_mismatch`: the seller's country in the settings of the app is not the country of the organization (`error.country`, `error.sellerCountry`).",
        ),
        ...common,
        403: newBusiness,
        503: unavailable(
          `\`documents_busy\`: another document of the series is being numbered; retry with the same \`Idempotency-Key\`. \`invoices_paused\`: the node has paused its payment pages, as its database reached the size its operator set, and issues or corrects no invoice meanwhile. A request repeated with the same \`Idempotency-Key\` still answers with the invoice issued before. Ask again after \`Retry-After\` (300 seconds): the pause ends by itself once the database is under 95% of that size.`,
        ),
        ...dailyPayLinks,
      },
    },
  );
  route('get', '/invoices', 'Invoices', 'List invoices', 'Newest first. Used by `quasar.payments.listInvoices`.', {
    request: {
      query: z.object({
        status: z.string().optional().openapi({ description: 'One status or several, comma-separated.' }),
        environment: Environment.optional(),
        externalId: z.string().optional(),
        createdAfter: z.string().optional(),
        createdBefore: z.string().optional(),
        limit: z.number().int().optional().openapi({ description: '1 to 100. Defaults to 20.' }),
        cursor: z.string().optional(),
      }),
    },
    responses: {
      200: { description: 'A page.', ...json(InvoiceList) },
      400: refused('`invalid_request`, `invalid_cursor`.'),
      ...common,
    },
  });
  route(
    'get',
    '/invoices/{id}',
    'Invoices',
    'Read an invoice',
    'With its five newest refunds, every refund still under way, and how many refunds and credit notes it has; the full lists are `GET /invoices/{id}/refunds` and `/documents`. Used by `quasar.payments.getInvoice`.',
    {
      request: { params: idParam('id', 'Invoice ID.') },
      responses: {
        200: { description: 'The invoice.', ...json(InvoiceDetails) },
        404: refused('`invoice_not_found`.'),
        ...common,
      },
    },
  );
  for (const [action, summary, description, body, conflict] of [
    [
      'cancel',
      'Cancel an invoice',
      'An open invoice stops being payable; its number stays taken. An underpaid invoice closes as `expired`: what it brought stays with you to refund, and its page says that the seller closed it (`closed`).',
      z.object({ reason: z.string().optional() }),
      '`invoice_not_cancellable`, `invoice_processing`: a payment is being confirmed.',
    ],
    [
      'accept',
      'Accept a payment that needs review',
      'The invoice becomes paid and the buyer gets a receipt. The money is already in your wallet: accepting moves none. A transfer Quasar could tie to no invoice never puts an invoice under review: it is an unmatched transfer, refunded with `POST /unmatched-transfers/{id}/refund`. Coin held for review whose sender nobody can tell (`reviewReason` `unverified_arrival`) is accepted after a fresh screening of the addresses its transaction shows.',
      z.object({
        reason: z.string(),
        reviewVersion: z.string().openapi({
          description:
            'The `reviewVersion` of the invoice you checked: accepting decides on the transfers currently on review, so an acceptance made on a review that changed since is refused (`review_changed`).',
        }),
        acceptShortfall: z.boolean().optional().openapi({
          description: 'For a payment that is less than the invoice asks: you accept the shortfall.',
        }),
        excludeArrivals: z.array(z.string()).max(50).optional().openapi({
          description:
            'Arrival IDs (`unverifiedArrivals[].id` where `held` is `true`, up to 50) whose transaction shows a standing sanctions finding, to leave out while accepting the rest. At least one transfer on review must remain.',
        }),
      }),
      "`review_changed`: what is on review changed since you read the invoice, so nothing was accepted (read it again and check it), `invoice_not_in_review`, `invoice_replaced` (a corrected invoice replaced this one after the buyer opened its page: refund the payment; `error.replacedBy` names the new invoice), `invoice_partly_refunded` (refund the rest), `payment_short`: the payment is less than the invoice asks, past the app's underpayment tolerance, and `acceptShortfall` is not set (`error.amountPaid`, `error.amountExpected`, `error.shortfall` in base units; the invoice stays under review), `refund_may_have_landed`: an earlier refund's transaction may have reached the payer, check it (`error.refundId`), `sender_sanctioned`: a sanctions list names a wallet that sent the payment, as a screening made now finds in a mode that screens or, with AML off, as an earlier screening of the app found until screening is on again (`error.sender`, `error.reasons`): it is neither accepted nor refunded while it does, `screening_unavailable`: AML in `block` mode could not screen that wallet, try again later; for coin whose sender nobody can tell, `arrival_sanctioned`: a sanctions list names an address its transaction shows, as a screening made now finds or, with AML off, as the screening made when the coin was held found, until screening is on again (`error.address`, `error.roles`, `error.reasons`), `arrival_screening_incomplete`: its transaction holds user operations of more smart accounts than Quasar screens, so it is not accepted in a mode that screens, and trying again changes nothing (`error.accounts`, `error.limit`), `arrival_screening_unavailable`: in the mode that blocks, AML could not screen an address of its transaction, try again later, `no_coin_to_accept`: every transfer on review has a standing sanctions finding or was left out, so nothing remains to accept (mark the coin as not a payment in the dashboard instead), `coin_cannot_be_excluded`: a transfer named to leave out has no standing sanctions finding.",
    ],
  ] as const) {
    route('post', `/invoices/{id}/${action}`, 'Invoices', summary, description, {
      request: { params: idParam('id', 'Invoice ID.'), body: json(body) },
      responses: {
        200: { description: 'The invoice.', ...json(Invoice) },
        400: invalid(),
        404: refused('`invoice_not_found`.'),
        409: refused(conflict),
        ...common,
      },
    });
  }
  route(
    'post',
    '/invoices/{id}/correct',
    'Invoices',
    'Correct the buyer details',
    "A credit note for the invoice and a new invoice with the corrected buyer; a paid invoice's payment carries over.",
    {
      request: {
        params: idParam('id', 'Invoice ID.'),
        body: json(z.object({ buyer: Buyer.optional(), reason: z.string().optional() })),
      },
      responses: {
        201: {
          description: 'The new invoice (with its checkout while open) and the replaced one.',
          ...json(InvoiceCorrection),
        },
        400: invalid(
          '`seller_details_missing`, `privacy_notice_missing` and the other codes of `POST /invoices` about what an invoice needs',
        ),
        404: refused('`invoice_not_found`.'),
        409: refused(
          '`invoice_not_correctable`, `invoice_replaced` (correct its replacement), `document_not_issued`, `invoice_processing`, `refund_unsettled` (a refund of the invoice is under way, or failed and may have reached the buyer: settle it first, `error.refundId`), `seller_country_mismatch` (as for `POST /invoices`).',
        ),
        ...common,
        403: newBusiness,
        503: unavailable(
          `\`document_pending\`: the document of the invoice is still being issued (waited for up to 5 seconds); \`documents_busy\`: another document of the series is being numbered. Try again. \`invoices_paused\`: the node has paused its payment pages, as its database reached the size its operator set, and issues or corrects no invoice meanwhile. Ask again after \`Retry-After\` (300 seconds): the pause ends by itself once the database is under 95% of that size.`,
        ),
        ...dailyPayLinks,
      },
    },
  );
  route(
    'post',
    '/invoices/{id}/checkout',
    'Invoices',
    'Replace the payment link',
    'A new checkout token and payment page, in any status of the invoice, up to 10 times; the earlier link stops working, also in emails already sent, and so do the links of invoices it replaced. The current link is in the invoice (`payUrl`) while it can be paid.',
    {
      request: { params: idParam('id', 'Invoice ID.') },
      responses: {
        200: { description: 'The invoice with its new token and page.', ...json(InvoiceWithCheckout) },
        404: refused('`invoice_not_found`.'),
        409: refused(
          '`invoice_not_paid_by_checkout`: the invoice is not paid through the checkout, so it has no payment link to replace. `too_many_links`: the payment link was replaced 10 times already and cannot be replaced again; if the invoice still has to be paid, cancel it and issue a new one.',
        ),
        ...common,
        ...dailyReplacements,
      },
    },
  );
  route(
    'get',
    '/invoices/{id}/events',
    'Invoices',
    'Read the ledger',
    'Every step of the invoice, chained by hashes, oldest first, up to 100 a page. A `payment.submitted` step with `aside: true` in its `data` is a transfer that pays nothing of the invoice, such as dust or another asset: the payment page does not tell the buyer of it. An `aml.screened` step is a screening of a wallet, while the app screens them: before a quote (`data.stage` `quote`: the first one of a wallet on a payment link and each change of its result, 20 steps a link at most) and of the wallets a payment came from (`payment`). Its `data` names the wallet (`account`), the result (`status`: `passed`, `flagged`, `blocked` or `failed`, when a source did not answer) and why (`reasons`, such as `ofac:sanctioned`, `fincen:<measure>`, `merchant:listed` or `goplus:<signal>`); it is sent as no webhook. The steps `refund.wallet_asked`, `refund.wallet_answered` and `refund.sent_twice` say that a wallet of the merchant was asked for a refund in the dashboard, what became of it, and that the buyer got a refund twice; no webhook tells them. The step `wallet.erased` says that the operator took a wallet out of the invoice, at the request of the person behind it (`data.by`, `data.request`; never the wallet): in the steps before it, `erased` stands where the wallet stood, and their hashes are new, so a hash you kept from before the erasure no longer matches; no webhook tells it either.',
    {
      request: {
        params: idParam('id', 'Invoice ID.'),
        query: z.object({
          verify: z
            .enum(['true', 'false'])
            .optional()
            .openapi({ description: '`true` checks the whole hash chain, whatever the page.' }),
          limit: z
            .number()
            .int()
            .min(1)
            .max(100)
            .optional()
            .openapi({ description: 'Page size, 1 to 100 (default 100).' }),
          cursor: z.string().optional().openapi({ description: '`nextCursor` of the previous page.' }),
        }),
      },
      responses: {
        200: { description: 'The ledger.', ...json(InvoiceLedger) },
        404: refused('`invoice_not_found`.'),
        ...common,
      },
    },
  );
  for (const [path, tag, summary, description, list] of [
    [
      'refunds',
      'Refunds',
      'List the refunds of an invoice',
      'Newest first. Used by `quasar.payments.listInvoiceRefunds`.',
      RefundList,
    ],
    [
      'documents',
      'Invoices',
      'List the documents of an invoice',
      'The invoice, its receipt and its credit notes as PDF and UBL, newest first. Used by `quasar.payments.listInvoiceDocuments`.',
      InvoiceDocumentList,
    ],
  ] as const) {
    route('get', `/invoices/{id}/${path}`, tag, summary, description, {
      request: {
        params: idParam('id', 'Invoice ID.'),
        query: z.object({
          limit: z
            .number()
            .int()
            .min(1)
            .max(100)
            .optional()
            .openapi({ description: 'Page size, 1 to 100 (default 20).' }),
          cursor: z.string().optional().openapi({ description: '`nextCursor` of the previous page.' }),
        }),
      },
      responses: {
        200: { description: 'A page.', ...json(list) },
        400: refused('`invalid_request`, `invalid_cursor`.'),
        404: refused('`invoice_not_found`.'),
        ...common,
      },
    });
  }
  const file = (description: string) => ({
    description,
    content: {
      'application/pdf': { schema: z.string().openapi({ format: 'binary' }) },
      'application/xml': { schema: z.string().openapi({ format: 'binary' }) },
    },
  });
  route(
    'get',
    '/invoices/{id}/documents/{kind}',
    'Invoices',
    'Download a document',
    'The stored invoice or receipt, byte for byte as issued.',
    {
      request: {
        params: z.object({
          id: z.string(),
          kind: z
            .enum(['invoice', 'receipt', 'invoice.xml'])
            .openapi({ description: '`invoice.xml` is the UBL e-invoice.' }),
        }),
      },
      responses: {
        200: file('The file.'),
        404: refused('`invoice_not_found`, `document_not_found`.'),
        ...common,
        503: unavailable(
          '`document_pending`: the document is still being issued (waited for up to 5 seconds); ask again in a few seconds.',
        ),
      },
    },
  );
  route(
    'get',
    '/invoices/{id}/documents/credit-note/{ref}',
    'Refunds',
    'Download a credit note',
    'By the refund it credits or its number; add `.xml` for the UBL.',
    {
      request: { params: z.object({ id: z.string(), ref: z.string() }) },
      responses: { 200: file('The file.'), 404: refused('`document_not_found`.'), ...common },
    },
  );
  // What the screening of the address a refund goes to leaves to the merchant: the engine refuses the refund until they
  // confirm every one of these reasons
  const confirmReasonsField = () =>
    z.array(z.string().max(80)).max(20).optional().openapi({
      description:
        "What you send the refund in spite of: every one of the `error.reasons` of a `refund_destination_required` whose `error.reason` is `special_measure` or `merchant_list`. `fincen:<measure>`: TUWA attributes the address to an institution under that FinCEN special measure; `merchant:listed`: it is on the app's own list of addresses it takes no money from. A sanction or a GoPlus signal cannot be confirmed.",
    });
  const destinationField = (contract: string) =>
    z
      .string()
      .optional()
      .openapi({
        description: `Where it goes instead of ${contract} (\`refund_destination_required\` with \`error.reason\` \`sender_is_contract\` or \`several_senders\`). An address of the network of the payment.`,
      });
  const destinationRequired = (from: string) =>
    `\`refund_destination_required\`: \`error.reason\` says why. \`sender_is_contract\`: ${from} came from a contract (\`error.sender\`), give \`to\`. \`several_senders\`: ${from} came from several addresses (\`error.senders\`, \`error.accounts\` in all), and Quasar cannot tell which of them is the buyer's; ask the buyer, and give one of them or another address in \`to\`. \`error.mustBeWhole\` says that this refund cannot be sent in parts. \`special_measure\` or \`merchant_list\`: AML in \`block\` mode, and a FinCEN special measure or the app's own list names the address the refund would go to (\`error.destination\`, with \`error.reasons\`, \`error.measures\` and \`error.listedAt\`); give another address in \`to\`, or confirm the refund to this one with \`confirmReasons\``;
  const DESTINATION_INVALID = '`refund_destination_invalid` (`to` is not an address of the network of the payment)';
  const REFUND_UNPRICED =
    '`price_unavailable`: no fresh price for the refund now; `chain_unavailable`: the network could not be read to tell whether the sender is a contract. Try again later, or give `to` for the second.';
  const NETWORK_NOT_READ =
    "`no_rpc` with `error.reason` `read_no_rpc`: no RPC endpoint of the app reads the network of the payment (`error.network`), so Quasar cannot tell whether the sender is a contract; add one in the app's Settings, as the message says, or give `to`";
  const SENDER_UNREADABLE =
    '`chain_unavailable`: the network could not be read to tell whether the sender is a contract; try again later, or give `to`';

  route(
    'post',
    '/invoices/{id}/refunds/preview',
    'Refunds',
    'See what a refund would send',
    'Nothing is asked for. A requested refund keeps its amount until it is sent, so look first: the same amount in the invoice currency sends a different number of tokens once a volatile asset has moved. Refused as the refund would be.',
    {
      request: {
        params: idParam('id', 'Invoice ID.'),
        body: json(
          z.object({
            amount: z.string().optional().openapi({
              description:
                'In the invoice currency; everything left when omitted. Leave it out with `exact_received` and `excess` (`invalid_request` otherwise).',
            }),
            mode: z
              .enum(['fiat_value', 'exact_received', 'excess'])
              .optional()
              .openapi({
                description: `\`fiat_value\` (default), \`exact_received\` (the whole payment as received, less the overpaid excess already sent back) or \`excess\` (all of the overpaid excess left, as received, outside what the invoice may refund). ${lessFeeSentence}`,
              }),
            reason: z.string().optional(),
            to: destinationField('the wallet that paid: needed when that sender is a contract'),
            sendAtMost: sendAtMostField(),
            confirmReasons: confirmReasonsField(),
          }),
        ),
      },
      responses: {
        200: { description: 'What the refund would send.', ...json(RefundPreview) },
        400: invalid(
          `\`amount_exceeds_refundable\`, \`review_refund_must_be_whole\`, \`send_at_most_coin_only\`, ${DESTINATION_INVALID}`,
        ),
        404: refused('`invoice_not_found`.'),
        409: refused(
          `\`invoice_not_refundable\`, \`invoice_replaced\`, \`exact_refund_needs_whole_invoice\`, \`payment_unknown\`, \`sender_blocked\`: the AML check blocks the wallet the refund would go to (\`error.reason\` \`sanctions\` when a sanctions list names it, in either mode that screens); \`sender_sanctioned\`: a sanctions list names a wallet that sent the payment, so no refund of it goes to any address while it does, in either mode that screens, and with AML off while an earlier screening of the app found it on one (\`error.sender\`, \`error.reasons\`); \`screening_unavailable\`: a wallet could not be screened as the app's AML mode needs, try again later; ${destinationRequired('the payment')}; \`nothing_overpaid\`, \`excess_refunded\`, \`excess_refund_under_way\` (\`error.refundId\`); \`refund_may_have_landed\` (\`error.refundId\`); \`method_not_priced\`, \`price_no_rpc\`; ${NETWORK_NOT_READ}; \`nothing_left_after_fee\`: what the sender can send after the network fee is worth less than a cent; as the refund would be.`,
        ),
        ...common,
        503: unavailable(REFUND_UNPRICED),
      },
    },
  );
  route(
    'post',
    '/invoices/{id}/refunds',
    'Refunds',
    'Ask for a refund',
    'Prices the refund; send the amount from your wallet to `instructions.to`, then submit the transaction. A refund limit is the value of what arrived: a short payment you accepted never returns more than it brought. A retry with the same `Idempotency-Key` returns the refund the first call created while it waits for its transaction.',
    {
      request: {
        params: idParam('id', 'Invoice ID.'),
        headers: z.object({
          'Idempotency-Key': z.string().optional().openapi({
            description:
              '1–255 characters: a retry with the same key returns what the first call created. The same key for another invoice answers `idempotency_key_reused`.',
          }),
        }),
        body: json(
          z.object({
            amount: z.string().optional().openapi({
              description:
                'In the invoice currency; everything left when omitted. Leave it out with `exact_received` and `excess` (`invalid_request` otherwise).',
            }),
            mode: z
              .enum(['fiat_value', 'exact_received', 'excess'])
              .optional()
              .openapi({
                description: `\`fiat_value\` (default), \`exact_received\` (the whole payment as received, less the overpaid excess already sent back) or \`excess\` (all of the overpaid excess left, as received, outside what the invoice may refund). ${lessFeeSentence}`,
              }),
            reason: z.string().optional(),
            to: destinationField('the wallet that paid: needed when that sender is a contract'),
            sendAtMost: sendAtMostField(),
            confirmReasons: confirmReasonsField(),
          }),
        ),
      },
      responses: {
        201: { description: 'The refund and what to send where.', ...json(RefundStart) },
        400: invalid(
          `\`amount_exceeds_refundable\`, \`review_refund_must_be_whole\`, \`send_at_most_coin_only\`, ${DESTINATION_INVALID}`,
        ),
        404: refused('`invoice_not_found`.'),
        409: refused(
          `\`invoice_not_refundable\`, \`invoice_replaced\`: a correction replaced the invoice, refund the one that replaced it (\`error.replacedBy\`); \`exact_refund_needs_whole_invoice\`, \`payment_unknown\`: the payment to refund is not known; \`sender_blocked\`: the AML check blocks the wallet the refund would go to (\`error.reason\` \`sanctions\` when a sanctions list names it, in either mode that screens); \`sender_sanctioned\`: a sanctions list names a wallet that sent the payment, so no refund of it goes to any address while it does, in either mode that screens, and with AML off while an earlier screening of the app found it on one (\`error.sender\`, \`error.reasons\`); \`screening_unavailable\`: a wallet could not be screened as the app's AML mode needs, try again later; \`refund_top_up_waiting\`: a top-up of a short refund waits for its transaction; \`idempotency_key_reused\`: the key was used for another invoice, mode or amount; \`refund_not_waiting\`: the key was used for a refund already sent, finished, failed or taken back (\`error.refund\`): a new refund needs a new key; ${destinationRequired('the payment')}; \`nothing_overpaid\`: \`excess\` of an invoice that was not overpaid; \`excess_refunded\`: the overpaid excess went back already; \`excess_refund_under_way\`: a refund of the excess waits for its transaction (\`error.refundId\`), also for \`exact_received\` meanwhile; \`refund_may_have_landed\`: an earlier refund's transaction may have reached the buyer, check it (\`error.refundId\`); \`method_not_priced\`, \`price_no_rpc\`: the refund cannot be priced, as for \`POST /quotes\`; ${NETWORK_NOT_READ}; \`nothing_left_after_fee\`: what the sender can send after the network fee is worth less than a cent.`,
        ),
        ...common,
        503: unavailable(REFUND_UNPRICED),
      },
    },
  );
  route(
    'get',
    '/unmatched-transfers',
    'Refunds',
    'List unmatched transfers',
    'Transfers that reached your invoices without being tied to them by proof, newest first, a page at a time. Used by `quasar.payments.listUnmatchedTransfers` and `listUnmatchedTransfersPage`.',
    {
      request: {
        query: z.object({
          status: UnmatchedTransferStatus.optional(),
          limit: z
            .number()
            .int()
            .min(1)
            .max(100)
            .optional()
            .openapi({ description: 'Page size, 1 to 100 (default 100).' }),
          cursor: z.string().optional().openapi({ description: '`nextCursor` of the previous page.' }),
        }),
      },
      responses: {
        200: { description: 'A page of unmatched transfers.', ...json(UnmatchedTransferPage) },
        400: refused('`invalid_request`, `invalid_cursor`.'),
        ...common,
      },
    },
  );
  route(
    'get',
    '/invoices/{id}/unmatched-transfers',
    'Refunds',
    "List an invoice's unmatched transfers",
    'Used by `quasar.payments.listUnmatchedTransfers` with `invoice`.',
    {
      request: { params: idParam('id', 'Invoice ID.') },
      responses: { 200: { description: 'The unmatched transfers.', ...json(UnmatchedTransfers) }, ...common },
    },
  );
  route(
    'post',
    '/unmatched-transfers/{id}/refund',
    'Refunds',
    'Refund an unmatched transfer',
    'The whole transfer back to the wallet that sent it, or to the address in `to`; send it from your wallet, then submit the transaction. Used by `quasar.payments.refundUnmatchedTransfer`.',
    {
      request: {
        params: idParam('id', 'Unmatched transfer ID.'),
        body: json(
          z.object({
            to: destinationField('its sender: needed when a contract or several wallets sent it'),
            sendAtMost: sendAtMostField(),
            confirmReasons: confirmReasonsField(),
          }),
        ),
      },
      responses: {
        201: { description: 'The refund and what to send where.', ...json(RefundStart) },
        400: invalid(`\`send_at_most_coin_only\`, ${DESTINATION_INVALID}`),
        404: refused('`unmatched_transfer_not_found`.'),
        409: refused(
          `\`unmatched_transfer_not_refundable\` (it is not \`awaiting_refund\`), \`sender_sanctioned\` (a sanctions list names a wallet that sent it, whatever address it would go to; it goes back once the list names none of them, and with AML off the screening kept when it was held decides until screening is on again: \`error.sender\`, \`error.reasons\`), \`sender_blocked\` (AML blocks the address it would go to, or held it for a GoPlus signal or no reason named), \`screening_unavailable\` (a wallet could not be screened as the app's AML mode needs; try again later), \`refund_may_have_landed\` (an earlier refund of it may have reached its sender, check it: \`error.refundId\`), \`nothing_left_after_fee\`; ${NETWORK_NOT_READ}; ${destinationRequired('the transfer')}.`,
        ),
        ...common,
        503: unavailable(`${SENDER_UNREADABLE}.`),
      },
    },
  );
  route(
    'post',
    '/refunds/{id}/withdraw',
    'Refunds',
    'Take back a refund that waits',
    'A refund nothing has been sent for yet ends as `withdrawn`, and an unmatched transfer it was for waits for its refund again (`awaiting_refund`). Used by `quasar.payments.withdrawRefund`.',
    {
      request: { params: idParam('id', 'Refund ID.') },
      responses: {
        200: { description: 'The refund, `withdrawn`.', ...json(Refund) },
        404: refused('`refund_not_found`.'),
        409: refused(
          "`refund_not_waiting`: a transaction was submitted for it already, or it ended; `refund_operation_open`: a refund sent from the invoice's own address is under way (`error.operationId`); `refund_may_have_landed`: a transaction signed on that address for the refund may have reached the payer or still may (`error.txHash`, `error.reason`). Ask again once it can be read (`unreadable`, `not_final`); otherwise the refund is `failed` with that transaction now, and the merchant checks it in the dashboard.",
        ),
        ...common,
      },
    },
  );
  route(
    'post',
    '/refunds/{id}/close-short',
    'Refunds',
    'Close a short refund without sending the rest',
    'Closes a refund that arrived short (`status` `failed`, `failureReason` `amount_short`) at the amount that actually reached the buyer (`deliveredCryptoAmount`, `deliveredAmount`), and issues a credit note for that delivered amount when one is due (none for an `excess` refund, an unmatched transfer, or an invoice a correction replaced). `status` stays `failed` and `failureReason` becomes `amount_short_closed`. This cannot be undone: the refund cannot be topped up or reopened later, and the credit note cannot be deleted. Anything left on the invoice can still be returned in a new refund. Records `refund.short_closed` in the invoice ledger (never emits `refund.confirmed`); when a credit note is issued and the invoice status changes, `invoice.partially_refunded` or `invoice.refunded` carries the closed refund. Used by `quasar.payments.closeShortRefund`.',
    {
      request: { params: idParam('id', 'Refund ID.') },
      responses: {
        200: {
          description: 'The closed refund (`status` `failed`, `failureReason` `amount_short_closed`).',
          ...json(Refund),
        },
        404: refused('`refund_not_found`.'),
        409: refused(
          '`refund_short_already_closed`: this short refund is already closed; `refund_not_short`: the refund is not a failed short refund with a recorded delivered amount, or a top-up for it is under way or confirmed.',
        ),
        ...common,
      },
    },
  );
  route('get', '/refunds/{id}', 'Refunds', 'Read a refund', 'Used by `quasar.payments.getRefund`.', {
    request: { params: idParam('id', 'Refund ID.') },
    responses: { 200: { description: 'The refund.', ...json(Refund) }, 404: refused('`refund_not_found`.'), ...common },
  });
  route(
    'post',
    '/refunds/{id}/submit',
    'Refunds',
    'Submit the refund transaction',
    "Once final, the refund is confirmed and `refund.confirmed` sent. A credit note comes with a confirmed refund of the invoice's payment, one for a refund that arrived short and its top-up together, and none with a refund of the overpaid excess alone, of a transfer tied to no invoice or on an invoice a correction replaced (the credit note of the correction credited all of it). It may come from any wallet but the buyer's: the recipient and every wallet that paid the invoice. A transaction submitted for a refund taken back meanwhile is answered `409` and still recorded on the refund (`failed`, `transaction_failed`); `refund.failed` with `mightHaveLanded` may follow. Answered when the organization's quota is used up: the money has moved already.",
    {
      request: {
        params: idParam('id', 'Refund ID.'),
        body: json(
          z.object({
            txHash: z.string().openapi({ description: 'The refund transaction (hash or Solana signature).' }),
            from: z.string().openapi({ description: 'The wallet it was sent from.' }),
          }),
        ),
      },
      responses: {
        202: { description: 'The refund, `submitted`.', ...json(Refund) },
        400: invalid(
          '`invalid_transaction` (not a transaction of the refund chain), `invalid_sender` (not an address of the refund chain)',
        ),
        404: refused('`refund_not_found`.'),
        409: refused(
          "`refund_not_submittable`; `refund_from_buyer`: a wallet that paid the invoice cannot send its refund; `refund_operation_open`: a refund sent from the invoice's own address is under way; `refund_may_have_landed`: a transaction signed on that address for the refund may have reached the payer or still may, so yours was not taken: check both in the dashboard; `transaction_already_used`: an invoice credited the transaction as a payment, or another refund has it (one handed over as a payment through a checkout that paid nothing becomes the refund's).",
        ),
        ...common,
      },
    },
  );
  route(
    'post',
    '/quotes',
    'Invoices',
    'Price an amount',
    'The price of an amount in a payment method now; nothing is locked.',
    {
      request: {
        body: json(z.object({ amount: z.string(), currency: Currency.optional(), methodId: z.string() })),
      },
      responses: {
        200: { description: 'The price.', ...json(PaymentQuote) },
        400: invalid(),
        404: refused('`method_not_found`.'),
        409: refused(
          "`method_not_priced`: the method has no price source; `price_no_rpc`: the price is read on a network the app has no RPC endpoint for (`error.network`), so asking again changes nothing until you add one in the app's Settings, as the message says.",
        ),
        ...common,
        503: unavailable('`price_unavailable`: no fresh price now.'),
        ...dailyUnits,
      },
    },
  );
  route(
    'get',
    '/methods',
    'Invoices',
    'List payment methods',
    'The active methods of the app, in their order, each with why the checkout does not offer it, if it does not (`notOffered`).',
    {
      responses: {
        200: {
          description: 'The methods.',
          ...json(z.object({ object: z.literal('list'), data: z.array(PaymentMethod) })),
        },
        ...common,
      },
    },
  );

  // -------------------------------------------------------------------------
  // Checkout (the buyer's browser, with the checkout token)
  // -------------------------------------------------------------------------
  const Instructions = z
    .discriminatedUnion('family', [
      z.object({
        family: z.literal('eip155'),
        chainId: z.number(),
        to: z.string(),
        token: z.string(),
        amount: z.string(),
        decimals: z.number(),
        symbol: z.string(),
      }),
      z.object({
        family: z.literal('solana'),
        chainId: z.string(),
        to: z.string(),
        token: z.string(),
        amount: z.string(),
        decimals: z.number(),
        symbol: z.string(),
        reference: z.string(),
        solanaPayUrl: z.string(),
      }),
    ])
    .openapi('PaymentInstructions', {
      description: 'What the wallet sends: the exact amount in base units to `to`; Solana transfers carry `reference`.',
    });
  const PayerProofKind = z
    .enum(['eoa', 'eip1271', 'eip6492', 'authorization', 'authorization_eip1271'])
    .openapi('PayerProofKind', {
      description:
        "How a wallet confirmed the invoice: `eoa` (an EIP-191 signature, valid on every EVM network), `eip1271` or `eip6492` (a smart wallet whose contract, deployed or not yet, accepted the signature on its network: valid there only), `authorization` (the EIP-3009 authorization of the gasless relay, signed by the wallet's own key: valid on every EVM network), `authorization_eip1271` (the same authorization signed by a deployed smart wallet, which its contract and the token accepted on its network: valid there only).",
    });
  const RejectedPayment = z
    .object({
      txKey: z.string().openapi({
        description:
          "The transaction's `txKey`, or the `userOpHash` of a gasless relay that failed before it had a transaction.",
      }),
      reason: z.string().openapi({
        description:
          "Why: `reverted`, `cancelled`, `expired`, `no_matching_transfer`, `reference_missing` (a Solana Pay transfer without the invoice's reference whose amount alone does not tie it to the invoice: final, `movedMoney`; with `unmatched` it is an unmatched transfer on this invoice, which the merchant can refund to the wallet that sent it, and it does not change the invoice), `too_early`, `tx_already_used` (the transaction pays another invoice of the merchant: the one the wallet that sent it confirmed, or whose mark it carries, also when this invoice handed it over first or claimed it), `not_found`, `timeout`, `replaced`, `payer_mismatch` (a transfer from another wallet than the quoted one) and `payer_unconfirmed` (from the quoted wallet, which never confirmed the invoice): final, `movedMoney`; with `unmatched` Quasar recorded it as an unmatched transfer, which the merchant can refund to the wallet that sent it, and it does not change the invoice, `native_from_contract_unverifiable`, `invoice_not_payable` (a transfer to an invoice paid, under review or refunded already), `below_minimum` (worth less than one minor unit of the invoice currency: final, `movedMoney`, with no webhook or email), `too_many_transfers` (10 unmatched transfers are on the invoice already: final, `movedMoney`), `too_many_parts` and `quote_changed` (with `unmatched`: the merchant returns them to the wallet that sent them), `settlement_failed` (the network confirmed the transaction but Quasar has not recorded it yet: not final, `movedMoney`; Quasar settles it again daily for 30 days after it learned of it, while `rechecked`), `unresolved_after_24h` (final: no result seen on chain within 24 hours, only for a transaction Quasar read again after that day and the network does not have), a relay reason (`user_operation_lost`…), or `transaction_failed`.",
      }),
      final: z.boolean().openapi({
        description:
          'Whether the transaction can never pay the invoice: the buyer may pay again. A final one may still have moved money: read `movedMoney`, and offer no plain second payment while it is set.',
      }),
      userOpHash: z.string().optional().openapi({ description: 'The relay operation the transaction came from.' }),
      original: z
        .string()
        .optional()
        .openapi({ description: 'The transaction the checkout handed over, when this one replaced it (sped up).' }),
      replacedBy: z.string().optional().openapi({
        description: 'What took the place of a `cancelled` payment: the transaction the wallet cancelled it with.',
      }),
      movedMoney: z.literal(true).optional().openapi({
        description:
          'Set when the transaction succeeded on chain without paying the invoice (`no_matching_transfer`, `reference_missing`, `too_early`, `tx_already_used`, `payer_mismatch`, `payer_unconfirmed`, `native_from_contract_unverifiable`, `invoice_not_payable`, `below_minimum`, `too_many_transfers`, `too_many_parts`, `quote_changed`), or Quasar has not recorded it yet (`settlement_failed`): it may have moved money, final or not. Never tell the buyer that it did not go through or that nothing was charged, and offer no plain second payment: say that this transaction does not pay the invoice (for `payer_mismatch` and `payer_unconfirmed`: that the merchant returns it to the wallet that sent it; for `settlement_failed`: that Quasar has not recorded it yet, and that it tries again daily only while `rechecked`; never offer a second payment for it), and to contact the merchant if money left the wallet.',
      }),
      rechecked: z.literal(true).optional().openapi({
        description:
          'Set while Quasar still reads the transaction again: a rejection for `not_found`, `timeout` or `replaced` of a payment Quasar learned of within the last 24 hours that nothing has resolved since (still unresolved after the 24 hours, it is closed with the final reason `unresolved_after_24h`), or a `settlement_failed` one Quasar still settles again daily (for 30 days after it learned of the payment). Only then may the page promise that Quasar checks the payment again. Any other rejection that is not `final` (a relay operation lost, `transaction_failed`, a transfer from another wallet…) is never read again: ask the buyer to contact the merchant with the transaction hash if money left the wallet.',
      }),
      unmatched: z.literal(true).optional().openapi({
        description:
          'Set when Quasar recorded the transfer as an unmatched transfer, which the merchant can refund to the wallet that sent it; the invoice does not change. Promise a refund only then.',
      }),
      otherInvoice: z.string().optional().openapi({
        description:
          'The invoice of the merchant the transaction is credited to or recorded on, when Quasar names it. With `unmatched` it is tied to that invoice and does not pay it.',
      }),
    })
    .openapi('CheckoutRejectedPayment');
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _checkRejectedPayment: z.ZodType<CheckoutRejectedPayment> = RejectedPayment;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _wholeRejectedPayment: LeftOut<CheckoutRejectedPayment, typeof RejectedPayment> = NOTHING;

  const ReviewReason = z.enum(['screening', 'late', 'overpaid', 'quote_expired', 'unverified_arrival']);
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _allReviewReasons: NamesAll<CheckoutReview['reason'], z.infer<typeof ReviewReason>> = true;

  const UnverifiedArrivals = z
    .array(
      z
        .object({
          chainId: z.string().openapi({ description: 'CAIP-2 chain.' }),
          amount: z.string().nullable().openapi({
            description: 'What arrived, in base units of the coin; `null` when Quasar could not tell.',
          }),
          blockNumber: z.string().openapi({ description: 'The block it arrived in.' }),
          at: z.string().openapi({ description: 'When Quasar recorded it.' }),
        })
        .openapi('CheckoutUnverifiedArrival'),
    )
    .optional()
    .openapi({
      description:
        "Coin that reached the invoice's own address inside a contract's call (an exchange's batch withdrawal, a Safe), which Quasar cannot confirm, the latest first: the money arrived and the merchant checks it. While one is listed, offer no payment and never say that nothing was charged. Empty again once the merchant said that it is no payment of the invoice. Coin under 1% of what the quote asks for is not listed.",
    });
  const PayoutRecord = z
    .object({
      version: z.literal(1),
      type: z.literal('address'),
      app: z.string().openapi({ description: 'The Quasar app whose payments the wallet receives.' }),
      chains: z.array(z.string()).openapi({
        description: 'The networks it receives on: CAIP-2, of one family, sorted and without repeats.',
      }),
      address: z.string().openapi({ description: 'The wallet: EVM in its checksum form (EIP-55), or Solana.' }),
      issuedAt: z.string().openapi({ description: 'When the record was made: ISO 8601 in UTC with milliseconds.' }),
    })
    .openapi('PayoutRecord', {
      description:
        "A receiving wallet's signed word that it takes the payments of a Quasar app on the networks it names. The wallet signs the text the record makes, line by line (`payoutRecordText` of `@tuwaio/quasar-sdk/checkout`): EIP-191 `personal_sign` on EVM (an ordinary wallet once for every EVM network, a smart wallet for one network, through its contract: ERC-1271 or ERC-6492), Ed25519 on Solana.",
    });

  const MetaAddressRecord = z
    .object({
      version: z.literal(2),
      type: z.literal('meta-address'),
      app: z.string().openapi({ description: 'The Quasar app whose invoices get the addresses.' }),
      chains: z.array(z.string()).openapi({
        description: 'The EVM networks the addresses take payments on: CAIP-2, sorted and without repeats.',
      }),
      address: z.string().openapi({
        description:
          'The payout wallet that made the keys and signed the record: an ordinary wallet (EOA), in its checksum form.',
      }),
      metaAddress: z.string().openapi({
        description:
          'The ERC-5564 meta-address: `st:eth:0x`, then the spending and the viewing public key, compressed.',
      }),
      keyDomain: z.string().openapi({ description: 'The host the keys were made on.' }),
      keyAppId: z.string().openapi({ description: 'The app the keys were made for.' }),
      issuedAt: z.string().openapi({ description: 'When the record was made: ISO 8601 in UTC with milliseconds.' }),
    })
    .openapi('MetaAddressRecord', {
      description:
        "A payout wallet's signed word that its keys receive the payments of a Quasar app at an address of their own for each invoice (ERC-5564). The wallet signs the text the record makes (`metaAddressRecordText` of `@tuwaio/quasar-sdk/checkout`) with EIP-191 `personal_sign`: an ordinary wallet only, as the keys come from its signature.",
    });

  const CheckoutQuote = z
    .object({
      object: z.literal('checkout_quote'),
      methodId: z.string(),
      payer: z.string().nullable(),
      cryptoAmountExpected: z.string().openapi({ description: 'The whole invoice at the quoted rate, in base units.' }),
      amountDue: z.string().openapi({
        description:
          'What must still arrive, in base units: `cryptoAmountExpected`, or on an underpaid invoice what is left of it, at the same rate.',
      }),
      amountToSend: z.string().openapi({ description: '`amountDue` grossed up for a transfer fee, in base units.' }),
      rateHeldUntil: z.string().nullable().openapi({
        description:
          'On the quote of a rest in an asset that moves against the invoice currency: until when its rate holds. A payment after this time waits for the merchant to accept or refund it (`review.reason` `quote_expired`).',
      }),
      transferFee: z
        .object({ bps: z.number(), maxFee: z.string().nullable(), source: z.enum(['contract', 'method']) })
        .nullable(),
      decimals: z.number(),
      symbol: z.string(),
      lockedAt: z.string().nullable().openapi({
        description:
          'When the price was locked. The rest of an underpaid invoice keeps the time of its first price, whose rate it takes.',
      }),
      answeredAt: z.string().openapi({
        description:
          "The engine's clock when it answered: compare the times of the quote with it, not with the page's clock.",
      }),
      expiresAt: z.string().nullable(),
      reference: z.string().nullable(),
      rates: z.unknown(),
      markupBps: z.number(),
      discountBps: z.number(),
      instructions: Instructions,
      gasless: z
        .object({
          relay: z
            .object({
              typedData: z.object({
                domain: z.record(z.string(), z.unknown()),
                types: z.record(z.string(), z.array(z.object({ name: z.string(), type: z.string() }))),
                primaryType: z.string(),
                message: z.record(z.string(), z.string()),
              }),
            })
            .optional(),
          paymaster: z
            .object({ calls: z.array(z.object({ to: z.string(), value: z.string(), data: z.string() })) })
            .optional(),
        })
        .nullable()
        .openapi({
          description:
            'What the merchant sponsors: sign `relay.typedData` (EIP-3009) and post it to `relay/authorize`, then send the call it answers from a one-time account through the `paymaster` route; or send `paymaster.calls` with the `paymaster` route as the ERC-7677 paymaster service.',
        }),
      payerProof: z
        .object({ required: z.boolean(), proven: z.boolean(), kind: PayerProofKind.nullable() })
        .optional()
        .openapi({
          description:
            'Whether the quoted wallet confirmed the invoice (`payer-proof`): `required` on an EVM method, `proven` once it did. An unconfirmed EVM quote exists only for a method the gasless relay may pay: the relay confirms the wallet itself, while a transfer or a paymaster payment from it needs `payer-proof` first, or Quasar credits it to no invoice and the merchant returns it.',
        }),
      payee: z
        .object({
          record: PayoutRecord,
          signature: z.string().openapi({
            description: 'Of the text of the record: hex (EIP-191) on EVM, base58 (Ed25519) on Solana.',
          }),
        })
        .nullable()
        .optional()
        .openapi({
          description:
            "The payout record of the receiving address (`instructions.to`) with its wallet's signature. A checkout shows the address and asks the wallet to pay only once every place of the address (the instructions, the EIP-3009 authorization, the paymaster calls, the Solana Pay link) names it, the record covers the quote's network and address, the signature is the address's own, and the merchant's pinned addresses (`#payout=` of the payment link), when given, include it. `null`: no record covers the address (Quasar no longer offers or quotes such a method). Left out by Quasar versions before payout records.",
        }),
      invoiceAddress: z
        .object({
          record: MetaAddressRecord,
          signature: z.string().openapi({ description: 'Of the text of the record: hex (EIP-191 `personal_sign`).' }),
          index: z.string().openapi({ description: "The invoice's index under its keys, in decimal." }),
          ephemeralPrivateKey: z.string().openapi({
            description:
              'The one-time private key `r` of the address (`0x` hex): with the meta-address it gives the address. It shows only that the address comes from the meta-address; it opens nothing.',
          }),
        })
        .nullable()
        .optional()
        .openapi({
          description:
            "When the quote is paid to the invoice's own address (`instructions.to`): the payout wallet's signed meta-address record and the one-time key the address comes from. A checkout derives the address from them and checks the record's signature before it shows the address (`checkQuotePayee` of `@tuwaio/quasar-sdk/checkout`); the merchant's pinned addresses name the payout wallet, as the address of each invoice is new. Left out, or `null`, when the quote is paid to the method's wallet; `null` too once the invoice is closed (paid, refunded, expired or cancelled), as a checkout shows no address to pay then.",
        }),
    })
    .openapi('CheckoutQuote', { description: 'A quote locked to the payer until `expiresAt`.' });
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _checkCheckoutQuote: z.ZodType<CheckoutQuote> = CheckoutQuote;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _wholeCheckoutQuote: LeftOut<CheckoutQuote, typeof CheckoutQuote> = NOTHING;

  const CheckoutView = z
    .object({
      object: z.literal('checkout'),
      merchant: z
        .object({
          name: z.string(),
          website: z.string().nullable().openapi({ description: 'http(s) link.' }),
          supportEmail: z.string().nullable(),
          logo: z.boolean().openapi({ description: 'Whether `GET /v1/payments/checkout/{token}/logo` serves a logo.' }),
          seller: z
            .object({
              legalName: z.string().nullable(),
              tradingName: z.string().nullable(),
              address: z.string().nullable(),
              country: z.string().nullable(),
              registrationNumber: z.string().nullable(),
              taxId: z.string().nullable(),
            })
            .nullable()
            .openapi({ description: 'The seller as the invoice document names them.' }),
          links: z
            .object({
              terms: z.string().nullable(),
              refundPolicy: z.string().nullable(),
              privacy: z.string().nullable(),
            })
            .openapi({ description: "The merchant's policies; http(s) links only." }),
          fundingUrl: z.string().nullable().openapi({
            description:
              'A page where buyers get the token, for a wallet with too little. Always `null` in Quasar Cloud.',
          }),
        })
        .openapi({ description: 'Who is paid and on what terms.' }),
      theme: z
        .object({
          mode: z.enum(['system', 'light', 'dark']),
          accentColor: z.string().nullable().openapi({ description: '`#rrggbb`; `null` for the default.' }),
        })
        .openapi({ description: 'The look the merchant chose; `system` follows the buyer device.' }),
      invoice: z.object({
        id: z.string(),
        number: z.string().nullable(),
        status: InvoiceStatus,
        environment: Environment.nullable(),
        currency: Currency,
        total: z.union([z.string(), z.number()]),
        totalMinor: z.string().nullable(),
        lineItems: z.array(
          z.object({
            name: z.string(),
            description: z.string().optional(),
            quantity: z.string(),
            unitPrice: z.string(),
            taxCategory: TaxCategory,
            taxRate: z.string(),
            netMinor: z.string(),
          }),
        ),
        locale: Locale.nullable(),
        dueAt: z.string().nullable().openapi({
          description:
            'When it stops being payable. A payment Quasar learned of before it (handed over to `/submit`, sent through the `paymaster` route after `relay/authorize`, or a Solana Pay transfer in a block before it: an invoice quoted in a Solana method stays open until Quasar has read its Solana Pay reference at least 30 seconds past `dueAt`) may still confirm for up to 30 minutes after it: the invoice stays payable meanwhile, so `expired` and the `invoice.expired` webhook can come up to 30 minutes after `dueAt`. Confirmed in time, it pays the invoice as usual, except in an asset not pegged to the invoice currency when its block is more than 60 seconds past the end of the locked quote (`needs_review`, `quote_expired`). A payment handed over after `dueAt`, or one that confirms after the invoice expired (Quasar reads a payment whose tracker lost sight of it again for 24 hours), needs review as late, with its AML screening.',
        }),
        successUrl: z.string().nullable(),
        cancelUrl: z.string().nullable(),
        amountPaid: z.string().nullable().openapi({ description: 'Base units of the quoted asset received so far.' }),
        closed: z.literal(true).optional().openapi({
          description:
            'Set on an `expired` invoice the merchant closed while it was underpaid: its page says so, and that the seller returns what arrived.',
        }),
        restPayable: z.boolean().openapi({
          description:
            'Whether the rest of an underpaid invoice can be quoted now: something is left, it is not past the due date, and its method is offered. While it is not, `methods` is empty, and the seller can change that.',
        }),
        originWallet: z.string().nullable().openapi({
          description: 'The wallet that paid an underpaid invoice first, the only one that pays the rest.',
        }),
        review: z.object({ reason: ReviewReason }).nullable().openapi({
          description:
            "Why a payment waits for, or was flagged to, the seller. `screening`: the sender did not pass the AML check (also a late one). `unverified_arrival`: a contract sent the coin to the invoice's own address, or to the payout wallet, inside its own call (an exchange withdrawal, a Safe, a smart account), which Quasar cannot confirm: the seller checks it. A transfer Quasar could tie to no invoice never puts the invoice under review: it is a rejected payment with `unmatched`, which the seller returns to the wallet that sent it.",
        }),
        refundedTotalMinor: z.string().nullable().openapi({ description: 'Refunded, in minor units (cents).' }),
        payments: z
          .array(
            z.object({
              txKey: z.string().openapi({ description: 'The transaction: its hash, or its Solana signature.' }),
              original: z.string().optional().openapi({
                description:
                  'The hash the checkout handed over, when this transaction replaced it (sped up in the wallet).',
              }),
              chainId: z.string().nullable().openapi({ description: 'CAIP-2 chain of the transfer.' }),
              amount: z
                .string()
                .openapi({ description: 'What it credited to the invoice, in base units of the token.' }),
              symbol: z.string().nullable().openapi({
                description: 'The token it was paid in; `null` when the merchant no longer has that payment method.',
              }),
              decimals: z
                .number()
                .nullable()
                .openapi({ description: 'The decimals of that token; `null` like `symbol`.' }),
              from: z.string().nullable().openapi({
                description: 'The address that sent it (the first one, when a Solana transfer names several).',
              }),
              at: z.string().openapi({
                description: 'When the network included it, or when Quasar verified it if the network named no time.',
              }),
            }),
          )
          .optional()
          .openapi({
            description:
              'Every transfer credited to the invoice, oldest first: an invoice paid in parts has several, and the replacement of a corrected paid invoice lists the transfers of the invoice it replaced. Empty until something is credited.',
          }),
        pendingPayments: z.number().optional().openapi({
          description:
            'Payments of the invoice handed over and still on their way, whoever handed them over: tracked transactions not yet verified or rejected (recorded within the last 25 minutes), gasless relays still sending (within 35 minutes), and claims of this invoice on a transaction another invoice handed over first that Quasar has not decided yet (made within 25 minutes). A page that finds one on its way should not offer to pay.',
        }),
        rejectedTxKeys: z.array(z.string()).optional().openapi({
          description:
            'Every key a failed payment may be known by, latest first: the `txKey` of a rejected transaction, the hash the checkout handed over when a sped-up transaction replaced it, the `userOpHash` of a gasless relay. Read `rejectedPayments` for why.',
        }),
        rejectedPayments: z.array(RejectedPayment).optional().openapi({
          description:
            'The payments that failed, latest first (at most 10). `final`: the transaction can never pay the invoice (`reverted`, `cancelled`, `expired` Solana blockhash, `no_matching_transfer`, `reference_missing`, `too_early`, `tx_already_used`, `payer_unconfirmed`, `chain_mismatch`, `no_quote`, `no_payment_method`, a relay the bundler refused or never sent, `unresolved_after_24h`), so the buyer may pay again; otherwise (`not_found`, `timeout`, `replaced`, `payer_mismatch`, `settlement_failed`…) the money may still be on its way or with the merchant: ask the buyer to check the wallet before paying again (for `settlement_failed`, confirmed on chain, to contact the merchant and not pay again). `movedMoney`: the transaction went through without paying the invoice, or Quasar has not recorded it yet, and may have moved money. `rechecked`: Quasar still reads the transaction again (a `not_found`, `timeout` or `replaced` rejection, for 24 hours after Quasar learned of the payment, while `unresolvedPayments` counts it: if it arrives, it is recorded, paid within the grace, else under review as late; once Quasar reports `unresolvedPayments` 0, such a rejection was resolved; a `settlement_failed` one for 30 days). A transaction sped up in the wallet is followed under its new hash and not rejected; `original` is the hash the checkout handed over.',
        }),
        paymentCountsUntil: z.string().nullable().optional().openapi({
          description:
            'While the invoice is payable and a payment Quasar learned of before `dueAt` is on its way: until when the invoice waits for it (`dueAt` plus 30 minutes); `null` otherwise. Say from it, not from the browser clock, that the payment was sent in time.',
        }),
        unresolvedPayments: z.number().optional().openapi({
          description:
            'Payments of the invoice that may still arrive: tracked transactions neither verified nor rejected for good (also one stuck past the 25 minutes `pendingPayments` counts, and one rejected with `not_found`, `timeout` or `replaced`), which Quasar reads again for 24 hours after it learned of them and then closes (`unresolved_after_24h`), gasless relays still sending, and claims of this invoice on a transaction another invoice handed over first that Quasar has not decided yet. While it is above 0, do not offer a plain second payment and never tell the buyer that nothing was charged.',
        }),
        unverifiedArrivals: UnverifiedArrivals,
        paidAt: z.string().nullable().optional().openapi({
          description: 'When the invoice was paid; `null` until then.',
        }),
        onTimeTxKeys: z.array(z.string()).optional().openapi({
          description:
            "Every key (`txKey`, hash, the hash a sped-up transaction replaced, the relay `userOpHash`) of the payments that count as sent in time: Quasar learned of them before `dueAt` (all of them without a `dueAt`); at most the latest 20 transactions and 10 relays. Match the page's own keys against it, not the browser clock.",
        }),
        replacedBy: z
          .object({ number: z.string().nullable(), checkoutToken: z.string().nullable() })
          .nullable()
          .openapi({
            description: 'The invoice that replaced this one after a correction; its checkout token while payable.',
          }),
      }),
      buyer: z.object({
        collect: z.enum(['off', 'email', 'full']),
        required: z.boolean(),
        companyInvoice: z.boolean(),
      }),
      consent: z
        .object({
          text: z.string().openapi({ description: "The merchant's words, up to 500 characters." }),
          required: z.boolean().openapi({ description: 'The buyer cannot pay without ticking it.' }),
        })
        .nullable()
        .openapi({
          description:
            'A line the buyer ticks before paying, such as a request to start a service at once; `null` when the merchant asks none. The quote records the tick in the ledger (`consent.given`) and the receipt email repeats the text.',
        }),
      amlScreening: z.boolean().openapi({
        description:
          '`true` when the merchant checks paying wallets before payment: in Quasar Cloud always, on a self-hosted node while the AML mode of the app is `block` or `flag`. The checkout says so to the buyer only then.',
      }),
      methods: z
        .array(
          z.object({
            id: z.string(),
            name: z.string(),
            symbol: z.string(),
            chainId: z.string(),
            assetId: z.string().nullable(),
            decimals: z.number(),
            gasless: z.string().nullable(),
            featured: z.boolean(),
            markupBps: z.number().openapi({ description: 'Costs this much more than the total, in basis points.' }),
            discountBps: z.number().openapi({ description: 'Costs this much less than the total, in basis points.' }),
            payerProof: z.enum(['before_quote', 'unless_relayed', 'none']).optional().openapi({
              description:
                'When the paying wallet confirms the invoice (`payer-proof`): `before_quote` (EVM: before the price, else the quote answers `409 payer_proof_required`), `unless_relayed` (an EVM method the gasless relay may pay: the price first; the relay confirms the wallet itself, a transfer or a paymaster payment needs the proof first), `none` (Solana: the quote reference ties the transfer).',
            }),
            ownAddress: z.boolean().optional().openapi({
              description:
                "Whether a quote of the method goes to an address of the invoice's own (ERC-5564): a payment there is tied to the invoice by its address, so it needs no confirmed wallet, and the page may lock the price with no payer for a QR code that a phone wallet, or an exchange, pays (`quote.invoiceAddress`). Left out by Quasar versions before invoice addresses.",
            }),
          }),
        )
        .openapi({
          description:
            'The methods that take this invoice. Empty when no new payment can start now, for example while the seller takes none: in an interface of your own, say that the invoice cannot be paid now instead of showing an empty choice. A buyer who may have paid already still gets the method of their price.',
        }),
      payerProofs: z
        .array(
          z.object({
            payer: z.string().openapi({ description: 'CAIP-10 account on the network it confirmed on.' }),
            kind: PayerProofKind,
            chainId: z.string().openapi({ description: 'CAIP-2 network it confirmed on.' }),
            confirmedAt: z.string(),
          }),
        )
        .optional()
        .openapi({
          description:
            'The wallets that confirmed this invoice, oldest first: one confirmation per invoice and wallet, so a reopened page asks none of them to sign again.',
        }),
      quoteTtlSeconds: z.number().openapi({ description: 'How long a locked quote holds, in seconds.' }),
      quote: CheckoutQuote.nullable(),
    })
    .openapi('CheckoutView', { description: 'What a checkout token opens.' });
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _checkCheckoutView: z.ZodType<CheckoutView> = CheckoutView;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _wholeCheckoutInvoice: LeftOut<CheckoutView['invoice'], typeof CheckoutView.shape.invoice> = NOTHING;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _wholeCheckoutPayment: LeftOut<
    CheckoutPayment,
    ReturnType<typeof CheckoutView.shape.invoice.shape.payments.unwrap>['element']
  > = NOTHING;

  const tokenParam = z.object({ token: z.string().openapi({ description: 'The checkout token of the invoice.' }) });
  const checkout = (
    method: 'get' | 'post',
    path: string,
    summary: string,
    description: string,
    extra: Pick<RouteConfig, 'request' | 'responses'>,
  ) =>
    registry.registerPath({
      method,
      path: `${P}/checkout/{token}${path}`,
      tags: ['Checkout'],
      summary,
      description: `${description} No key: the token opens this invoice only; a browser may call from the app's domains (any, when it lists none).`,
      responses: extra.responses,
      request: { params: tokenParam, ...extra.request },
    });
  // The routes of the page that start a payment answer it while the node has paused new payments; a payment handed
  // over already goes on (`submit`, `paymaster`)
  const checkoutPaused =
    '`checkout_paused`: the node has paused new payments, as its database reached the size its operator set. A payment handed over already still goes on (`submit`). Ask again after `Retry-After` (300 seconds): the pause ends by itself once the database is under 95% of that size.';
  // What starts a payment is refused while the seller takes none; a payment sent already and the reads are not
  const SELLER_CLOSED =
    '`app_disabled` (the app is switched off), `data_processing_required`, `payments_country_required`, `payments_review_required`, `payments_request_required`, `payments_country_not_supported`: the seller takes no new payments now, and the buyer can do nothing about it. A payment sent already is still taken (`submit`)';
  const checkoutErrors = {
    404: refused('`checkout_not_found`: a wrong or replaced token.'),
    403: refused('`origin_not_allowed`, `payments_disabled`.'),
    429: refused('`rate_limited`: 120 calls a minute per token.'),
  };

  checkout(
    'get',
    '',
    'Open a checkout',
    'The invoice, its methods and the locked quote. A method whose stored minimum or maximum cannot be read is not offered. Used by `createCheckoutStore`.',
    {
      responses: { 200: { description: 'The checkout.', ...json(CheckoutView) }, ...checkoutErrors },
    },
  );
  checkout(
    'post',
    '/quote',
    'Lock a quote',
    "Screens the payer (AML) and locks the price for the method; a new quote replaces the open one. On an underpaid invoice it quotes the rest instead (`amountDue`): only to the wallet and in the method that paid first, at the rate that payment was quoted, with no consent asked again and no gasless offer, in new quote windows up to the due date (`rateHeldUntil` says until when the rate of a moving asset holds). A Solana Pay QR quote has no payer. An EVM payer must have confirmed the invoice first (`payer-proof`), checked before screening and pricing, unless the gasless relay may pay the method (`methods[].payerProof` `unless_relayed`). A gasless relay or a sponsored smart wallet counts as a payment on its way for up to 66 minutes (the relay's give-up time and a minute; a sponsorship as long as its quote, up to an hour): meanwhile `payment_on_its_way`, no plain payment.",
    {
      request: {
        body: json(
          z.object({
            methodId: z.string(),
            payer: z.string().optional().openapi({ description: 'CAIP-10 account.' }),
            consentGiven: z
              .boolean()
              .optional()
              .openapi({ description: 'The buyer ticked the checkout `consent`; a required one must be `true`.' }),
          }),
        ),
      },
      responses: {
        200: { description: 'The quote and its payment instructions.', ...json(CheckoutQuote) },
        400: invalid('`payer_required`, `payer_chain_mismatch`'),
        409: refused(
          '`payer_mismatch` (the rest of an underpaid invoice is paid from the wallet that paid first, `error.originWallet`), `rest_method_mismatch` (and with the method that paid first, `error.methodId`), `buyer_required`, `consent_required` (a required consent without `consentGiven: true`), `payer_proof_required` (the EVM wallet, `error.payer`, has not confirmed the invoice: `payer-proof` first), `invoice_expired`, `invoice_processing`, `invoice_not_payable`, `amount_out_of_range`, `method_not_priced` (nothing prices the method), `price_no_rpc` (its price is read on a network the app has no RPC endpoint for) or `no_rpc` (the app has no RPC endpoint for the network of the method, so Quasar would not see the payment), `rouble_asset` (an asset backed by the Russian rouble, in which no invoice is paid) or `token_retired` (another token has taken the place of this one on its network): the checkout offers no such method; `testnet_required` (an invoice of a test app is paid on a test network only), `mainnet_required` (one of a live app on a main network only), `receiving_keys_changed` (the seller turned invoice addresses off meanwhile: ask for the quote again), `payment_on_its_way` (a payment of the invoice is being followed: wait for it, the quote it pays stays), `native_from_contract` (a smart wallet cannot pay in this coin: choose a token), `payer_is_recipient` (the payer is the wallet the method is paid to: its transfer would pay nothing), `too_many_payments` (the invoice was handed 50 transactions already: the buyer contacts the seller, before any money moves), `payee_unsigned` (the wallet of the receiving address has not signed its payout record yet: the merchant signs it in the dashboard, or in the admin panel of a self-hosted node), `too_many_quotes` (the link was priced 50 times, before the wallet is screened or the invoice priced: the seller gives a new link, `POST /invoices/{id}/checkout`, which quotes again).',
        ),
        503: refused(
          `\`screening_unavailable\` (AML in \`block\` mode while a source is down), \`price_unavailable\`. ${checkoutPaused}`,
        ),
        ...checkoutErrors,
        404: refused('`checkout_not_found`, `method_not_found`.'),
        403: refused(
          `\`payer_blocked\` (AML), \`payer_not_expected\`, \`origin_not_allowed\`, \`payments_disabled\`; ${SELLER_CLOSED}.`,
        ),
      },
    },
  );
  const PayerProofMessageSchema = z
    .object({
      object: z.literal('payer_proof_message'),
      payer: z.string().openapi({ description: 'The wallet, CAIP-10, the EVM address checksummed.' }),
      proven: z
        .boolean()
        .openapi({ description: 'The wallet confirmed this invoice already (on this network, for a smart wallet).' }),
      message: z.string().openapi({ description: 'The EIP-4361 message to sign as it is, with `personal_sign`.' }),
      domain: z.string().openapi({ description: 'The site the message names: the host of the request `Origin`.' }),
      chainId: z.string().openapi({ description: 'CAIP-2 network of the wallet.' }),
      nonce: z.string(),
      issuedAt: z.string().openapi({ description: 'When the message was asked for.' }),
      expiresAt: z.string().nullable().openapi({ description: 'The invoice due date.' }),
    })
    .openapi('PayerProofMessage');
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _checkPayerProofMessage: z.ZodType<PayerProofMessage> = PayerProofMessageSchema;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _wholePayerProofMessage: LeftOut<PayerProofMessage, typeof PayerProofMessageSchema> = NOTHING;
  const PayerProofSchema = z
    .object({
      object: z.literal('payer_proof'),
      payer: z.string(),
      proven: z.literal(true),
      kind: PayerProofKind,
      chainId: z.string().openapi({ description: 'CAIP-2 network it confirmed on.' }),
      confirmedAt: z.string(),
    })
    .openapi('PayerProof');
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _checkPayerProof: z.ZodType<PayerProofConfirmation> = PayerProofSchema;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _wholePayerProof: LeftOut<PayerProofConfirmation, typeof PayerProofSchema> = NOTHING;
  const payerProofErrors = {
    400: invalid(
      '`payer_chain_mismatch` (not an account on an EVM network the invoice is offered on), `origin_required` (no `Origin` and no dashboard URL to name the site)',
    ),
    409: refused(
      "`invoice_not_payable` (not `open`, `underpaid` or `processing`), `invoice_expired`, `payer_is_recipient` (every method of the wallet's network is paid to it).",
    ),
    ...checkoutErrors,
    403: refused(
      `\`payer_not_expected\` (the merchant expects another wallet), \`origin_not_allowed\`, \`payments_disabled\`; ${SELLER_CLOSED}.`,
    ),
  };
  checkout(
    'post',
    '/payer-proof/message',
    'Get the payer proof message',
    "The exact EIP-4361 (Sign-In with Ethereum) message an EVM wallet signs, for free and without moving funds, to confirm that it pays this invoice: the site of the request `Origin` (else the dashboard URL), the checksummed address, the statement `Pay invoice <number> of <seller> (<total> <currency>) from this wallet. Quasar credits this invoice with transfers from this wallet once it has signed this message. Signing moves no funds.`, the wallet's chain ID, a nonce derived from the invoice and the wallet, `Issued At` the moment of the request, `Expiration Time` the invoice's due date and the resource `urn:quasar:invoice:<id>`. Nothing is stored. Have the wallet sign it at once: some wallets show no request for one written minutes ago. Quasar credits a transfer only to an invoice it is tied to by proof: the quote's Solana Pay reference, the gasless relay's authorization or an automatic charge, or a sender whose wallet confirmed the invoice this way. Used by `confirmPayer` of `createCheckoutStore`.",
    {
      request: { body: json(z.object({ payer: z.string().openapi({ description: 'CAIP-10 EVM account.' }) })) },
      responses: {
        200: { description: 'The message.', ...json(PayerProofMessageSchema) },
        ...payerProofErrors,
        503: refused(checkoutPaused),
      },
    },
  );
  checkout(
    'post',
    '/payer-proof',
    'Confirm the paying wallet',
    "Checks the signed message byte for byte against the one `payer-proof/message` gives for the moment the message names, however long ago, and the signature (an ordinary wallet's by EIP-191 recovery, for every EVM network; a smart wallet's through its contract on its network, ERC-1271 or ERC-6492, over the app's RPC) and records the confirmation in the invoice's ledger (`payer.confirmed`), once per wallet: asked again, it answers the recorded one without a new check. From then on a transfer from the wallet is credited to this invoice, and the wallet may get a quote of any method. Counts as a quote of the wallet against the limits. Used by `confirmPayer` of `createCheckoutStore`.",
    {
      request: {
        body: json(
          z.object({
            payer: z.string().openapi({ description: 'CAIP-10 EVM account.' }),
            message: z.string().openapi({ description: 'The message as `payer-proof/message` gave it (up to 2,000).' }),
            signature: z.string().openapi({
              description:
                "The signature of the message, in hex: 65 bytes from a wallet's own key, longer from a smart wallet (ERC-1271, or ERC-6492 for one not deployed yet), at most 32,768 bytes.",
            }),
          }),
        ),
      },
      responses: {
        200: { description: 'The confirmation.', ...json(PayerProofSchema) },
        ...payerProofErrors,
        400: invalid(
          '`payer_proof_invalid` with `error.reason` `message_mismatch` (ask for the message again) or `signature_invalid`, `payer_chain_mismatch`, `origin_required`',
        ),
        429: refused(
          "`rate_limited` (5 checks of a smart wallet's signature a minute per invoice and IP address, 300 a minute per app; 10 quotes and confirmations a minute per invoice), `too_many_payers` (more than 5 wallets on this payment link, or, with `error.reason` `confirmations`, more than 10 wallet confirmations on it).",
        ),
        503: refused(
          `\`payer_proof_unavailable\` with \`error.reason\` \`rpc_failed\`: the network of a smart wallet cannot be asked now. ${checkoutPaused}`,
        ),
      },
    },
  );
  checkout(
    'post',
    '/buyer',
    'Send the buyer details',
    "Takes them and queues the invoice document that waited for them, which follows within a second or two (`invoice.document_issued` in the ledger); `company: true` asks for an invoice for a company, which needs a name, an address line and a country, and outside the United States and its territories a tax ID. Takes from the page only what the merchant's buyer lacks: the merchant's fields stay. Counts as a quote against the limits (10 a minute per invoice). Refuses only what the invoice cannot be issued without (`buyer_incomplete`, and `buyer_tax_id_required` of a reverse charge), never a rule of the merchant's settings.",
    {
      request: {
        body: json(
          z.object({
            buyer: Buyer.omit({ externalId: true }).openapi({
              description: "The buyer as the page collects it; `externalId` is the merchant's and is refused here.",
            }),
            company: z.boolean().optional(),
          }),
        ),
      },
      responses: {
        200: { description: 'The checkout.', ...json(CheckoutView) },
        400: invalid(
          '`buyer_incomplete`, `buyer_tax_id_required`; with `company: true`, when the app issues e-invoices, also `einvoice_fields_missing` (`error.missing` names the fields) and `einvoice_invalid` (the message names them)',
        ),
        409: refused(
          '`buyer_not_requested`, `invoice_not_payable`, `document_issued` (the document of the invoice is already queued or issued).',
        ),
        503: refused(
          `\`documents_busy\`: another document of the series is being numbered; try again. ${checkoutPaused}`,
        ),
        ...checkoutErrors,
        403: refused(`\`origin_not_allowed\`, \`payments_disabled\`; ${SELLER_CLOSED}.`),
        429: refused('`rate_limited`: 10 quotes and buyer details a minute per invoice, 120 calls a minute per token.'),
      },
    },
  );
  checkout(
    'post',
    '/submit',
    'Submit the payment transaction',
    "Quasar tracks it; the invoice is settled when it is final. For an EIP-5792 batch, send the hash of its transaction. An invoice in any state takes it, since the money reaches the merchant whatever the invoice says: an `expired` or `cancelled` invoice records the payment for the merchant to review as late (`review.reason` `late`), who accepts or returns it; an invoice `paid`, `needs_review` or `refunded` already records it with its amount as a payment that pays nothing (`rejectedPayments`, `invoice_not_payable` or `payer_mismatch`, `movedMoney`). One handed over before `dueAt` keeps the invoice payable for up to 30 minutes past it while it confirms; one handed over after `dueAt` needs review as late, even while another payment keeps the invoice payable. The same `txKey` is taken once, and a `txKey` Quasar tracks for this invoice already is answered as taken before anything else is checked: a page that got no answer (network, 5xx) hands it over again, also after a reload (`@tuwaio/quasar-sdk` keeps the hand-over in the tab until it is taken), since the wallet has sent it already. A `txKey` Quasar tracks for another invoice of the app is `409 tx_already_used`, never taken: EVM invoices share the merchant's address and carry no reference, so whoever saw the hash may have handed it over for their own invoice first. For a payment, with a locked quote, Quasar records this invoice's claim on it (once; at most 3 undecided claims) and credits the transaction to the invoice of the organization it is tied to by proof (its mark: a Solana Pay reference, a relay or an automatic charge; or a sender whose wallet confirmed that invoice with `payer-proof`), exact amount first, then the later quote: when that is this invoice it moves here; otherwise this invoice lists it in `rejectedPayments` with `tx_already_used`. A transfer tied to no invoice that reached the merchant is an unmatched transfer, refunded only (`/unmatched-transfers`). A transaction is found by its `txKey` and by its executed hash. Until then the claim counts in `pendingPayments` and `unresolvedPayments` (and in `onTimeTxKeys` when made before `dueAt`): the page tells the buyer that the transaction was handed over for another invoice and offers no second payment. A payment the app's own sync recorded with no invoice is taken only from the quote's payer, on its network, recorded since the quote (else `409 tx_already_used`); a refund recorded with no invoice is always refused so. A link the merchant cut off (`POST /invoices/{id}/checkout`) while its quote had a payer and may still be paid takes this call, and nothing else, until 15 minutes after the quote expires: one transaction, taken as sent from that quote's payer whatever `from` says, never tying a payment the app's sync recorded with no invoice nor claiming one tracked for another invoice (both `409 tx_already_used`).",
    {
      request: {
        body: json(
          z.object({
            txKey: z.string().openapi({ description: 'Transaction hash or Solana signature.' }),
            from: z.string().optional().openapi({ description: 'The sender, for a Solana Pay quote without a payer.' }),
            connectorType: z.string().optional(),
            methodId: z.string().optional().openapi({
              description: 'The method the transaction was sent with: a wallet prompt can outlive its quote.',
            }),
            replaces: z.string().optional().openapi({
              description:
                'The earlier transaction on this invoice that the wallet replaced (sped up or cancelled): Quasar records the link only when that transaction is already on this invoice and verifies on-chain.',
            }),
          }),
        ),
      },
      responses: {
        202: {
          description:
            'Taken, also when Quasar tracks the `txKey` (or a transaction with that hash) for this invoice already. `status` is the state of the invoice.',
          ...json(z.object({ txKey: z.string(), status: z.string() })),
        },
        400: invalid('`invalid_transaction`, `sender_required`'),
        409: refused(
          "`quote_required`; `too_many_pending`: the invoice already has 3 unconfirmed transactions, wait until one is confirmed or fails; `tx_already_used`: Quasar tracks the transaction for another invoice of the app (this invoice's claim is recorded, see above): not a refusal of the payment, so never offer a second one for it; `too_many_payments`: the invoice was handed 50 transactions already: Quasar keeps the hash in the ledger for the merchant (`payment.handover_refused`) and follows it no more, so never offer a second payment; the buyer contacts the seller; `not_a_payment`: the transaction is the seller's own collection or refund from an invoice address.",
        ),
        503: refused(
          '`tracking_unavailable`: the payment is on record and waits to be followed. Hand the same transaction over again shortly; never offer a second payment.',
        ),
        ...checkoutErrors,
      },
    },
  );
  checkout(
    'post',
    '/relay/authorize',
    'Authorize a gasless payment sent by the page',
    "The signature of `quote.gasless.relay.typedData`, checked against the quote, and nothing is sent: the answer is the one call the page may make, `transferWithAuthorization` of the token with this signature, on the quote's chain. The page sends it from a one-time account (a key it makes for the payment, delegated with EIP-7702 to `Simple7702Account` 0xe6Cae83BdE06E4c305530e199D7217f42808555B of EntryPoint 0.8) through the `paymaster` route, where the merchant's paymaster sponsors exactly that call and the merchant's bundler takes it; Quasar signs nothing and follows the user operation. Asked again before the operation was sent (the page was closed, or its send failed), it answers the same call; once sent, `409 already_relayed`. The signed authorization confirms the wallet for the invoice (`payerProofs`, kind `authorization`, or `authorization_eip1271` for a deployed smart wallet). A deployed smart wallet's signature (ERC-1271) is checked on the quote's chain first: its contract must confirm it, and the token must take it whole in the overload of `transferWithAuthorization` that takes the signature as `bytes`, which FiatToken v2.2 has (USDC and EURC where their contract runs that version). The answered call is then that overload. A wallet not deployed yet (ERC-6492) cannot pay this way.",
    {
      request: {
        body: json(
          z.object({
            signature: z.string().openapi({
              description:
                "The EIP-712 signature: 65 bytes from a wallet's own key, longer from a deployed smart wallet (ERC-1271), at most 8,192 bytes.",
            }),
          }),
        ),
      },
      responses: {
        200: {
          description: 'The call to send, and the chain (CAIP-2) to send it on.',
          ...json(
            z.object({
              status: z.literal('authorized'),
              chainId: z.string(),
              call: z.object({ to: z.string(), data: z.string() }),
            }),
          ),
        },
        400: invalid(
          "`invalid_signature` (neither the payer's own key nor its contract signed it; `error.reason` `token_refused` when the token does not take a smart wallet's signature: a token without the `bytes` overload of FiatToken v2.2, an authorization used already, a balance too short)",
        ),
        409: refused(
          '`gasless_unavailable` (`error.reason` `erc6492_signature` for a wallet not deployed yet, `chain_unavailable` when the network could not be read: try again), `already_relayed`, `quote_required`.',
        ),
        ...checkoutErrors,
        403: refused(`\`origin_not_allowed\`, \`payments_disabled\`; ${SELLER_CLOSED}.`),
        503: refused(checkoutPaused),
        429: refused(
          "`sponsorship_limit` (the gas the merchant sponsors per invoice or day is used up: pay with a normal transfer), `rate_limited` (also past 5 checks of a smart wallet's signature a minute per invoice and IP address, or 300 a minute per app, counted together with `payer-proof`: wait a minute, then try again), `too_many_payers` (`error.reason` `confirmations`: more than 10 wallet confirmations on this payment link).",
        ),
      },
    },
  );
  checkout(
    'post',
    '/paymaster',
    'ERC-7677 paymaster',
    "JSON-RPC `pm_getPaymasterStubData` and `pm_getPaymasterData` for the buyer's smart wallet, sponsored when the user operation is exactly the quoted transfer from the quoted wallet, which confirmed the invoice (`payer-proof`; otherwise a JSON-RPC error `-32000` with `data.reason` `payer_proof_required`). For the page's one-time account of a gasless payment (`relay/authorize`) it is also the merchant's bundler: `pm_getPaymasterStubData`, `pm_getPaymasterData`, `eth_estimateUserOperationGas` and `eth_sendUserOperation` (`[userOperation, entryPoint]`) for an operation of an account delegated to `Simple7702Account` whose one call is the authorized one (otherwise `data.reason` `unknown_account` or the refusal of the call; `chain_unavailable` when the network could not be read to check a smart wallet's signature again: try again; `rate_limited` past the limit of those checks, as for `relay/authorize`: wait a minute), and `pimlico_getUserOperationGasPrice`; the paymaster requests go without the caller's context. Any origin may call it (the wallet calls from its own site).",
    {
      request: {
        body: json(
          z.object({ jsonrpc: z.literal('2.0'), id: z.unknown(), method: z.string(), params: z.array(z.unknown()) }),
        ),
      },
      responses: {
        200: { description: 'The JSON-RPC answer.', ...json(z.record(z.string(), z.unknown())) },
        400: invalid(),
        ...checkoutErrors,
        403: refused(`\`payments_disabled\`; ${SELLER_CLOSED}.`),
      },
    },
  );
  // Relays read-only JSON-RPC calls for the checkout page through the app's configured RPC endpoints.
  const CheckoutRpcRequestSchema = z.object({
    jsonrpc: z.literal('2.0'),
    id: z.union([z.string(), z.number(), z.null()]).optional(),
    method: z.string().openapi({ description: 'Allowed read-only EVM or Solana JSON-RPC method.' }),
    params: z.array(z.unknown()).optional().openapi({ description: 'Positional JSON-RPC parameters.' }),
  });
  const CheckoutRpcResponseSchema = z.record(z.string(), z.unknown()).openapi('CheckoutRpcResponse', {
    description:
      'JSON-RPC 2.0 response (`{ jsonrpc, id, result }` or `{ jsonrpc, id, error }`). Solana integers above `2^53` are serialized as exact JSON numbers.',
  });
  checkout(
    'post',
    '/rpc/{chain}',
    'Relay a read-only JSON-RPC call',
    "Forwards a single read-only JSON-RPC 2.0 request for a network enabled on the invoice through the app's configured RPC providers so the buyer's browser makes no direct third-party RPC calls and no provider keys reach the page. Batch arrays, write/sign/subscribe methods, contracts or wallets outside the invoice scope, state/block overrides, `eth_getLogs` ranges over 2,000 blocks, and `getMultipleAccounts` calls over 10 accounts are refused.",
    {
      request: {
        params: tokenParam.extend({
          chain: z.string().openapi({
            description:
              'CAIP-2 chain ID of a network enabled for this invoice (for example `eip155:8453` or `solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp`).',
          }),
        }),
        body: json(CheckoutRpcRequestSchema),
      },
      responses: {
        200: {
          description: 'JSON-RPC 2.0 result or upstream node JSON-RPC error.',
          ...json(CheckoutRpcResponseSchema),
        },
        400: {
          description:
            'JSON-RPC 2.0 error (`-32600` or `-32602`): batch request, invalid JSON-RPC payload, non-array `params`, out-of-bounds `eth_getLogs` filter, or more than 10 accounts in `getMultipleAccounts`.',
          ...json(CheckoutRpcResponseSchema),
        },
        403: {
          description:
            'JSON-RPC 2.0 error (`-32600`, `-32601`, or `-32602`) for a disallowed method, network, contract, or override; or `PaymentsError` (`origin_not_allowed`, `payments_disabled`).',
          content: { 'application/json': { schema: z.union([CheckoutRpcResponseSchema, PaymentsError]) } },
        },
        404: refused('`checkout_not_found`: a wrong or replaced token.'),
        409: {
          description: 'JSON-RPC 2.0 error (`-32603`): the app has no RPC endpoint configured for this network.',
          ...json(CheckoutRpcResponseSchema),
        },
        413: {
          description: 'JSON-RPC 2.0 error (`-32600`): the request exceeds the checkout RPC size limit.',
          ...json(CheckoutRpcResponseSchema),
        },
        429: refused(
          '`rate_limited`: by default 300 reads a minute per payment link, 3,000 per client address over the payment pages of all apps, or 5,000 per app.',
        ),
        502: {
          description:
            'JSON-RPC 2.0 error (`-32603`): no upstream RPC provider answered, or the response exceeded 1 MiB.',
          ...json(CheckoutRpcResponseSchema),
        },
      },
    },
  );
  checkout('get', '/receipt', 'Download the receipt', 'The receipt PDF of a paid invoice.', {
    responses: {
      200: file('The PDF.'),
      ...checkoutErrors,
      404: refused('`receipt_not_issued`, `checkout_not_found`.'),
      503: refused('`receipt_pending`: the receipt is still being issued (waited for up to 5 seconds); ask again.'),
    },
  });
  checkout(
    'get',
    '/logo',
    "Get the merchant's logo",
    "The app's PNG or JPEG logo from its Business & documents settings, else the WebP logo of its organization; any site may show it.",
    {
      responses: {
        200: {
          description: 'The image, cacheable for five minutes.',
          content: {
            'image/png': { schema: z.string().openapi({ format: 'binary' }) },
            'image/jpeg': { schema: z.string().openapi({ format: 'binary' }) },
            'image/webp': { schema: z.string().openapi({ format: 'binary' }) },
          },
        },
        ...checkoutErrors,
        404: refused('`logo_not_set`, `checkout_not_found`.'),
      },
    },
  );
  const StatusEvent = z
    .object({
      status: InvoiceStatus,
      ledgerSeq: z.number(),
      txHash: z.string().nullable(),
      amountPaid: z.string().nullable(),
      quoteExpiresAt: z.string().nullable(),
      pendingPayments: z.number().optional().openapi({ description: 'Payments handed over and still on their way.' }),
      rejectedTxKeys: z
        .array(z.string())
        .optional()
        .openapi({ description: 'Every key of the payments that failed, latest first.' }),
      rejectedPayments: z
        .array(RejectedPayment)
        .optional()
        .openapi({ description: 'The payments that failed and why, latest first (at most 10).' }),
      paymentCountsUntil: z
        .string()
        .nullable()
        .optional()
        .openapi({ description: 'Until when a payment sent before `dueAt` counts; `null` without one on its way.' }),
      unresolvedPayments: z
        .number()
        .optional()
        .openapi({ description: 'Payments that may still arrive, with no time limit (see `CheckoutInvoice`).' }),
      unverifiedArrivals: UnverifiedArrivals,
      onTimeTxKeys: z
        .array(z.string())
        .optional()
        .openapi({ description: 'The keys of the payments that count as sent in time (see `CheckoutInvoice`).' }),
    })
    .openapi('CheckoutStatusEvent');
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _checkStatusEvent: z.ZodType<CheckoutStatusEvent> = StatusEvent;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _wholeStatusEvent: LeftOut<CheckoutStatusEvent, typeof StatusEvent> = NOTHING;
  checkout(
    'get',
    '/events',
    'Follow the invoice',
    'Server-sent events: one `status` event at once and on every change (data: `CheckoutStatusEvent`), a `ping` every 15 seconds; the stream ends on a final state, once no payment of the invoice is on its way (a payment sent before the expiry or the cancellation, or a second payment of a paid invoice, is followed to its record), or after 10 minutes.',
    {
      responses: {
        200: { description: 'The event stream.', content: { 'text/event-stream': { schema: StatusEvent } } },
        ...checkoutErrors,
        429: refused(
          '`too_many_streams`: an invoice has 5 streams open already, or the visitor, the app or the node has as many as it may; read the checkout instead (`GET /checkout/{token}`). `rate_limited`: 120 calls a minute per token.',
        ),
      },
    },
  );
  checkout(
    'post',
    '/locale',
    'Change the language',
    "Of the page and the documents still to be issued. A payment link changes the language at most 10 times; past them the answer is still `200` with the language asked for, but the invoice keeps the last language written, for its documents and the buyer's emails. Asking for the language the invoice has already changes nothing and does not count. A new payment link (`POST invoices/:id/checkout`) counts anew.",
    {
      request: { body: json(z.object({ locale: Locale })) },
      responses: {
        200: { description: 'The language.', ...json(z.object({ locale: Locale })) },
        400: invalid(),
        ...checkoutErrors,
      },
    },
  );

  // -------------------------------------------------------------------------
  // Webhook
  // -------------------------------------------------------------------------
  const PaymentWebhookExcludedArrivalSchema = z
    .object({
      id: z.string().openapi({ description: 'Ledger event ID of the arrival.' }),
      chainId: z.string().openapi({ description: 'CAIP-2 chain of the coin.' }),
      address: z.string().openapi({ description: 'The address it reached.' }),
      amount: z
        .string()
        .nullable()
        .openapi({ description: 'What reached it, in base units of the coin; `null` when Quasar could not read it.' }),
      blockNumber: z.string().openapi({ description: 'The block it arrived in.' }),
      txHash: z.string().nullable().openapi({ description: 'Its transaction, when one names the address.' }),
      notCredited: z
        .literal(true)
        .openapi({ description: 'Always `true`: marks that this coin was not credited to the invoice.' }),
    })
    .openapi('PaymentWebhookExcludedArrival', {
      description:
        'A coin on review whose transaction showed an address on a sanctions list and that was left out when the merchant accepted the rest. Never credited to the invoice, never counted in `payments` or `invoice.settlement.amountPaid`, and not sent back through Quasar.',
    });
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _checkExcludedArrival: z.ZodType<PaymentWebhookExcludedArrival> = PaymentWebhookExcludedArrivalSchema;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _wholeExcludedArrival: LeftOut<PaymentWebhookExcludedArrival, typeof PaymentWebhookExcludedArrivalSchema> =
    NOTHING;

  const PaymentWebhookEvent = z
    .object({
      id: z.string().openapi({ description: 'The ledger event: the same for every delivery; deduplicate by it.' }),
      object: z.literal('event'),
      apiVersion: z.literal('payments.v1'),
      type: z.enum([
        'invoice.issued',
        'invoice.processing',
        'invoice.paid',
        'invoice.underpaid',
        'invoice.needs_review',
        'invoice.transfer_unmatched',
        'invoice.transfer_unmatched_voided',
        'invoice.payment_accepted',
        'invoice.expired',
        'invoice.cancelled',
        'invoice.refunded',
        'invoice.partially_refunded',
        'invoice.replaced',
        'refund.confirmed',
        'refund.failed',
        'refund.reverted',
        'payment.reverted',
        'payment.unverified',
      ]),
      createdAt: z.string(),
      seq: z.number().int().optional().openapi({
        description:
          'Its number in the ledger of its invoice. Deliveries keep no order of their own: order the events of an invoice by it. Left out by Quasar versions before November 2026.',
      }),
      sentAt: z.string().openapi({ description: 'When this delivery was sent; signed with the body.' }),
      environment: Environment,
      data: z.object({
        invoice: Invoice.optional(),
        settlement: Invoice.shape.settlement.unwrap().optional(),
        payments: z.array(InvoicePayment).optional().openapi({
          description:
            'Every transfer credited to the invoice so far, on `invoice.paid`, `invoice.underpaid`, `invoice.needs_review` and `invoice.payment_accepted`. On `invoice.payment_accepted` and `invoice.paid`, only accepted coins appear here (left-out coins appear only in `excludedArrivals`).',
        }),
        excludedArrivals: z.array(PaymentWebhookExcludedArrivalSchema).optional().openapi({
          description:
            'On `invoice.payment_accepted` when one or more coins on review with a standing sanctions finding were left out on acceptance (`excludeArrivals`): each left-out coin, marked `notCredited: true`. Never counted in `payments` or `invoice.settlement.amountPaid`.',
        }),
        refund: Refund.optional(),
        transaction: z.object({ txHash: z.string().nullable(), chainId: z.string().nullable() }).optional().openapi({
          description:
            "The transaction to check: `payment.reverted` (a payment Quasar credited is gone from the chain, the invoice waits for you with `reviewReason` `payment_reverted`), `refund.reverted` (a confirmed refund the network dropped after its confirmations: the refund stays and Quasar takes no second refund for it, send the money again outside it; a refund of the invoice's payment keeps its credit note, if it has one, and the invoice waits for you with `reviewReason` `refund_reverted`, a refund of an unmatched transfer, named in `refund.unmatchedTransfer`, has no credit note and marks no invoice) and `payment.unverified` (a native coin sent through a contract no receipt shows: check it and record it by hand; or a payment the network confirmed that Quasar could not check for a day, whose step in the invoice's ledger has `reason` `settlement_failed` in its `data`: do not record it by hand yet and do not ask the buyer to pay again, as Quasar tries again once a day until 30 days after it first saw the transaction, and sends the events of the payment once it can). A `payment.unverified` that names the coin carries it in `arrival`, as the invoice lists it among its `unverifiedArrivals`: the address it reached, the amount, the block, `dust` on coin under 1% of what the quote asked for, which does not change the invoice, and the addresses of its transaction with what their screening found (`transactionAddresses`).",
        }),
        arrival: InvoiceUnverifiedArrival.optional(),
        mightHaveLanded: z.literal(true).optional().openapi({
          description:
            'Nothing proves that the money stayed: `invoice.expired` of an invoice whose payment was still on its way or lost sight of, or whose network could not be read; `refund.failed` of a refund whose transaction may still land. A system that sells the goods on or pays again on this event should check first.',
        }),
        checkoutPaused: z.literal(true).optional().openapi({
          description:
            'On `invoice.expired` of an invoice that expired while its payment page could not start new payments (the node had paused them): the buyer may have been unable to pay. Issue a new invoice if they still want to.',
        }),
        byHand: z.literal(true).optional().openapi({
          description:
            'On `refund.confirmed` when the merchant confirmed the refund manually without on-chain verification by Quasar. Omitted when Quasar verified the transaction on-chain.',
        }),
        notAPayment: z.literal(true).optional().openapi({
          description:
            'On `invoice.expired` and `invoice.cancelled` once you marked the coin the invoice waited for you on as not a payment of it, which sends no webhook of its own: the invoice expired as its due date had passed, or is cancelled again as it was before the coin came (a second `invoice.cancelled`, told from the first by this mark). An invoice that is open again is told by no webhook.',
        }),
        aml: z
          .object({ decision: z.literal('block'), reasons: z.array(z.unknown()) })
          .optional()
          .openapi({
            description:
              '`invoice.needs_review` of a payment AML holds (`review.reason` `aml`): the reasons of the most serious of the screenings of the wallets its transfer came from, then each sanction of another of those wallets.',
          }),
        review: z
          .object({
            reason: z.enum(['late', 'aml', 'quote_expired', 'unverified_arrival']).nullable(),
            txHash: z.string().nullable(),
            chainId: z.string().nullable().openapi({ description: 'CAIP-2 chain of the transaction.' }),
            late: z.literal(true).optional(),
            transactionAddresses: z.array(InvoiceArrivalAddress).optional().openapi({
              description:
                '`unverified_arrival`: the addresses its transaction shows, each with its roles and what its screening found when the coin was held; absent when Quasar found no transaction of the coin.',
            }),
            screeningIncomplete: z
              .object({
                accounts: z.number().int().openapi({ description: 'How many wallets or smart accounts there were.' }),
                limit: z.number().int().openapi({ description: 'How many of them Quasar screens.' }),
              })
              .optional()
              .openapi({
                description:
                  '`aml`: set when the payment came from more wallets than Quasar screens: the others were not screened, so check them yourself (`senders` of `payments`) before you accept the payment. `unverified_arrival`: set when the transaction holds user operations of more smart accounts than Quasar screens, so the coin is not accepted in an AML mode that screens (`arrival_screening_incomplete`).',
              }),
          })
          .optional()
          .openapi({
            description:
              '`invoice.needs_review`: why (`reason`), its transaction and network, `late`, and for `unverified_arrival` the addresses its transaction shows. The wallets that sent the money are in `payments`, with every transfer credited so far. The money is already in your wallet: the status does not mean that TUWA has it.',
          }),
        unmatchedTransfer: z
          .union([
            z.object({
              id: z.string().nullable(),
              txHash: z.string().nullable(),
              chainId: z.string().nullable().openapi({ description: 'CAIP-2 chain of the transaction.' }),
              amount: z.string().nullable(),
              senders: z.array(z.string()),
              reason: z
                .enum([
                  'payer_mismatch',
                  'payer_unconfirmed',
                  'reference_missing',
                  'already_paid',
                  'quote_changed',
                  'too_many_parts',
                ])
                .nullable(),
              late: z.literal(true).optional(),
              screening: z
                .object({ status: z.literal('blocked'), reasons: z.array(z.unknown()) })
                .optional()
                .openapi({
                  description:
                    'Set when AML blocked a wallet that sent the transfer: the reasons of the most serious of the screenings of the wallets that sent it, then each sanction of another of those wallets.',
                }),
            }),
            z.object({
              id: z.string().nullable(),
              voided: z.literal(true),
              txHash: z.string().nullable(),
              chainId: z.string().nullable().openapi({ description: 'CAIP-2 chain of the transaction.' }),
              paidInvoice: z.string().nullable(),
            }),
          ])
          .optional()
          .openapi({
            description:
              '`invoice.transfer_unmatched`: a transfer that reached the invoice without being tied to it by proof, recorded as an unmatched transfer (`id`) to refund to its sender; the invoice stays as it was. `invoice.transfer_unmatched_voided`: the same transaction was proven to pay another invoice of yours (`paidInvoice`), nothing to refund.',
          }),
      }),
    })
    .openapi('PaymentWebhookEvent');
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _checkWebhook: z.ZodType<PaymentWebhookEvent> = PaymentWebhookEvent;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _wholeWebhook: LeftOut<PaymentWebhookEvent, typeof PaymentWebhookEvent> = NOTHING;
  registry.registerWebhook({
    method: 'post',
    path: 'payment-event',
    summary: 'Payment event (payments.v1)',
    description:
      "Sent to the webhook endpoints subscribed to `invoice:*`, `refund:*` or the event itself (`invoice:paid`, `refund:reverted`…; `invoice.transfer_unmatched` and `invoice.transfer_unmatched_voided`, notices, are in the default subscriptions of a shop endpoint). Payment events are delivered at least once and in no order of their own: deduplicate by `id`, order the events of an invoice by `seq`. `x-quasar-signature` is the hex HMAC-SHA256 of the raw body keyed with the endpoint's signing secret; check it, and `sentAt`, with `verifyWebhook` of `@tuwaio/quasar-sdk`. `data.invoice` is the invoice when the delivery was sent. `data.refund` is the refund of a refund event; one of mode `excess` sends back the overpaid excess alone, and no `invoice.refunded`, `invoice.partially_refunded` or credit note follows it. Closing a short refund without sending the rest (`POST /refunds/{id}/close-short`) never emits `refund.confirmed`; when a credit note is issued and the invoice status changes, `invoice.partially_refunded` or `invoice.refunded` carries `data.refund` with `status` `failed`, `failureReason` `amount_short_closed`, `creditNoteNumber`, `deliveredCryptoAmount` and `deliveredAmount`.",
    tags: ['Webhooks'],
    request: {
      headers: z.object({
        'x-quasar-signature': z.string(),
        'x-quasar-event': z.string().openapi({ description: 'The event type.' }),
      }),
      body: json(PaymentWebhookEvent),
    },
    responses: { 200: { description: 'Answer with a `2xx` within 10 seconds; do slow work afterwards.' } },
  });
}
