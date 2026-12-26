/**
 * @file Request and response types of the Payments API (`/v1/payments`): invoices, refunds, documents, quotes and
 * payment methods, as the Quasar engine takes and returns them.
 */

/** Fiat currency of an invoice. */
export type PaymentsCurrency = 'USD' | 'EUR';

/** Language of an invoice, its documents and its emails. */
export type InvoiceLocale = 'en' | 'uk' | 'zh-CN' | 'es' | 'it' | 'de';

/**
 * VAT category of a line (EN 16931 UNCL5305): `S` standard rate, `Z` zero rated, `E` exempt (needs a reason:
 * `taxExemptionReason`, or the one in the settings of the app), `AE` reverse charge, `K` intra-community supply, `G`
 * export outside the EU, `O` outside the scope of VAT.
 */
export type TaxCategory = 'S' | 'Z' | 'E' | 'AE' | 'K' | 'G' | 'O';

/**
 * State of an invoice: `open` until paid, `processing` while a payment is being confirmed, then `paid`, `underpaid`
 * (the buyer may top it up), `needs_review` (the merchant accepts the payment or refunds it; the money is already in
 * the merchant's wallet, the status does not mean that TUWA has it), `partially_refunded`, `refunded`, or
 * `expired`/`cancelled` without a payment.
 */
export type InvoiceStatus =
  | 'open'
  | 'processing'
  | 'paid'
  | 'underpaid'
  | 'needs_review'
  | 'partially_refunded'
  | 'refunded'
  | 'expired'
  | 'cancelled';

/** Whether an invoice belongs to the live or the test app: the key that issued it decides. */
export type PaymentsEnvironment = 'live' | 'test';

/**
 * The buyer of an invoice (EN 16931 BT-44 to BT-55). Every field is optional; an e-invoice is issued only when the
 * fields it needs are there (otherwise the invoice says what was missing in `eInvoiceSkipped`).
 */
export interface Buyer {
  /** Name of the person or the company. */
  name?: string;
  /**
   * Email address; Quasar Cloud sends the invoice, receipt and credit notes to it while the organization has quota and
   * stays within its daily buyer-email allowance (1,000 per 24 hours). Emails skipped for either reason are recorded as
   * `email.skipped` in the invoice ledger and are not sent later.
   */
  email?: string;
  /** First address line. */
  addressLine1?: string;
  /** Second address line. */
  addressLine2?: string;
  /** Postal code. */
  postalCode?: string;
  /** City. */
  city?: string;
  /** Region or state. */
  region?: string;
  /** ISO 3166-1 alpha-2 country code, for example `DE`. */
  country?: string;
  /** Company registration number. */
  registrationNumber?: string;
  /** VAT or other tax ID; required for a reverse-charge invoice. */
  taxId?: string;
  /** Your ID of the buyer; filter invoices by it with `externalId`. */
  externalId?: string;
}

/** One line of an invoice, as you send it. */
export interface InvoiceLineInput {
  /** What is sold, at most 200 characters. */
  name: string;
  /** Optional details under the name, at most 1,000 characters. */
  description?: string;
  /** Quantity as a decimal string. Defaults to `'1'`. */
  quantity?: string;
  /** Price of one unit in the invoice currency, as a decimal string (`'49.00'`). */
  unitPrice: string;
  /** VAT category; defaults to the one in the app's document settings. */
  taxCategory?: TaxCategory;
  /** VAT rate in percent (`'21'`); defaults to the one in the app's document settings. */
  taxRate?: string;
  /** UN/ECE Recommendation 20 unit code for e-invoices (`C62` one, `HUR` hour, `MON` month). */
  unitCode?: string;
}

/** The lines of an invoice: give either `lineItems` or a bare `amount`. */
export type InvoiceLinesInput =
  | {
      /**
       * The lines, 1 to 100. All the text the invoice prints is at most 20,000 characters in total: the names and
       * descriptions, `notes`, `buyerReference`, `orderReference`, `taxExemptionReason` and the buyer. More is refused
       * with `invalid_request`, whose issue names `lineItems`.
       */
      lineItems: InvoiceLineInput[];
      amount?: never;
      description?: never;
    }
  | {
      lineItems?: never;
      /** A total as one line, as a decimal string (`'49.00'`). */
      amount: string;
      /** Name of that one line. Defaults to `Payment`. */
      description?: string;
    };

/** The terms of an invoice. */
export interface InvoiceTermsInput {
  /** Currency. Defaults to `USD`. */
  currency?: PaymentsCurrency;
  /** Language of the documents and emails. Defaults to `en`. */
  locale?: InvoiceLocale;
  /** The buyer. */
  buyer?: Buyer;
  /** The CAIP-10 account you expect to pay (`eip155:8453:0x…`, `solana:<genesis hash>:<address>`). */
  expectedPayer?: string;
  /** BT-10, the reference the buyer asked for. */
  buyerReference?: string;
  /** BT-13, the buyer's purchase order. */
  orderReference?: string;
  /** Your data, returned with the invoice and its webhooks; at most 8 KiB as JSON. */
  metadata?: Record<string, unknown>;
  /** Where the checkout sends the buyer after paying. */
  successUrl?: string;
  /** Where the checkout sends a buyer who gives up. */
  cancelUrl?: string;
  /** A note printed on the invoice, at most 2,000 characters. */
  notes?: string;
  /** Whether unit prices include VAT; defaults to the app's document settings. */
  pricesIncludeTax?: boolean;
  /** A reverse-charge invoice (needs `buyer.taxId`). */
  reverseCharge?: boolean;
  /**
   * Why the lines of category `E` are exempt from tax, printed on the invoice; at most 500 characters. Without it the
   * invoice takes the reason from the settings of the app (Business & documents), if the default tax category there is
   * `E`; an invoice with such lines and no reason from either is refused with `exemption_reason_required`.
   */
  taxExemptionReason?: string;
}

/** What {@link PaymentsModule.createInvoice} takes. */
export type CreateInvoiceParams = InvoiceLinesInput &
  InvoiceTermsInput & {
    /**
     * When the invoice stops being payable; give it or `expiresInMinutes`. A string is ISO 8601 with a time and a zone
     * (`2026-11-01T00:00:00Z`): a date alone is refused.
     */
    dueAt?: Date | string;
    /** Minutes the invoice stays payable, from 5 to 90 days. */
    expiresInMinutes?: number;
    /** Date of supply (BT-72). Defaults to the issue date. A string has a time and a zone, as that of `dueAt`. */
    supplyDate?: Date | string;
  };

/** Options of a call that creates something. */
export interface CreateOptions {
  /**
   * Sent as the `Idempotency-Key` header (1–255 characters): a retry with the same key returns what the first call
   * created, with the same payment link, instead of creating it twice.
   */
  idempotencyKey?: string;
}

/** A line of an issued invoice, with its net amount. */
export interface InvoiceLine {
  /** What is sold. */
  name: string;
  /** Details under the name. */
  description?: string;
  /** Quantity as a decimal string. */
  quantity: string;
  /** Price of one unit. */
  unitPrice: string;
  /** VAT category. */
  taxCategory: TaxCategory;
  /** VAT rate in percent. */
  taxRate: string;
  /** Net amount of the line. */
  net: string;
  /** Unit code, when given. */
  unitCode?: string;
}

/** The price an invoice was quoted at, once a buyer chose how to pay. */
export interface InvoiceQuote {
  /** The payment method. */
  methodId: string | null;
  /** CAIP-10 account the quote was issued to. */
  payer: string;
  /** Token amount that settles the invoice, in base units. */
  cryptoAmountExpected: string | null;
  /**
   * What must still arrive, in base units, while the invoice takes a payment: the whole amount, or the rest of an
   * `underpaid` invoice. `null` otherwise.
   */
  amountDue: string | null;
  /**
   * What the buyer sends, in base units: what must still arrive (the whole price, or the rest of an `underpaid` invoice)
   * grossed up for a token's transfer fee.
   */
  amountToSend: string | null;
  /** When the quote was locked. */
  lockedAt: string | null;
  /** When the quote expires. */
  expiresAt: string | null;
  /** The price rounds the quote used, as evidence. */
  rate: unknown;
  /** Solana Pay reference key of the quote. */
  reference: string | null;
}

/**
 * The payment that settled an invoice. An invoice paid in parts has several transfers: this names the last one, and
 * {@link InvoiceDetails.payments} names them all.
 */
export interface InvoiceSettlement {
  /** ID of the payment method paid with (see `listMethods`): its token and network read {@link InvoiceSettlement.amountPaid}. */
  methodId: string | null;
  /** CAIP-2 chain ID of the payment. */
  chainId: string | null;
  /**
   * Transaction hash or Solana signature of the last transfer. One transaction may pay several invoices (an exchange's
   * batch withdrawal to several invoice addresses): it is then the `txHash` of each. `null` for coin that no
   * transaction names: the balance of the invoice's own address showed it ({@link InvoiceDetails.unverifiedArrivals}
   * lists it with its block).
   */
  txHash: string | null;
  /** Block (EVM) or slot (Solana) of the last transfer. */
  blockRef: string | null;
  /** Amount received in all, in base units. */
  amountPaid: string | null;
  /** The address that paid. */
  originWallet: string | null;
  /** When it was paid. */
  paidAt: string | null;
  /**
   * Base units received beyond what was due; {@link InvoiceDetails.refundExcess} says what of them a refund can return.
   */
  overpaid: string;
}

/**
 * The seller of an invoice as printed, copied from the app's payment settings when it was issued. Every field may be
 * missing or `null`: invoices issued before the address had its parts carry only `address`.
 */
export interface InvoiceSeller {
  /** Legal name. */
  legalName?: string | null;
  /** The name buyers know. */
  tradingName?: string | null;
  /** The postal address as one text, as the checkout shows it. */
  address?: string | null;
  /** First address line. */
  addressLine1?: string | null;
  /** Second address line. */
  addressLine2?: string | null;
  /** Postal code. */
  postalCode?: string | null;
  /** City. */
  city?: string | null;
  /** ISO 3166-1 alpha-2 country code. */
  country?: string | null;
  /** Company registration number. */
  registrationNumber?: string | null;
  /** VAT or other tax ID. */
  taxId?: string | null;
  /** Support email address. */
  supportEmail?: string | null;
  /** Website. */
  website?: string | null;
}

/** An AML screening as Quasar reports it. */
export interface InvoiceAml {
  /** `passed`, `flagged`, `blocked` or `failed`. */
  status: string;
  /**
   * Why. On {@link Invoice.aml}, the reasons of the screening it shows, then each sanction of another wallet the
   * payments came from or of an earlier part.
   */
  reasons: string[];
  /** What screened the wallet, when known. */
  coverage: string | null;
}

/** A payment came from more wallets than Quasar screens: the others were not screened. */
export interface PaymentScreeningIncomplete {
  /** How many wallets the payment came from. */
  accounts: number;
  /** How many of them Quasar screens. */
  limit: number;
}

/** The AML screening of the wallets the payments of an invoice came from ({@link Invoice.aml}). */
export interface InvoicePaymentsAml extends InvoiceAml {
  /**
   * Set when a payment came from more wallets than Quasar screens, with or without `reasons`: the others were not
   * screened, so the `status` is never `passed`. In the AML mode that blocks, the payment waits for your review: check
   * the wallets yourself (`senders` of {@link InvoiceDetails.payments}). Absent when every wallet was screened, and
   * from an engine that does not send it yet.
   */
  screeningIncomplete?: PaymentScreeningIncomplete;
}

/** An invoice as the Payments API returns it. Amounts are decimal strings in the invoice currency. */
export interface Invoice {
  /** Invoice ID. */
  id: string;
  /** Always `invoice`. */
  object: 'invoice';
  /** Series number, for example `INV-2026-42` (`TEST-` for test invoices). */
  number: string | null;
  /** State of the invoice. */
  status: InvoiceStatus;
  /** Live or test. */
  environment: PaymentsEnvironment | null;
  /** Currency. */
  currency: PaymentsCurrency;
  /** Language of its documents and emails. */
  locale: InvoiceLocale | null;
  /** When it was issued (ISO 8601). */
  issuedAt: string | null;
  /**
   * Where the invoice was issued: `api` with the secret key of the app, `dashboard` by a person in the dashboard or the
   * admin panel. Of an invoice that replaces another ({@link Invoice.replaces}) it says where the first one of the
   * chain was issued, not who corrected it: a correction changes the buyer, never the lines, the amounts or the
   * `metadata`. Absent when that is not known, and from a Quasar version without the field. Absent means unknown, never
   * `api`.
   */
  issuedBy?: 'api' | 'dashboard';
  /** Date of supply. */
  supplyDate: string | null;
  /** When it stops being payable. */
  dueAt: string | null;
  /** The seller as printed, from the app's settings at issue. */
  seller: InvoiceSeller | null;
  /** The buyer as printed. */
  buyer: (Buyer & { companyInvoice?: boolean }) | null;
  /** The CAIP-10 account you expected to pay. */
  expectedPayer: string | null;
  /** BT-10. */
  buyerReference: string | null;
  /** BT-13. */
  orderReference: string | null;
  /** The lines. */
  lineItems: InvoiceLine[];
  /** Whether unit prices include VAT. */
  pricesIncludeTax: boolean | null;
  /** Total without VAT. */
  subtotal: string;
  /** VAT. */
  taxTotal: string;
  /** Rounding. */
  rounding: string;
  /** Total to pay. */
  total: string;
  /** VAT per category and rate. */
  taxBreakdown: { taxCategory: TaxCategory; taxRate: string; taxable: string; tax: string }[];
  /** The note printed on the invoice. */
  notes: string | null;
  /** Whether it is a reverse-charge invoice. */
  reverseCharge: boolean | null;
  /** Why its lines are exempt. */
  taxExemptionReason: string | null;
  /** Your data. */
  metadata: Record<string, unknown> | null;
  /** Where the checkout sends the buyer after paying. */
  successUrl: string | null;
  /** Where the checkout sends a buyer who gives up. */
  cancelUrl: string | null;
  /**
   * The checkout token while the invoice can be paid (`open`, `processing`, `underpaid`), for a checkout embedded in
   * your page; `null` otherwise.
   */
  checkoutToken: string | null;
  /** The payment page while the invoice can be paid: the link its emails carry. */
  payUrl: string | null;
  /**
   * The address of its own the invoice is paid to (ERC-5564), on the networks your meta-address record names: given at
   * its first quote there and kept for good; only your keys open it. `null` while it has none: it is paid to its
   * methods' wallets. Quasar versions before invoice addresses leave it out.
   */
  receivingAddress?: string | null;
  /** The locked quote, once there is one. */
  quote: InvoiceQuote | null;
  /** The payment, once there is one. */
  settlement: InvoiceSettlement | null;
  /**
   * Why the payment waits for you: `overpaid` when the app flags overpayments, `quote_expired` when it arrived after
   * its locked quote expired, `payment_reverted` when a payment Quasar credited is gone from the chain (check the
   * transaction `payment.reverted` names; the invoice keeps its status), `refund_reverted` when a confirmed refund of its
   * payment is gone from the chain (`refund.reverted` names it; the refund and its credit note, if it has one, stay,
   * and Quasar takes no second refund for it: send the money again outside it), `unverified_arrival` when coin reached
   * the invoice's own address or your payout wallet inside a contract call (an exchange withdrawal, a Safe, a smart
   * account), which Quasar cannot confirm and which names no sender: check it in a block explorer (at the payout
   * wallet, by its transaction) and accept it; in an AML mode that screens, Quasar screens the addresses its
   * transaction shows instead of a sender (`unverifiedArrivals` of {@link InvoiceDetails}), and no refund goes back
   * through Quasar without a sender. More such coin that comes at the same address, in the same asset, while the
   * invoice waits for you is added to what is on review, each with its own `invoice.needs_review`. Accepting decides
   * on all of the coin on review together, except that when several transfers are on review you may leave out those
   * whose transaction shows an address on a sanctions list (`excludeArrivals` of {@link PaymentsModule.acceptPayment})
   * and accept the rest. If it is not the buyer's payment, mark it as not a payment for the invoice in the dashboard (in the
   * admin panel of a self-hosted node; the API has no route for it): Quasar credits nothing and moves nothing, the coin
   * stays where it arrived, and the ledger records the decision (`invoice.arrival_dismissed`, which sends no webhook).
   * The invoice is open again, with no webhook of its own; when its due date has passed it expires at once with
   * `invoice.expired`, and when it was cancelled before the coin came it is cancelled again with a second
   * `invoice.cancelled`. Both carry `data.notAPayment: true`. A transfer Quasar could tie to no invoice never puts the
   * invoice under review: it is an unmatched transfer of its own.
   */
  reviewReason: string | null;
  /**
   * What the review the invoice waits for you on is at, while it is `needs_review`: pass the one you read to
   * {@link PaymentsModule.acceptPayment} as `reviewVersion`. More coin added to what is on review, another payment, a
   * new review after one ended: each changes it, and Quasar refuses an acceptance made on another one (`review_changed`),
   * so that nothing is accepted unseen. `null` when the invoice is not under review; Quasar versions before it leave it
   * out.
   */
  reviewVersion?: string | null;
  /**
   * The AML result of the payments, once one was screened: the most serious of the screenings of the wallets they came
   * from (`status`, `coverage`), and in `reasons` the reasons of that screening, then each sanction of another of those
   * wallets or of an earlier part.
   */
  aml: InvoicePaymentsAml | null;
  /** The receipt number, once paid. */
  receiptNumber: string | null;
  /** What the e-invoice lacked when the invoice was issued as a plain PDF, for example `buyer.country`. */
  eInvoiceSkipped: string[] | null;
  /** Refunded so far, in the invoice currency. */
  refundedTotal: string;
  /**
   * The most all refunds may return together: the total, or for an underpaid invoice that expired the value of what
   * arrived at the quoted rate; once refunded, what all its refunds returned. Absent from an engine that does not send
   * it yet.
   */
  refundLimit?: string;
  /** What refunds that arrived short delivered, of those nothing completes yet: a new refund has that much less to return. Read with one invoice only. */
  refundShort?: string;
  /** The invoice this one corrects. */
  replaces: string | null;
  /** The invoice that corrects this one. */
  replacedBy: string | null;
  /** When it was created. */
  createdAt: string;
  /** When it last changed. */
  updatedAt: string;
}

/**
 * A document issued for an invoice, as {@link PaymentsModule.listInvoiceDocuments} lists it: the invoice, its receipt
 * or a credit note, in one format. {@link PaymentsModule.getDocument} downloads the invoice and the receipt,
 * {@link PaymentsModule.getCreditNote} a credit note by its number or its refund.
 */
export interface InvoiceDocumentRef {
  /** What it is. */
  kind: 'invoice' | 'receipt' | 'credit_note';
  /** `pdf`, or `ubl` for the e-invoice. */
  format: 'pdf' | 'ubl';
  /** Its number. */
  number: string;
  /** The refund a credit note credits; `null` for the invoice, the receipt and the credit note of a correction. */
  refundId: string | null;
  /** When it was issued. */
  issuedAt: string;
}

/**
 * A transfer credited to an invoice, or coin the merchant accepted on review ({@link InvoicePayment.acceptedArrival}).
 * An invoice paid in parts has several.
 */
export interface InvoicePayment {
  /**
   * Transaction hash or Solana signature. `null` only for coin found by the balance of the address it reached, which no
   * transaction names.
   */
  txHash: string | null;
  /** CAIP-2 chain ID of the transfer. */
  chainId: string | null;
  /** What it credited, in base units of the token of `methodId`. */
  amount: string;
  /** ID of the payment method paid with (see `listMethods`). */
  methodId: string | null;
  /** The addresses that sent it: none for coin the merchant accepted, which nothing names the sender of. */
  senders: string[];
  /** Block (EVM) or slot (Solana). */
  blockRef: string | null;
  /** When it was mined, or when it was verified (or the coin was held) if the network named no time. */
  at: string;
  /**
   * When the network dropped or reverted the transfer after it was credited (for example in a reorg). Such a transfer
   * no longer pays the invoice: show it as taken back, never as paid. The `payment.reverted` webhook announces it, and
   * the merchant decides what happens to the invoice. Absent while the transfer stands, and from nodes that do not
   * report it.
   */
  revertedAt?: string;
  /**
   * Coin a contract sent inside its own call, which Quasar could not credit, and which the merchant accepted on review
   * (`acceptPayment`): the address the coin reached (the invoice's own, or the payout wallet) and when the merchant
   * accepted it. Absent for a transfer Quasar credited, and from nodes that do not report it.
   */
  acceptedArrival?: { address: string; acceptedAt: string };
}

/** A transaction that was tied to an invoice and did not pay it. */
export interface InvoiceAttempt {
  /** Transaction hash or Solana signature. */
  txHash: string | null;
  /** CAIP-2 chain ID of the transaction. */
  chainId: string | null;
  /** Why it did not pay the invoice, such as `reverted`, `no_matching_transfer` or `payer_mismatch`. */
  reason: string;
  /** What it carried to you without paying anything, when it did: base units of `asset`. */
  amount: string | null;
  /**
   * The asset of `amount`: the one asked for by the quote the transfer matched, which the invoice may not ask for any
   * more. `null` without an amount, and for a transfer recorded before Quasar kept its asset; a node of an earlier
   * version leaves it out.
   */
  asset?: InvoiceTransfersPastCapAsset | null;
  /** The addresses that sent what it carried. */
  senders: string[];
  /**
   * The unmatched transfer it became, for a refund to its sender (see `listUnmatchedTransfers`, which keeps its
   * state).
   */
  unmatchedTransfer: string | null;
  /** When it was recorded. */
  at: string;
}

/**
 * What a wallet signed to confirm an invoice. A wallet that confirms may still not be the one that pays:
 * `InvoicePayment.senders` names who did. Of a smart wallet's signature Quasar keeps only its SHA-256 and its length.
 */
export interface InvoiceWalletConfirmation {
  /** The wallet, as a CAIP-10 account on the network it signed on. */
  account: string;
  /**
   * How it confirmed: `eoa`, `eip1271` and `eip6492` signed an EIP-4361 message; `authorization` (a wallet's own key)
   * and `authorization_eip1271` (a deployed smart wallet) signed the EIP-3009 authorization of a relayed payment.
   */
  kind: string;
  /** CAIP-2 chain ID it signed on. */
  chainId: string;
  /**
   * The signature of a wallet's own key (`eoa`, `authorization`: 65 bytes), whole; `null` for a smart wallet's, of
   * which Quasar keeps only `signatureSha256` and `signatureBytes`.
   */
  signature: string | null;
  /**
   * The SHA-256 of the signature's bytes (the signature decoded from hex, not its hex text), as 64 lowercase hex
   * characters with no `0x`. Set for every confirmation Quasar writes; `null` only for a record it cannot read.
   */
  signatureSha256: string | null;
  /**
   * The length of the signature in bytes. Set for every confirmation Quasar writes; `null` only for a record it cannot
   * read.
   */
  signatureBytes: number | null;
  /**
   * The block on `chainId`, as a decimal number, at which the smart wallet's contract accepted the signature; `null`
   * for a signature of a wallet's own key, which no contract checks.
   */
  acceptedAtBlock: string | null;
  /** The EIP-4361 message it signed; `null` for an authorization. */
  message: string | null;
  /** The domain the message names. */
  domain: string | null;
  /** The nonce the message names. */
  nonce: string | null;
  /** When it was confirmed. */
  at: string;
}

/**
 * The role of an address in the transaction of coin that nobody can tell the sender of: it sent the transaction
 * (`tx_from`), the transaction was sent to it (`tx_to`), it sent the transaction to itself (`tx_self`, an account that
 * delegated its code), or it is the smart account of a user operation the transaction executed (`user_operation`).
 */
export type ArrivalAddressRole = 'tx_from' | 'tx_to' | 'tx_self' | 'user_operation';

/**
 * An address that the transaction of coin held for review shows, with each role it has there and what its AML
 * screening found when the coin was held. Quasar screens these addresses instead of the sender, which nobody can tell:
 * the address that sent the transaction, the one it was sent to (never an EntryPoint of ERC-4337) and the smart
 * accounts of its user operations, up to 10 of them.
 */
export interface InvoiceArrivalAddress {
  /** The address, EIP-55. */
  address: string;
  /** Its roles in the transaction. */
  roles: ArrivalAddressRole[];
  /**
   * What its screening found when the coin was held, in the form of `aml` of an invoice; absent when it was not
   * screened then, as while the app had AML off.
   */
  screening?: InvoiceAml;
}

/**
 * The transaction held user operations of more smart accounts than Quasar screens: the screening is not complete, and
 * the coin is not accepted in an AML mode that screens (`arrival_screening_incomplete`).
 */
export interface ArrivalScreeningIncomplete {
  /** How many smart accounts of user operations the transaction showed. */
  accounts: number;
  /** How many of them Quasar screens. */
  limit: number;
}

/**
 * The asset of coin of another asset or network than the invoice's latest quote asked for
 * ({@link InvoiceUnverifiedArrival.otherAsset}).
 */
export interface InvoiceOtherAsset {
  /** Its CAIP-19 asset ID. */
  assetId: string;
  /**
   * Its symbol, where Quasar knows it: a payment method of the app, a built-in preset or the coin of the network.
   * Nothing is read from the network, as a token's contract may name itself anything: without a symbol, the amount is
   * in base units of the token at the address of `assetId`.
   */
  symbol?: string;
  /** Its decimals, given with its symbol. */
  decimals?: number;
  /**
   * What the quote asked for when the coin was told: the asset of its payment method and the method's symbol. A later
   * quote does not change it. Absent on coin told before Quasar recorded it.
   */
  quoted?: { assetId: string; symbol: string };
}

/**
 * Coin that reached the address an invoice is paid to inside a contract call, which nothing could credit: the
 * invoice's own address, which you check in a block explorer, or your payout wallet, where you check the transaction.
 * Coin the invoice waits for your review of (`reviewReason` `unverified_arrival`) names the addresses its transaction
 * shows, with what their screening found. Coin of another asset or network than the quote asked for is listed too, with
 * its asset ({@link InvoiceUnverifiedArrival.otherAsset}).
 */
export interface InvoiceUnverifiedArrival {
  /**
   * Ledger event ID of the arrival: pass it in `excludeArrivals` of {@link PaymentsModule.acceptPayment} to leave out
   * a coin on review whose transaction shows an address on a sanctions list. Absent from an engine that does not send
   * it yet.
   */
  id?: string;
  /** CAIP-2 chain of the coin. */
  chainId: string;
  /** The address it reached. */
  address: string;
  /** What reached it, in base units of the coin; `null` when Quasar could not read it. */
  amount: string | null;
  /** The block it arrived in. */
  blockNumber: string;
  /** Its transaction, when one names the address. */
  txHash: string | null;
  /** When Quasar recorded it. */
  at: string;
  /**
   * The addresses its transaction shows, for coin held for review and for dust; absent when Quasar found no
   * transaction.
   */
  transactionAddresses?: InvoiceArrivalAddress[];
  /** Set when the transaction held user operations of more smart accounts than Quasar screens. */
  screeningIncomplete?: ArrivalScreeningIncomplete;
  /**
   * Set on every coin the invoice waits on now (`reviewReason` `unverified_arrival`): accepting the payment decides on
   * all of it, and when several transfers are on review you may leave out those with a standing sanctions finding with
   * `excludeArrivals`. Absent on every coin once the invoice waits on none, and from an engine that does not send it
   * yet.
   */
  held?: true;
  /**
   * Set on a coin left out when the rest of the coin on review was accepted ({@link PaymentsModule.acceptPayment} with
   * `excludeArrivals`): it is not credited to the invoice, stays out of the receipt and is not sent back through
   * Quasar, and stays listed on the invoice at every later status. Absent on coins that were not left out, and from an
   * engine that does not send it yet.
   */
  excluded?: true;
  /** When the coin was left out on acceptance (ISO 8601). Set with `excluded`. */
  excludedAt?: string;
  /**
   * Set on dust: coin under 1% of what the quote asked for, in the coin it asked for. Nothing holds it and it does not
   * change the invoice; the buyer's page is not told of it. The addresses its transaction shows are screened by the
   * sources that cost no quota (the OFAC list, the FinCEN special measures, your own list of denied addresses and the
   * Chainalysis oracle), never GoPlus. Absent from an engine that does not send it yet.
   */
  dust?: true;
  /**
   * Set on coin of another asset or network than the invoice's latest quote asked for, with that asset: it pays nothing
   * whatever its amount, holds nothing and does not change the invoice, and the buyer's page is not told of it.
   * `amount` is in base units of this asset. The addresses its transaction shows are screened as those of dust. Absent
   * from an engine that does not send it yet.
   */
  otherAsset?: InvoiceOtherAsset;
}

/**
 * Which watcher counted transfers past its per-invoice non-paying limit (`invoice_address` for the invoice's own
 * address, `solana_pay` for the payout wallet on Solana Pay).
 */
export type TransfersPastCapSource = 'invoice_address' | 'solana_pay';

/**
 * Why transfers counted past a watcher's non-paying limit went unchecked against the node's lists: `lists_stale` (the
 * node's copy of the OFAC list was missing or over 72 hours old), `aml_off` (the app does not screen wallets), or
 * `no_sender` (no transaction names who sent the coin).
 */
export type TransfersPastCapUncheckedReason = 'lists_stale' | 'aml_off' | 'no_sender';

/**
 * The asset of transfers counted past a watcher's non-paying limit ({@link InvoiceTransfersPastCap.asset}).
 */
export interface InvoiceTransfersPastCapAsset {
  /** Its CAIP-19 asset ID. */
  assetId: string;
  /**
   * Its symbol where Quasar knows it from a payment method of the app, a built-in preset or the native coin of the
   * network. Absent for unknown tokens, whose amount is in base units of the contract named in `assetId`.
   */
  symbol?: string;
  /** Its decimals, given with its symbol. */
  decimals?: number;
}

/**
 * Transfers past a watcher's non-paying limit whose sender appeared on a list kept by the node (OFAC, FinCEN special
 * measures or the app's own denied list).
 */
export interface InvoiceTransfersPastCapListed {
  /** How many such transfers were counted. */
  count: number;
  /** Their combined amount, in base units of the asset. */
  amount: string;
  /** Up to the first 20 transaction hashes or Solana signatures. */
  txHashes: string[];
  /** Up to 8 list identifiers that named those senders (for example `ofac`, `merchant`, `fincen:<measure>`). */
  lists: string[];
}

/**
 * Transfers past a watcher's non-paying limit that no list check could clear, with the ordered reasons why.
 */
export interface InvoiceTransfersPastCapUnchecked {
  /** How many such transfers went unchecked. */
  count: number;
  /** Their combined amount, in base units of the asset. */
  amount: string;
  /** Ordered reasons those transfers went unchecked. */
  reasons: TransfersPastCapUncheckedReason[];
}

/**
 * Timestamps and list versions for the first and last list check performed on transfers past a watcher's cap.
 */
export interface InvoiceTransfersPastCapChecks {
  /** ISO 8601 timestamp of the first check. */
  firstAt: string;
  /** ISO 8601 timestamp of the last check. */
  lastAt: string;
  /** OFAC list sync timestamps (`null` when unavailable) at the first and last check. */
  ofac: { first: string | null; last: string | null };
  /** FinCEN special-measures list versions (`null` when none or disabled for the app) at the first and last check. */
  measures: { first: number | null; last: number | null };
}

/**
 * Non-paying transfers to an invoice counted by asset once a watcher passed its per-invoice non-paying limit. Transfers
 * that pay the invoice still pass as usual; further non-paying transfers are summarized here rather than tracked one by
 * one.
 */
export interface InvoiceTransfersPastCap {
  /** Which watcher counted them, indicating whether the asset reached the invoice's own address or the payout wallet. */
  source: TransfersPastCapSource;
  /** The asset that arrived, with any known symbol and decimals. */
  asset: InvoiceTransfersPastCapAsset;
  /** How many transfers were counted. */
  count: number;
  /** Combined amount of those transfers, in base units of `asset`. */
  amount: string;
  /** First block (EVM) or slot (Solana) seen among them. */
  firstBlock: string;
  /** Last block (EVM) or slot (Solana) seen among them. */
  lastBlock: string;
  /** Up to the first 20 transaction hashes or Solana signatures. */
  txHashes: string[];
  /**
   * Set when more transfers arrived than the watcher could safely remember without double-counting (such as past the
   * per-invoice seen-signature cap on Solana Pay): additional transfers are not added to `count` or `amount`.
   */
  incomplete?: true;
  /** Summary of transfers whose sender appeared on a node list. */
  listed?: InvoiceTransfersPastCapListed;
  /** Summary of transfers that could not be checked against the node's lists. */
  unchecked?: InvoiceTransfersPastCapUnchecked;
  /** Timestamps and list versions of the first and last sender checks, when any check ran. */
  checks?: InvoiceTransfersPastCapChecks;
}

/**
 * An invoice with its newest refunds and how many refunds and credit notes it has, as
 * {@link PaymentsModule.getInvoice} returns it. It also names what happened to the money, oldest first. The full lists
 * are {@link PaymentsModule.listInvoiceRefunds} and {@link PaymentsModule.listInvoiceDocuments}. A credit note comes
 * with every correction, every confirmed refund of the invoice's payment, one for a refund that arrived short and its
 * top-up together, and one for a short refund closed without sending the rest (`amount_short_closed`), and none with a
 * refund of the overpaid excess alone, of a transfer tied to no invoice or on an invoice a correction replaced (the
 * credit note of the correction credited all of it).
 */
export interface InvoiceDetails extends Invoice {
  /** Its five newest refunds and every refund still under way (`requested`, `submitted`), newest first. */
  refunds: Refund[];
  /** How many refunds it has. */
  refundsTotal: number;
  /**
   * How many credit notes it has: one per correction, per confirmed refund of its payment, one for a refund that
   * arrived short and its top-up together, and one for a short refund closed without sending the rest
   * (`amount_short_closed`), and none for a refund of the overpaid excess alone, of a transfer tied to no invoice or on
   * an invoice a correction replaced.
   */
  creditNotesTotal: number;
  /** Every transfer credited to it, oldest first, also through a correction: an invoice paid in parts has several. */
  payments: InvoicePayment[];
  /** The ten newest transactions that did not pay it, newest first; the ledger has them all. */
  attempts: InvoiceAttempt[];
  /** How many transactions did not pay it. */
  attemptsTotal: number;
  /** What the wallets that confirmed it signed, oldest first. */
  walletConfirmations: InvoiceWalletConfirmation[];
  /**
   * Payments handed over (to the checkout, through the gasless relay or a sponsored smart wallet) and still on their
   * way. `invoice.processing` comes in the same step as `invoice.paid`, `invoice.underpaid` or `invoice.needs_review`:
   * there is no earlier webhook, read this. Absent from an engine that does not send it yet.
   */
  pendingPayments?: number;
  /**
   * The overpaid excess left to send back alone with a refund of mode `excess`, in base units; `0` when there is none,
   * and when no refund of the payment goes back through Quasar: its coin names no sender (held as `unverified_arrival`,
   * accepted or not), or its payment method was deleted. {@link InvoiceSettlement.overpaid} still says how much arrived
   * beyond what was due. Absent from an engine that does not send it yet.
   */
  refundExcess?: string;
  /**
   * Coin that reached the address it is paid to inside a contract call and nothing could credit, and coin of another
   * asset or network than the quote asked for (`otherAsset`): the five latest, the latest first, and after them the
   * coin the invoice waits on (`held`) when it is older, plus any coin left out on acceptance (`excluded`), which
   * stays listed at every later status including `paid`. The replacement of a corrected paid invoice carries its
   * payment over, so it lists the arrivals of the invoice it replaces too, through every correction. Absent from an
   * engine that does not send it yet.
   */
  unverifiedArrivals?: InvoiceUnverifiedArrival[];
  /**
   * Non-paying transfers counted by asset once a watcher passed its per-invoice non-paying limit, ordered by asset ID.
   * Empty when nothing arrived past the limit; absent from an engine that does not send it yet.
   */
  transfersPastCap?: InvoiceTransfersPastCap[];
  /**
   * Set when the invoice expired while its payment page could not start new payments (the node had paused them), as
   * `checkoutPaused` of `invoice.expired` tells.
   */
  expiredWhileCheckoutPaused?: true;
}

/** An invoice with its checkout token and payment page. */
export interface InvoiceWithCheckout {
  /** The invoice. */
  invoice: Invoice;
  /** The checkout token, `null` when the invoice can no longer be paid. */
  checkoutToken: string | null;
  /** The payment page, `null` without a token or when the node has no dashboard URL. */
  payUrl: string | null;
}

/** The answer of {@link PaymentsModule.correctInvoice}: the corrected invoice and the one it replaces. */
export interface InvoiceCorrection extends InvoiceWithCheckout {
  /** The invoice it replaces, now credited. */
  replaced: Invoice;
}

/** What {@link PaymentsModule.correctInvoice} takes. */
export interface CorrectInvoiceParams {
  /** The corrected buyer; the buyer of the invoice stays when omitted. */
  buyer?: Buyer;
  /** The reason the credit note gives. */
  reason?: string;
}

/** Filters and paging of {@link PaymentsModule.listInvoices}. */
export interface ListInvoicesParams {
  /** One status or several. */
  status?: InvoiceStatus | InvoiceStatus[];
  /** Live or test invoices. */
  environment?: PaymentsEnvironment;
  /** `buyer.externalId`. */
  externalId?: string;
  /** Created at or after. */
  createdAfter?: Date | string;
  /** Created before. */
  createdBefore?: Date | string;
  /** Page size, 1 to 100. Defaults to `20`. */
  limit?: number;
  /** `nextCursor` of the previous page. */
  cursor?: string;
}

/**
 * A page of a list, newest first.
 *
 * @typeParam T - Type of the items.
 */
export interface PaymentsList<T> {
  /** Always `list`. */
  object: 'list';
  /** The items of the page. */
  data: T[];
  /** Pass it as `cursor` for the next page; `null` on the last page. */
  nextCursor: string | null;
}

/** One step of an invoice ledger. Each step's `hash` covers the step and `prevHash`. */
export interface LedgerEvent {
  /** Event ID; webhooks of this step carry it as their `id`. */
  id: string;
  /** Position in the ledger, from 1. */
  seq: number;
  /** What happened, for example `invoice.issued`, `quote.locked`, `invoice.paid`, or `email.skipped`. */
  type: string;
  /**
   * Details of the step. A `payment.submitted` step with `aside: true` is a transfer that pays nothing of the invoice,
   * such as dust or another asset: the payment page does not tell the buyer of it. A `wallet.erased` step says that a
   * wallet was taken out of the invoice at the request of the person behind it (`by`, `request`): `erased` stands in its
   * place in the steps before, and their hashes are new.
   */
  data: unknown;
  /** Who acted: `merchant_api`, `system`, `checkout`, `dashboard:<userId>`, `admin:<userId>`… */
  actor: string;
  /** Chain of an on-chain step. */
  chainId: string | null;
  /** Transaction of an on-chain step. */
  txHash: string | null;
  /** When. */
  createdAt: string;
  /** Hash of the previous step. */
  prevHash: string | null;
  /** Hash of this step. */
  hash: string;
}

/** The result of checking a ledger's hash chain: intact, or where and why it breaks. */
export type LedgerVerification =
  { valid: true; events: number } | { valid: false; seq: number; reason: 'sequence' | 'link' | 'hash' | 'head' };

/** Who created an invoice and when its payment steps happened, whatever page of its ledger is read. */
export interface LedgerSummary {
  /** The actor of the first step (`invoice.issued`). */
  createdBy: string | null;
  /** When the first quote was locked and the receipt issued (ISO 8601); `null` before. */
  stepTimes: { quoted: string | null; receipt: string | null };
}

/** A page of an invoice ledger, oldest first, as {@link PaymentsModule.getEvents} returns it. */
export interface InvoiceLedger {
  /** Always `list`. */
  object: 'list';
  /** The steps of the page. */
  data: LedgerEvent[];
  /** How many steps the whole ledger has. */
  total: number;
  /** Pass it as `cursor` for the next page; `null` on the last page. */
  nextCursor: string | null;
  /** Who created the invoice and when its quote was locked and its receipt issued. */
  summary: LedgerSummary;
  /** The check of the whole chain, when asked for with `verify: true`. */
  verification?: LedgerVerification;
}

/** What {@link PaymentsModule.getEvents} takes. */
export interface GetEventsParams {
  /** `true` adds the check of the whole hash chain, whatever the page. */
  verify?: boolean;
  /** Page size, 1 to 100. Defaults to `100`. */
  limit?: number;
  /** `nextCursor` of the previous page. */
  cursor?: string;
}

/**
 * How a refund is priced: at today's price of the invoice amount (`fiat_value`), the whole payment as received
 * (`exact_received`), or the overpaid excess alone, as received (`excess`: no credit note, no refunded total, the invoice
 * keeps its status). A refund in the network's coin sent from an invoice address without sponsored gas is less what the
 * address sets aside for its network fee, the most that fee can cost; the refund preview says how much.
 */
export type RefundMode = 'fiat_value' | 'exact_received' | 'excess';

/** What {@link PaymentsModule.refund} takes. */
export interface RefundParams {
  /** Amount in the invoice currency; everything left when omitted. Leave it out with `exact_received` and `excess`. */
  amount?: string;
  /**
   * `fiat_value` (default), `exact_received` (the whole payment as received, less the overpaid excess already sent
   * back) or `excess` (all of the overpaid excess left, {@link InvoiceDetails.refundExcess}). A refund in the network's
   * coin sent from an invoice address without sponsored gas is less what the address sets aside for its network fee,
   * the most that fee can cost; the refund preview says how much.
   */
  mode?: RefundMode;
  /** Why; printed on the credit note. */
  reason?: string;
  /**
   * Where it goes instead of the wallet that paid: an address of the network of the payment
   * (`refund_destination_invalid` otherwise). Quasar asks for it with `refund_destination_required`, and
   * `details.reason` says why: `sender_is_contract` (the payment came from a contract), `several_senders` (it came from
   * several addresses, `details.senders`, and Quasar cannot tell which of them is the buyer's: ask the buyer), or
   * `special_measure` or `merchant_list` (a FinCEN special measure or the app's own list names the address the refund
   * would go to: {@link RefundParams.confirmReasons} sends it there all the same).
   */
  to?: string;
  /**
   * The reasons you send the refund in spite of: every one of the `details.reasons` of a `refund_destination_required`
   * whose `details.reason` is `special_measure` or `merchant_list`. `fincen:<measure>`: TUWA attributes the address to
   * an institution under that FinCEN special measure; `merchant:listed`: it is on the app's own list of addresses it
   * takes no money from. A sanction or a GoPlus signal cannot be confirmed (`sender_blocked`).
   */
  confirmReasons?: string[];
  /**
   * For a refund in the network's coin, the most its sender can send, in base units: an invoice address pays the gas of
   * its own transaction from what it holds, so it can send what it holds less that gas. The refund then sends no more,
   * its amount in the invoice currency falls in the same proportion (rounded to the nearest cent), and `networkFee` says
   * what was set aside for the fee; a larger number changes nothing. A refund in a token is refused with
   * `send_at_most_coin_only`, and one that would be worth less than a cent with `nothing_left_after_fee`.
   */
  sendAtMost?: string;
}

/**
 * A refund. You send it from your wallet; Quasar verifies the transaction and issues the credit note. A refund of the
 * overpaid excess (`mode` `excess`) or of an unmatched transfer (`unmatchedTransfer`) has none: neither returns money
 * that paid the invoice. Nor has a refund on an invoice a correction replaced: the credit note of the correction
 * credited all of it.
 */
export interface Refund {
  /** Refund ID. */
  id: string;
  /** Always `refund`. */
  object: 'refund';
  /** The invoice. */
  invoiceId: string;
  /**
   * `requested` (waits for its transaction), `submitted`, `confirmed`, `failed`, or `withdrawn` (taken back before
   * anything was sent for it). An engine without the status `withdrawn` says `failed` with `failureReason` `withdrawn`
   * for a refund taken back.
   */
  status: 'requested' | 'submitted' | 'confirmed' | 'failed' | 'withdrawn';
  /** Amount in the invoice currency. */
  amount: string;
  /** Invoice currency. */
  currency: string;
  /** How it was priced. */
  mode: RefundMode;
  /**
   * Token amount that has to arrive, in base units. A token that takes a fee on transfers is sent with that fee on top
   * ({@link Refund.amountToSend}).
   */
  cryptoAmount: string;
  /**
   * Token amount to send, in base units, as `instructions.amount` of {@link RefundStart} says it: `cryptoAmount`, and for a
   * token that takes a fee on transfers more by that fee. Absent from an engine that does not send it yet.
   */
  amountToSend?: string;
  /**
   * What was set aside for the network fee of a refund in the coin whose sender pays its gas from what it holds
   * ({@link RefundParams.sendAtMost}), the most that fee can cost, in base units: `cryptoAmount` is that much less than
   * the refund was priced at.
   * `null` when it sends what it was priced at; absent from an engine that does not send it yet.
   */
  networkFee?: string | null;
  /** CAIP-19 asset to send. */
  assetId: string;
  /** CAIP-2 chain to send on. */
  chainId: string;
  /**
   * Where it goes: the address that paid (or sent the unmatched transfer), or the one the merchant named instead
   * ({@link RefundParams.to}).
   */
  to: string;
  /** The refund transaction, once submitted. */
  txHash: string | null;
  /** The address it was sent from. */
  from: string | null;
  /** Why. */
  reason: string | null;
  /**
   * Why it failed. `amount_short_closed` marks a short refund closed without sending the rest
   * ({@link PaymentsModule.closeShortRefund}): `status` stays `failed`, `deliveredCryptoAmount` and `deliveredAmount`
   * record what reached the buyer, and `creditNoteNumber` names the credit note when one was issued.
   */
  failureReason: string | null;
  /**
   * For a refund that arrived short (`failureReason` `amount_short` or `amount_short_closed`), the token amount that
   * actually reached the buyer, in base units. Absent on other refunds and from an engine that does not send it yet.
   */
  deliveredCryptoAmount?: string;
  /**
   * For a refund that arrived short (`failureReason` `amount_short` or `amount_short_closed`), the value of what
   * reached the buyer in the invoice currency. Omitted for `excess` and unmatched-transfer refunds, which issue no
   * credit note, and from an engine that does not send it yet.
   */
  deliveredAmount?: string;
  /** The transaction that took the place of a cancelled one, when Quasar knows it. */
  replacedBy?: string | null;
  /**
   * Its credit note, once confirmed or once a short refund is closed without sending the rest (`amount_short_closed`);
   * none for an `excess` refund, an unmatched transfer or a payment that stayed on a corrected invoice.
   */
  creditNoteNumber: string | null;
  /** The unmatched transfer it returns to its sender ({@link UnmatchedTransfer}), or `null` for a refund of the invoice. */
  unmatchedTransfer: string | null;
  /** When it was asked for. */
  createdAt: string;
  /** When it last changed; absent from an engine that does not send it yet. */
  updatedAt?: string | null;
  /** When it was confirmed. */
  confirmedAt: string | null;
}

/**
 * How far an {@link UnmatchedTransfer} got: waiting for its refund (`awaiting_refund`), its refund on the way,
 * refunded, or voided because it paid an invoice.
 */
export type UnmatchedTransferStatus = 'awaiting_refund' | 'refunding' | 'refunded' | 'voided';

/**
 * A transfer that reached the address of one of your invoices without being tied to it by proof: from another wallet
 * than the one the quote was for (`payer_mismatch`), from the quoted wallet that never confirmed the invoice
 * (`payer_unconfirmed`), or a Solana Pay transfer without the invoice's reference whose amount alone does not tie it to
 * the invoice (`reference_missing`). It paid nothing and the invoice stays as it was; the money is in your wallet, and
 * you refund it as a whole with {@link PaymentsModule.refundUnmatchedTransfer}: to the wallet that sent it, or to the
 * address the buyer gives you when a contract or several wallets sent it. When the same transaction is proven to pay an
 * invoice, Quasar voids the record (`voided`, `voidedBy`).
 */
export interface UnmatchedTransfer {
  /** Unmatched transfer ID. */
  id: string;
  /** The invoice whose address it reached. */
  invoice: string;
  /** Where it is. */
  status: UnmatchedTransferStatus;
  /** Why it is tied to no invoice. */
  reason:
    'payer_mismatch' | 'payer_unconfirmed' | 'reference_missing' | 'already_paid' | 'quote_changed' | 'too_many_parts';
  /** Whether it arrived after the invoice expired or was cancelled. */
  late: boolean;
  /** CAIP-2 chain. */
  chainId: string;
  /** CAIP-19 asset it carried. */
  assetId: string;
  /** Symbol of the token. */
  symbol: string;
  /** Decimals of the token. */
  decimals: number;
  /** Its transaction. */
  txHash: string;
  /** What it carried, in base units. */
  amount: string;
  /** Its value at the rate of the invoice's quote, in minor units of `currency`. */
  valueMinor: string | null;
  /** Currency of `valueMinor`. */
  currency: string | null;
  /** The wallet it came from (CAIP-10): the refund goes back to it. */
  sender: string;
  /** Every wallet that sent it. */
  senders: string[];
  /** The status of the screening of its senders when it was held (`blocked`, `flagged`), if they were screened. */
  screening: string | null;
  /**
   * Whether that screening keeps it from going back through Quasar: it was blocked for a GoPlus signal or for no reason
   * named. Held for a sanction, a special measure or your own list alone, it goes where a screening made now lets it;
   * with AML off nothing is screened, and a sanction it was held for keeps it (`screeningSanctioned`).
   */
  screeningBlocksRefund: boolean;
  /**
   * Whether that screening named a sanctions list. While a screening made now names a wallet that sent it, its refund
   * is refused to any address (`sender_sanctioned`); once the list names none of them, it goes back. With AML off
   * nothing is screened, and a sanction this screening named refuses the refund until screening is on again.
   */
  screeningSanctioned: boolean;
  /** The invoice it paid, once voided. */
  voidedBy: string | null;
  /** When Quasar recorded it. */
  createdAt: string;
  /** When it last changed. */
  updatedAt: string;
}

/** What {@link PaymentsModule.listUnmatchedTransfersPage} takes. */
export interface ListUnmatchedTransfersPageParams {
  /** Only those in one state; `awaiting_refund` for those still to refund. */
  status?: UnmatchedTransferStatus;
  /** Page size, 1 to 100 (default 100). */
  limit?: number;
  /** `nextCursor` of the previous page. */
  cursor?: string;
}

/** A page of {@link UnmatchedTransfer}s, newest first, as {@link PaymentsModule.listUnmatchedTransfersPage} returns it. */
export interface UnmatchedTransferPage {
  /** The unmatched transfers of the page. */
  unmatchedTransfers: UnmatchedTransfer[];
  /** Pass it as `cursor` for the next page; `null` on the last one. */
  nextCursor: string | null;
}

/** What {@link PaymentsModule.listUnmatchedTransfers} takes. */
export interface ListUnmatchedTransfersParams {
  /** Only the unmatched transfers of one invoice. */
  invoice?: string;
  /** Only those in one state; `awaiting_refund` for those still to refund. */
  status?: UnmatchedTransferStatus;
}

/** The answer of {@link PaymentsModule.refund}: the refund and what to send where. */
export interface RefundStart {
  /** The refund, `requested`. */
  refund: Refund;
  /** The transfer to make from your wallet, then pass its hash to {@link PaymentsModule.submitRefund}. */
  instructions: {
    /** CAIP-2 chain. */
    chainId: string;
    /** CAIP-19 asset. */
    assetId: string;
    /** Recipient: `to` of the refund. Send to no other address, the payer's included. */
    to: string | null;
    /** Amount in base units. */
    amount: string;
    /** Decimals of the token. */
    decimals: number;
    /** Symbol of the token. */
    symbol: string;
  };
}

/**
 * What a refund would send, as {@link PaymentsModule.previewRefund} returns it. A requested refund keeps its token
 * amount until it is sent, so look before asking: the same amount in the invoice currency sends a different number of tokens once a
 * volatile asset has moved.
 */
export interface RefundPreview {
  /** The amount in the invoice currency. */
  amount: string;
  /** The invoice currency. */
  currency: string;
  /** What would arrive, in base units. */
  cryptoAmount: string;
  /**
   * What the refund would send now, in base units: `cryptoAmount`, and for a token that takes a fee on transfers more by
   * that fee. Absent from an engine that does not send it yet.
   */
  amountToSend?: string;
  /** Symbol of the token. */
  symbol: string;
  /** Decimals of the token. */
  decimals: number;
  /** What the payment brought, in base units. */
  received: string | null;
  /** What this amount was worth in tokens at the rate of the payment, in base units; `null` for `exact_received`. */
  atPaymentRate: string | null;
  /** Whether `exact_received` would be taken now: it returns the whole invoice, so nothing may be refunded yet. */
  exactPossible: boolean;
  /**
   * What would be set aside for the network fee of a refund in the coin whose sender pays its gas from what it holds
   * ({@link RefundParams.sendAtMost}), the most that fee can cost, in base units; `null` when it would send what it is
   * priced at, absent from an engine that does not send it yet.
   */
  networkFee?: string | null;
}

/** What {@link PaymentsModule.submitRefund} takes. */
export interface SubmitRefundParams {
  /** The refund transaction (hash or Solana signature). */
  txHash: string;
  /** Your wallet it was sent from. */
  from: string;
}

/** A stored invoice document, receipt or credit note: PDF (PDF/A-3 with Factur-X when on) or UBL XML. */
export type PaymentDocumentKind = 'invoice' | 'receipt' | 'invoice.xml';

/** A downloaded document, byte for byte as issued. */
export interface PaymentDocument {
  /** The file. */
  bytes: Uint8Array;
  /** Its media type, for example `application/pdf`. */
  contentType: string | null;
  /** Its file name, from `Content-Disposition`. */
  filename: string | null;
}

/** What {@link PaymentsModule.quote} takes. */
export interface QuoteParams {
  /** Amount with up to two decimals (`'49.00'`). */
  amount: string;
  /** Currency. Defaults to `USD`. */
  currency?: PaymentsCurrency;
  /** The payment method. */
  methodId: string;
}

/** The price of an amount in a payment method now; nothing is locked. */
export interface PaymentQuote {
  /** Always `quote`. */
  object: 'quote';
  /** The payment method. */
  methodId: string;
  /** Token symbol. */
  symbol: string;
  /** CAIP-2 chain. */
  chainId: string;
  /** The fiat amount. */
  amount: string;
  /** Its currency. */
  currency: PaymentsCurrency;
  /** Token amount the merchant receives, in base units. */
  cryptoAmount: string;
  /** Token amount the buyer sends (grossed up for a transfer fee), in base units. */
  amountToSend: string;
  /** The token's transfer fee, when it takes one. */
  transferFee: { bps: number; maxFee: string | null; source: 'contract' | 'method' } | null;
  /** Decimals of the token. */
  decimals: number;
  /** Markup of the method in basis points. */
  markupBps: number;
  /** Discount of the method in basis points. */
  discountBps: number;
  /** Price rounds used, as evidence. */
  rates: unknown;
  /** When it was priced. */
  quotedAt: string;
}

/** Why the checkout does not offer a payment method ({@link PaymentMethod.notOffered}): the refusal of a price in it. */
export interface PaymentMethodRefusal {
  /**
   * Stable code of the refusal: `no_rpc` (the app has no RPC endpoint of the network of the method), `price_no_rpc`
   * (none of the network its price is read on, often another one), `method_not_priced` (nothing prices it),
   * `payee_unsigned` (its receiving wallet has not signed its payout record), `testnet_required` or `mainnet_required`
   * (a test app takes test networks only, a live one main networks only), `mainnet_disabled_on_node` (the node takes
   * test networks only), `rouble_asset` (an asset backed by the Russian rouble, in which no invoice is paid),
   * `token_retired` (another token has taken the place of this one on its network: add a payment method in that one,
   * which the message names).
   */
  code: string;
  /**
   * The refusal in words, in English and for you, not for the buyer. Where an RPC endpoint is missing it names the
   * network and where to add one.
   */
  message: string;
  /**
   * `EUR` when only invoices in EUR are refused, whose price also reads the EUR/USD rate; `null` when every invoice is.
   */
  currency: 'EUR' | null;
}

/** An active payment method of the app. */
export interface PaymentMethod {
  /** Method ID. */
  id: string;
  /** Always `payment_method`. */
  object: 'payment_method';
  /** Its name. */
  name: string;
  /** Token symbol. */
  symbol: string;
  /** CAIP-2 chain. */
  chainId: string;
  /** CAIP-19 asset. */
  assetId: string | null;
  /** Decimals of the token. */
  decimals: number;
  /** The wallet that receives payments. */
  recipient: string;
  /** Smallest invoice total it takes. */
  minAmount: string | number | null;
  /** Largest invoice total it takes. */
  maxAmount: string | number | null;
  /** Markup in percent. */
  markup: string | number | null;
  /** Discount in percent. */
  discount: string | number | null;
  /** `off` or `auto`. */
  gasless: string | null;
  /** Marked "Popular" in the checkout. */
  featured: boolean;
  /**
   * Why the checkout does not offer the method to a new invoice, whatever its total: a price in it is refused now, for
   * every invoice or for those in EUR alone (`currency`). `null` while it offers it. A checkout of your own leaves the
   * method out of the same invoices. Absent from an engine that does not send it yet.
   */
  notOffered?: PaymentMethodRefusal | null;
}

/** Paging of {@link PaymentsModule.listInvoiceRefunds} and {@link PaymentsModule.listInvoiceDocuments}. */
export interface ListInvoiceItemsParams {
  /** Page size, 1 to 100. Defaults to `20`. */
  limit?: number;
  /** `nextCursor` of the previous page. */
  cursor?: string;
}
