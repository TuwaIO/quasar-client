/**
 * @file Types of the checkout API (`/v1/payments/checkout/:token`): what the buyer's page reads and sends.
 */

import type {
  Buyer,
  InvoiceLocale,
  InvoiceStatus,
  PaymentsCurrency,
  PaymentsEnvironment,
  TaxCategory,
} from '../modules/payments/types';
import type { CheckoutInvoiceAddress, CheckoutPayee } from './payee';

/** A line of the invoice as the checkout shows it; amounts are decimal strings, `netMinor` in cents. */
export interface CheckoutLine {
  /** What is sold. */
  name: string;
  /** Details under the name. */
  description?: string;
  /** Quantity. */
  quantity: string;
  /** Price of one unit. */
  unitPrice: string;
  /** VAT category. */
  taxCategory: TaxCategory;
  /** VAT rate in percent. */
  taxRate: string;
  /** Net amount of the line in minor units (cents). */
  netMinor: string;
}

/** The invoice the checkout token opens. */
export interface CheckoutInvoice {
  /** Invoice ID. */
  id: string;
  /** Series number; `null` while its document waits for the buyer details. */
  number: string | null;
  /** State of the invoice. */
  status: InvoiceStatus;
  /** Live or test: a test invoice is paid on test networks. */
  environment: PaymentsEnvironment | null;
  /** Currency. */
  currency: PaymentsCurrency;
  /** Total to pay, as a decimal. */
  total: string | number;
  /** Total in minor units (cents). */
  totalMinor: string | null;
  /** The lines. */
  lineItems: CheckoutLine[];
  /** Language of the page and of the documents still to be issued. */
  locale: InvoiceLocale | null;
  /** When it stops being payable. */
  dueAt: string | null;
  /** Where to send the buyer after paying (http(s) only). */
  successUrl: string | null;
  /** Where to send a buyer who gives up (http(s) only). */
  cancelUrl: string | null;
  /** Base units of the quoted asset received so far: an underpaid invoice asks for the rest. */
  amountPaid: string | null;
  /**
   * Whether the rest of an underpaid invoice can be quoted now ({@link CheckoutQuote.amountDue}): something is left, it
   * is not past the due date, and its method is offered. While it is not, `methods` is empty, and the seller can change
   * that. `false` for an invoice in any other state.
   */
  restPayable: boolean;
  /** The seller closed the invoice before its due date, with part of its payment received. */
  closed?: boolean;
  /**
   * The wallet that paid an underpaid invoice first, the only one that pays the rest: an address, or a CAIP-10 account.
   * `null` for an invoice in any other state.
   */
  originWallet: string | null;
  /**
   * Why a payment waits for, or was flagged to, the seller ({@link CheckoutReview}); `null` when none does.
   */
  review: CheckoutReview | null;
  /** What was refunded, in minor units (cents) of the invoice currency. */
  refundedTotalMinor: string | null;
  /** When the invoice was paid; `null` until then, and absent from an engine that does not send it yet. */
  paidAt?: string | null;
  /**
   * Every transfer credited to the invoice, oldest first ({@link CheckoutPayment}): an invoice paid in parts has
   * several, and the replacement of a corrected paid invoice lists the transfers of the invoice it replaced. Empty until
   * something is credited. Quasar versions before November 13, 2026 leave it out: such a page names only the
   * transaction it handed over itself.
   */
  payments?: CheckoutPayment[];
  /**
   * Payments of the invoice handed over and still on their way, whoever handed them over: tracked transactions
   * settlement has not verified or rejected yet (recorded within the last 25 minutes: Quasar stops counting a stuck
   * one), gasless relays still sending (within 35 minutes), and claims of this invoice on a transaction another invoice
   * handed over first that Quasar has not decided yet (within 25 minutes). Quasar versions before the payment grace
   * (October 2026) leave it out.
   */
  pendingPayments?: number;
  /**
   * Every key the page may know a failed payment by, latest first: the `txKey` of a rejected transaction, the hash the
   * checkout handed over when a sped-up transaction replaced it, and the `userOpHash` of a gasless relay. Left out like
   * `pendingPayments`; read {@link CheckoutInvoice.rejectedPayments} for why they failed.
   */
  rejectedTxKeys?: string[];
  /**
   * The payments that failed, latest first (at most 10), with the reason and whether the buyer may pay again. Quasar
   * versions before October 28, 2026 leave it out.
   */
  rejectedPayments?: CheckoutRejectedPayment[];
  /**
   * While the invoice is payable and a payment Quasar learned of before `dueAt` is on its way: until when the invoice
   * waits for it (`dueAt` plus 30 minutes), so the page can say that the payment was sent in time. `null` otherwise;
   * left out like `rejectedPayments`.
   */
  paymentCountsUntil?: string | null;
  /**
   * Payments of the invoice that may still arrive, with no time limit: tracked transactions neither confirmed nor
   * rejected for good (also one stuck past the 25 minutes `pendingPayments` counts, and one whose tracker lost sight of
   * it, `not_found`, `timeout` or `replaced`, which Quasar reads again for 24 hours), gasless relays still sending, and
   * claims of this invoice on a transaction another invoice handed over first that Quasar has not decided yet. While it
   * is above `0` the page offers no plain second payment and never says that nothing was charged. Quasar versions
   * before October 29, 2026 leave it out.
   */
  unresolvedPayments?: number;
  /**
   * Coin that reached the invoice's own address inside a contract's call, which Quasar cannot confirm (an exchange's
   * batch withdrawal, a Safe), the latest first: the money arrived and the merchant checks it. The store says so with
   * `payment_unconfirmed` and `reason` `payment_unverified`, offers no payment and never says that nothing was charged.
   * Quasar before November 22, 2026 leaves it out. Dust, coin under 1% of what the quote asks for, is not listed: it
   * does not change the invoice, and the page shows the invoice as it would without it (Quasar before December 9, 2026
   * listed it, and the page then offered no payment).
   */
  unverifiedArrivals?: CheckoutUnverifiedArrival[];
  /**
   * Every key (`txKey`, hash, the hash a sped-up transaction replaced, a relay's `userOpHash`) of the payments that
   * count as sent in time: Quasar learned of them before `dueAt` (all of them when the invoice has none); at most the
   * latest 20 transactions and 10 relays. Match the page's own keys against it instead of the browser clock. Left out
   * like `unresolvedPayments`.
   */
  onTimeTxKeys?: string[];
  /**
   * The invoice that replaced this one after the seller corrected it: its number, its status and, while it can be paid,
   * its checkout token. The status is `processing` from the moment Quasar knows of a payment on its way; Quasar versions
   * before December 31, 2026 leave it out. Once the new invoice is paid, tell a buyer who opens the link of the old one
   * so, rather than ask whether they paid this one.
   */
  replacedBy: { number: string | null; status?: InvoiceStatus; checkoutToken: string | null } | null;
}

/**
 * Why a payment of a `needs_review` (or flagged) invoice waits for the seller, as {@link CheckoutInvoice.review} says
 * it. The money is already in the seller's wallet: the status does not mean that TUWA has it.
 *
 * - `screening`: the sender did not pass the seller's AML check after paying; no details reach the buyer.
 * - `late`: it arrived after the invoice expired or was cancelled; the seller accepts or returns it.
 * - `overpaid`: more arrived than the invoice asks for, and the seller looks at it.
 * - `quote_expired`: it arrived after its locked quote expired, in an asset whose price moved; the seller accepts or
 *   returns it.
 * - `unverified_arrival`: a contract sent the coin to the invoice's own address inside its own call (an exchange
 *   withdrawal, a Safe, a smart account), which Quasar cannot confirm by itself; the seller checks it and credits it.
 *
 * A transfer Quasar could tie to no invoice never puts the invoice under review: it is a rejected payment with
 * `unmatched` ({@link CheckoutRejectedPayment.unmatched}), which the seller returns to the wallet that sent it.
 */
export type CheckoutReview = { reason: 'screening' | 'late' | 'overpaid' | 'quote_expired' | 'unverified_arrival' };

/** A transfer credited to the invoice, as the checkout lists it ({@link CheckoutInvoice.payments}). */
export interface CheckoutPayment {
  /** The transaction: its hash, or its Solana signature. */
  txKey: string;
  /**
   * The hash under which the checkout handed the transaction of the payment over to Quasar, when this one replaced it
   * (sped up in the wallet). Quasar versions
   * before November 26, 2026 leave it out.
   */
  original?: string;
  /** CAIP-2 chain of the transfer; `null` when the record of the payment names none. */
  chainId: string | null;
  /** What it credited to the invoice, in base units of the token. */
  amount: string;
  /** The token it was paid in; `null` when the merchant no longer has that payment method. */
  symbol: string | null;
  /** The decimals of that token; `null` like `symbol`. */
  decimals: number | null;
  /** The address that sent it (the first one, when a Solana transfer names several); `null` when none is on record. */
  from: string | null;
  /** When the network included it (ISO), or when Quasar verified it if the network named no time. */
  at: string;
}

/** A payment of the invoice that failed, as the checkout lists it ({@link CheckoutInvoice.rejectedPayments}). */
export interface CheckoutRejectedPayment {
  /** The transaction's `txKey`, or the `userOpHash` of a gasless relay that failed before it had a transaction. */
  txKey: string;
  /**
   * Why: `reverted`, `cancelled`, `expired` (a Solana blockhash), `no_matching_transfer` (a wrong amount, asset or
   * recipient), `tx_already_used` (the transaction pays another invoice of the merchant: the one the wallet that sent
   * it confirmed, or whose mark it carries, also when this invoice's page handed it over first or claimed it; with
   * `unmatched`, it is an unmatched transfer at another invoice, refunded only, and it pays none),
   * `reference_missing` (a Solana Pay transfer without the invoice's reference whose amount alone does not tie it to
   * the invoice: some wallets drop the reference; with `unmatched` it is an unmatched transfer on this invoice, for a
   * refund), `too_early`, `not_found` (the network never returned the transaction), `timeout` (no receipt in time),
   * `replaced`, `payer_mismatch` (a transfer from another wallet to an invoice paid or under review already; one to a
   * payable invoice is an unmatched transfer, refunded only: {@link CheckoutReview}), `payer_unconfirmed` (the same
   * from a wallet that never confirmed the invoice: it pays no invoice; final; a refund only when `unmatched`, a
   * transfer credited to another invoice is `tx_already_used`), `native_from_contract_unverifiable`,
   * `invoice_not_payable` (a transfer to an invoice paid, under review or refunded already), `below_minimum` (worth
   * less than one minor unit of the invoice currency), `too_many_transfers` (10 unmatched transfers are on the invoice
   * already: past them each is only recorded), `too_many_parts` (it took 10 parts already) and `quote_changed` (a relay
   * landed after it was quoted another way), both with `unmatched`, `settlement_failed` (the network confirmed the
   * transaction, but Quasar has not recorded it yet: not final,
   * never a second payment, the buyer contacts the merchant; Quasar settles it again daily for 30 days after it learned
   * of it, while `rechecked`), `unresolved_after_24h` (no result seen on chain within 24 hours: only a transaction
   * Quasar read again after that day and the network does not have), a relay's reason (`user_operation_lost`…), or
   * `transaction_failed` when Quasar does not know.
   */
  reason: string;
  /**
   * Whether the transaction can never pay the invoice, so the buyer may pay again. When `false` (`not_found`,
   * `timeout`, `replaced`…) the money may still be on its way or already with the merchant: the buyer checks the wallet
   * before paying again. A final rejection may still have moved money: read `movedMoney`.
   */
  final: boolean;
  /** The relay operation the transaction came from, which the page knows when the relay answered `sending`. */
  userOpHash?: string;
  /** The transaction the checkout handed over, when this one replaced it (a payment sped up in the wallet). */
  original?: string;
  /**
   * What took the place of a `cancelled` payment: the transaction the wallet cancelled it with. Quasar versions before
   * November 26, 2026 leave it out.
   */
  replacedBy?: string;
  /**
   * `true` when the transaction succeeded on chain without paying the invoice (`no_matching_transfer`,
   * `reference_missing`, `too_early`, `tx_already_used`, `payer_mismatch`, `payer_unconfirmed`,
   * `native_from_contract_unverifiable`, `invoice_not_payable`), or Quasar has not recorded it yet
   * (`settlement_failed`): it may have moved money. Never say that it did not go through or that nothing was charged:
   * say that it does not pay the invoice (for `settlement_failed`: that Quasar has not recorded it yet; for
   * `payer_mismatch` and `payer_unconfirmed`: promise a refund only when `unmatched`), and whom to contact if money
   * left the wallet. Quasar versions before October 29, 2026 leave it out.
   */
  movedMoney?: true;
  /**
   * `true` while Quasar still reads the transaction again: a rejection for `not_found`, `timeout` or `replaced` of a
   * payment Quasar learned of within the last 24 hours that nothing has resolved since (a payment still unresolved
   * after the 24 hours is closed with the final reason `unresolved_after_24h`), or a `settlement_failed` one Quasar
   * still settles again daily (for 30 days after it learned of the payment; Quasar versions before the payer proof,
   * October 29, 2026, never mark it). Only then may the page promise that Quasar checks the payment again. Any other
   * reason that is not `final` (a relay operation lost, `transaction_failed`, a transfer from another wallet…) is never
   * read again: if money left the wallet, the buyer contacts the merchant with the transaction hash. Quasar versions
   * before October 29, 2026 leave it out.
   */
  rechecked?: true;
  /**
   * `true` when Quasar records the transfer as an unmatched transfer, which the merchant can refund to the wallet that
   * sent it: a `payer_mismatch` or `payer_unconfirmed` rejection (it does not change the invoice; while open, it stays
   * payable from the wallet that confirmed it), a `reference_missing` one (an unmatched transfer on this invoice; it
   * does not change the invoice), or a `tx_already_used` one whose transfer is an unmatched transfer at another
   * invoice of the merchant (`otherInvoice`; say that it is tied to another invoice, never that it pays one).
   */
  unmatched?: true;
  /** The invoice of the merchant the transaction is credited to or recorded on, when Quasar names it. */
  otherInvoice?: string;
}

/** Who is paid and on what terms, as the checkout shows it. */
export interface CheckoutMerchant {
  /** The name buyers know. */
  name: string;
  /** Website, as an http(s) link. */
  website: string | null;
  /** Where buyers ask for help. */
  supportEmail: string | null;
  /** Whether the merchant has a logo: read it from the `logo` route ({@link CheckoutState.logoUrl}). */
  logo: boolean;
  /** The seller as the invoice document names them. */
  seller: {
    legalName: string | null;
    tradingName: string | null;
    address: string | null;
    country: string | null;
    registrationNumber: string | null;
    taxId: string | null;
  } | null;
  /** The merchant's terms, refund policy and privacy notice (http(s) links only). */
  links: { terms: string | null; refundPolicy: string | null; privacy: string | null };
  /**
   * A page where buyers get the token to pay, shown when the wallet has too little: the one the seller set, or `null`.
   * Quasar Cloud links none, so it is always `null` there.
   */
  fundingUrl: string | null;
}

/**
 * A line the merchant asks the buyer to tick before paying, such as a request to start a service at once. The quote
 * records the tick in the invoice's ledger and the receipt email repeats the text.
 */
export interface CheckoutConsent {
  /** The merchant's words, up to 500 characters, shown as they are. */
  text: string;
  /** Whether the buyer cannot pay without ticking it: Quasar refuses the quote with `consent_required`. */
  required: boolean;
}

/** The look of the checkout the merchant chose. */
export interface CheckoutTheme {
  /** `system` follows the buyer's device. */
  mode: 'system' | 'light' | 'dark';
  /** Main button and selection color (`#rrggbb`); `null` for the default. */
  accentColor: string | null;
}

/** A payment method the invoice can be paid with. */
export interface CheckoutMethod {
  /** Method ID, for {@link CheckoutState.selectMethod}. */
  id: string;
  /** Its name. */
  name: string;
  /** Token symbol. */
  symbol: string;
  /** CAIP-2 chain (`eip155:8453`, `solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp`). */
  chainId: string;
  /** CAIP-19 asset. */
  assetId: string | null;
  /** Decimals of the token. */
  decimals: number;
  /** `auto` when the merchant may sponsor the gas, `off` otherwise. */
  gasless: string | null;
  /** Marked "Popular" by the merchant. */
  featured: boolean;
  /** How much more the method costs than the invoice total, in basis points (`150` is 1.5 %). */
  markupBps: number;
  /** How much less the method costs than the invoice total, in basis points. */
  discountBps: number;
  /**
   * When a payment with the method needs the paying wallet's confirmation of the invoice
   * ({@link CheckoutState.confirmPayer}): `before_quote` (an EVM method: before the price; the quote answers
   * `409 payer_proof_required` without it), `unless_relayed` (an EVM method the gasless relay may pay: the price comes
   * first, the relay's EIP-3009 authorization confirms the wallet, and a transfer or a paymaster payment of it needs
   * the confirmation first), `none` (Solana: the quote's reference ties the transfer to the invoice). Quasar versions
   * before October 29, 2026 leave it out: no confirmation.
   */
  payerProof?: PayerProofNeed;
  /**
   * Whether a quote of the method goes to an address of the invoice's own (ERC-5564): it needs no paying wallet, so the
   * page locks its price with none for a QR code that a phone wallet, or an exchange, pays (`quote.invoiceAddress`).
   * Quasar versions before invoice addresses leave it out.
   */
  ownAddress?: boolean;
}

/** When a payment with a method needs the paying wallet's confirmation ({@link CheckoutMethod.payerProof}). */
export type PayerProofNeed = 'before_quote' | 'unless_relayed' | 'none';

/**
 * How a wallet confirmed the invoice: `eoa` (an EIP-191 signature of Quasar's message, which counts on every EVM
 * network), `eip1271` and `eip6492` (a smart wallet's signature its contract accepted, deployed or not yet, which
 * counts on that network only), `authorization` (the EIP-3009 authorization of the invoice's gasless relay, signed by
 * the wallet's own key, which counts on every EVM network), `authorization_eip1271` (the same authorization signed by
 * a deployed smart wallet, which counts on that network only).
 */
export type PayerProofKind = 'eoa' | 'eip1271' | 'eip6492' | 'authorization' | 'authorization_eip1271';

/** A wallet that confirmed the invoice ({@link CheckoutView.payerProofs}). */
export interface CheckoutPayerProof {
  /** The wallet, as a CAIP-10 account on the network it confirmed on (the EVM address checksummed). */
  payer: string;
  /** How it confirmed. */
  kind: PayerProofKind;
  /**
   * The CAIP-2 network it confirmed on: the only one where an `eip1271`, `eip6492` or `authorization_eip1271`
   * confirmation counts.
   */
  chainId: string;
  /** When. */
  confirmedAt: string;
}

/**
 * What `POST payer-proof/message` answers: the exact EIP-4361 (Sign-In with Ethereum) message the wallet signs, for
 * free and without moving funds, to confirm that it pays this invoice. Quasar builds it from the page's site (its
 * `Origin`), the wallet, the invoice number, the seller and the total, the network, a nonce derived from the invoice and
 * the wallet, the moment of the request (`Issued At`) and the invoice's due date (`Expiration Time`). Have it signed at
 * once, and send back the message that was signed: some wallets show no request for one written minutes ago.
 */
export interface PayerProofMessage {
  /** Always `payer_proof_message`. */
  object: 'payer_proof_message';
  /** The wallet, as a CAIP-10 account (the EVM address checksummed). */
  payer: string;
  /** `true` when the wallet confirmed this invoice already (on this network, for a smart wallet): nothing to sign. */
  proven: boolean;
  /** The message to sign as it is, with `personal_sign` (EIP-191). */
  message: string;
  /** The site the message names: the host of the page that asked. */
  domain: string;
  /** The CAIP-2 network of the wallet. */
  chainId: string;
  /** The nonce of the message. */
  nonce: string;
  /** When the message was asked for (`Issued At`). */
  issuedAt: string;
  /** The invoice's due date (`Expiration Time`), `null` without one. */
  expiresAt: string | null;
}

/** What `POST payer-proof` answers: the wallet's confirmation of the invoice, as Quasar recorded it. */
export interface PayerProofConfirmation {
  /** Always `payer_proof`. */
  object: 'payer_proof';
  /** The wallet, as a CAIP-10 account. */
  payer: string;
  /** Always `true`. */
  proven: true;
  /** How it confirmed. */
  kind: PayerProofKind;
  /** The CAIP-2 network it confirmed on. */
  chainId: string;
  /** When. */
  confirmedAt: string;
}

/** What a wallet needs to pay a locked quote: the exact amount in base units, never rounded again. */
export type PaymentInstructions =
  | {
      /** An EVM chain. */
      family: 'eip155';
      /** EVM chain ID. */
      chainId: number;
      /** The merchant's wallet. */
      to: string;
      /** The token contract, or `native`. */
      token: string;
      /** Amount to send, in base units. */
      amount: string;
      /** Decimals of the token. */
      decimals: number;
      /** Token symbol. */
      symbol: string;
    }
  | {
      /** Solana. */
      family: 'solana';
      /** CAIP-2 chain ID. */
      chainId: string;
      /** The merchant's wallet. */
      to: string;
      /** The mint, or `native` for SOL. */
      token: string;
      /** Amount to send, in base units. */
      amount: string;
      /** Decimals of the token. */
      decimals: number;
      /** Token symbol. */
      symbol: string;
      /** The Solana Pay reference key of the quote: the transfer must carry it. */
      reference: string;
      /** A Solana Pay transfer request, for a QR code a mobile wallet scans. */
      solanaPayUrl: string;
    };

/** EIP-712 typed data of an EIP-3009 transfer authorization, ready for `eth_signTypedData_v4`. */
export interface TransferAuthorizationTypedData {
  /** The token's EIP-712 domain. */
  domain: Record<string, unknown>;
  /** The types, with `EIP712Domain`. */
  types: Record<string, { name: string; type: string }[]>;
  /** `TransferWithAuthorization`. */
  primaryType: string;
  /** The authorization: from the payer to the merchant, the quoted amount, a validity window and a nonce. */
  message: Record<string, string>;
}

/**
 * What the merchant sponsors for a quote: `relay`, an EIP-3009 authorization any wallet signs (the page sends the
 * transfer from a one-time account, or Quasar sends it), and `paymaster`, the calls a smart wallet sends with the
 * checkout's ERC-7677 paymaster (`paymasterUrl` of the store).
 */
export interface GaslessOffer {
  /**
   * Sign `typedData` and pass the signature to {@link CheckoutState.relayFromPage} (the page sends the call Quasar
   * answers) or {@link CheckoutState.relay} (Quasar sends it).
   */
  relay?: { typedData: TransferAuthorizationTypedData };
  /** Send these calls with `wallet_sendCalls` and the `paymasterService` capability set to the paymaster URL. */
  paymaster?: { calls: { to: string; value: string; data: string }[] };
}

/** A locked quote: the price for this payer, valid until `expiresAt`. */
export interface CheckoutQuote {
  /** Always `checkout_quote`. */
  object: 'checkout_quote';
  /** The payment method. */
  methodId: string;
  /** CAIP-10 account the quote was locked to; `null` for a Solana Pay QR quote. */
  payer: string | null;
  /** Token amount the whole invoice costs at the quoted rate, in base units. */
  cryptoAmountExpected: string;
  /**
   * Token amount that must still arrive, in base units: {@link CheckoutQuote.cryptoAmountExpected}, or on an underpaid
   * invoice what is left of it after what arrived, at the same rate.
   */
  amountDue: string;
  /** Token amount the buyer sends: {@link CheckoutQuote.amountDue} grossed up for a transfer fee, in base units. */
  amountToSend: string;
  /**
   * On the quote of a rest in an asset that moves against the invoice currency: until when its rate holds. The quote may
   * run longer; a payment after this time waits for the merchant to accept or refund it (`review.reason`
   * `quote_expired`). `null` otherwise.
   */
  rateHeldUntil: string | null;
  /** The token's transfer fee, when it takes one. */
  transferFee: { bps: number; maxFee: string | null; source: 'contract' | 'method' } | null;
  /** Decimals of the token. */
  decimals: number;
  /** Token symbol. */
  symbol: string;
  /** When it was locked. The rest of an underpaid invoice keeps the time of its first price, whose rate it takes. */
  lockedAt: string | null;
  /**
   * Quasar's clock when it gave this answer, by which a page can tell how far the clock of its machine is off
   * (`clockSkewMs` of the store); older engines leave it out.
   */
  answeredAt?: string | null;
  /** When it expires; ask for a new quote after that. */
  expiresAt: string | null;
  /** The Solana Pay reference key. */
  reference: string | null;
  /** Price rounds used, as evidence. */
  rates: unknown;
  /** Markup of the method in basis points. */
  markupBps: number;
  /** Discount of the method in basis points. */
  discountBps: number;
  /** What the wallet sends. */
  instructions: PaymentInstructions;
  /** What the merchant sponsors, or `null`: the buyer pays the gas. */
  gasless: GaslessOffer | null;
  /**
   * The payout record of the receiving address with its wallet's signature, which the checkout store checks before
   * the address is shown (`payeeCheck` of the store); `null` when Quasar has none (it quotes no such method). Engines
   * older than payout records leave it out.
   */
  payee?: CheckoutPayee | null;
  /**
   * An invoice's own address (ERC-5564): the payout wallet's signed meta-address record and the one-time key the address
   * of the instructions comes from, which the checkout store checks before the address is shown (`payeeCheck`); `payee`
   * is `null` then. `null` for a quote to the method's wallet, and once the invoice is closed (paid, refunded, expired or
   * cancelled), as a page shows no address to pay then; engines older than invoice addresses leave it out.
   */
  invoiceAddress?: CheckoutInvoiceAddress | null;
  /**
   * Whether the quoted wallet confirmed the invoice ({@link CheckoutState.confirmPayer}): `required` on an EVM method,
   * `proven` once it did (`kind` says how). An EVM quote without the confirmation exists only for a method the gasless
   * relay may pay: a transfer or a paymaster payment from that wallet needs the confirmation first, or Quasar credits it
   * to no invoice and the merchant returns it. Quasar versions before October 29, 2026 leave it out.
   */
  payerProof?: { required: boolean; proven: boolean; kind: PayerProofKind | null };
}

/** What the checkout token opens, as {@link CheckoutState.checkout} holds it. */
export interface CheckoutView {
  /** Always `checkout`. */
  object: 'checkout';
  /** Who is paid and on what terms. */
  merchant: CheckoutMerchant;
  /** The look the merchant chose. */
  theme: CheckoutTheme;
  /** The invoice. */
  invoice: CheckoutInvoice;
  /**
   * Whether the page collects the buyer: `collect` is `off`, `email` or `full`; `required` while the invoice document
   * waits for them; `companyInvoice` when the page may offer an invoice for a company.
   */
  buyer: { collect: 'off' | 'email' | 'full'; required: boolean; companyInvoice: boolean };
  /** The line the buyer ticks before paying; `null` when the merchant asks none. */
  consent: CheckoutConsent | null;
  /**
   * `true` when the merchant checks paying wallets before payment: in Quasar Cloud always, on a self-hosted node while
   * the AML mode of the app is `block` or `flag`. The checkout says so to the buyer only then.
   */
  amlScreening: boolean;
  /**
   * The methods that take this invoice. Empty when no new payment can start now, for example while the seller takes
   * none: an interface of your own then says that the invoice cannot be paid now, instead of showing an empty choice. A
   * buyer who may have paid already still gets the method of their price.
   */
  methods: CheckoutMethod[];
  /**
   * The wallets that confirmed this invoice ({@link CheckoutState.confirmPayer}), oldest first: a page reopened with
   * one of them asks for no new signature. Quasar versions before October 29, 2026 leave it out.
   */
  payerProofs?: CheckoutPayerProof[];
  /** How long a quote holds once locked, in seconds (never past the invoice deadline). */
  quoteTtlSeconds: number;
  /** The locked quote, if any. */
  quote: CheckoutQuote | null;
}

/**
 * The calls a checkout store makes, one per checkout route. {@link createCheckoutStore} makes them over HTTP; pass
 * your own as `api` to drive the store without a network, as tests and the TUWA docs Playground do. A call rejects with
 * a `QuasarSDKError` that carries the Payments `code` when Quasar refuses it.
 */
export interface CheckoutApi {
  /** Reads the checkout (`GET`). */
  view: () => Promise<CheckoutView>;
  /** Locks a quote for a method and, when connected, the payer, with the buyer's consent when given (`POST quote`). */
  quote: (body: { methodId: string; payer?: string; consentGiven?: boolean }) => Promise<CheckoutQuote>;
  /**
   * The message the wallet signs to confirm the invoice (`POST payer-proof/message`). Optional for an `api` written
   * before payer proofs: without it and {@link CheckoutApi.payerProof}, {@link CheckoutState.confirmPayer} fails.
   */
  payerProofMessage?: (body: { payer: string }) => Promise<PayerProofMessage>;
  /** Sends the signed message, which Quasar checks and records (`POST payer-proof`). Optional like `payerProofMessage`. */
  payerProof?: (body: { payer: string; message: string; signature: string }) => Promise<PayerProofConfirmation>;
  /** Sends the buyer details (`POST buyer`) and answers with the checkout. */
  buyer: (body: { buyer: Omit<Buyer, 'externalId'>; company?: boolean }) => Promise<CheckoutView>;
  /** Sets the language of the page and the documents still to be issued (`POST locale`). */
  locale: (locale: InvoiceLocale) => Promise<{ locale: InvoiceLocale }>;
  /** Hands over the transaction the wallet sent (`POST submit`). */
  submit: (body: {
    txKey: string;
    from?: string;
    connectorType?: string;
    methodId?: string;
    replaces?: string;
  }) => Promise<{ txKey: string; status: string }>;
  /** Relays the signed EIP-3009 authorization (`POST relay`). */
  relay: (signature: string) => Promise<{ status: 'submitted' | 'sending'; userOpHash?: string; txHash?: string }>;
  /**
   * Takes the signed EIP-3009 authorization for the page to send (`POST relay/authorize`): the one call the page's
   * one-time account may make, on its chain.
   */
  authorizeRelay: (signature: string) => Promise<RelayAuthorized>;
  /** The URL of a route that is read without the store: `receipt`, `logo`, `paymaster`, `events`. */
  url: (route: string) => string;
}

/** The answer of `POST relay/authorize`: the call the page's one-time account makes, and nothing else. */
export interface RelayAuthorized {
  /** Always `authorized`. */
  status: 'authorized';
  /** The chain of the call, CAIP-2 (`eip155:8453`). */
  chainId: string;
  /** `transferWithAuthorization` of the token with the payer's signature. */
  call: {
    /** The token's contract. */
    to: string;
    /** The call data. */
    data: string;
  };
}

/** One `status` event of the checkout's event stream. */
export interface CheckoutStatusEvent {
  /** State of the invoice. */
  status: InvoiceStatus;
  /** Number of ledger steps so far. */
  ledgerSeq: number;
  /** The payment transaction, once there is one. */
  txHash: string | null;
  /** Amount received, in base units. */
  amountPaid: string | null;
  /** When the locked quote expires. */
  quoteExpiresAt: string | null;
  /**
   * Payments handed over and still on their way, as {@link CheckoutInvoice.pendingPayments}. Quasar keeps the stream of an
   * `expired` or `cancelled` invoice open while it is above `0`.
   */
  pendingPayments?: number;
  /** The keys of the payments that failed, latest first, as {@link CheckoutInvoice.rejectedTxKeys}. */
  rejectedTxKeys?: string[];
  /** The payments that failed and why, latest first, as {@link CheckoutInvoice.rejectedPayments}. */
  rejectedPayments?: CheckoutRejectedPayment[];
  /** Until when a payment sent before the due date counts, as {@link CheckoutInvoice.paymentCountsUntil}. */
  paymentCountsUntil?: string | null;
  /** Payments that may still arrive, with no time limit, as {@link CheckoutInvoice.unresolvedPayments}. */
  unresolvedPayments?: number;
  /** As {@link CheckoutInvoice.unverifiedArrivals}. */
  unverifiedArrivals?: CheckoutUnverifiedArrival[];
  /** The keys of the payments that count as sent in time, as {@link CheckoutInvoice.onTimeTxKeys}. */
  onTimeTxKeys?: string[];
}

/** Coin that reached an invoice's own address inside a contract's call, which Quasar cannot confirm. */
export interface CheckoutUnverifiedArrival {
  /** The network, CAIP-2. */
  chainId: string;
  /** What arrived, in base units of the coin, when Quasar could tell. */
  amount: string | null;
  /** The block it arrived in. */
  blockNumber: string;
  /** When Quasar recorded it (ISO 8601). */
  at: string;
}
