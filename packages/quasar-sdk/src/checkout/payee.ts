/**
 * @file The payee of a quote: the merchant's receiving address, checked in the buyer's browser before the page shows
 * it or asks a wallet for anything. Every place the address appears (the instructions, the EIP-3009 authorization of a
 * gasless payment, the calls of a paymaster payment, the Solana Pay link) must name one address; the merchant's
 * pinned addresses, when given, must include it; and the payout record Quasar sends (`payee`) must be signed by that
 * address's own wallet. A signature alone does not stop a swap made in Quasar's database (an attacker's wallet signs
 * its own record): the pinned addresses do.
 *
 * An invoice may have an address of its own (ERC-5564, `quote.invoiceAddress`): the page derives it from the payout
 * wallet's signed meta-address record and the address's one-time key, and shows it only when the two agree; the pinned
 * addresses then name the payout wallet that signed the record, since the address itself is new for every invoice.
 */

import type { CheckoutQuote, TransferAuthorizationTypedData } from './types';

/**
 * A receiving wallet's signed word that it takes the payments of a Quasar app on the networks it names. Every field is
 * in one canonical form: the signature covers the text made of them ({@link payoutRecordText}).
 */
export interface PayoutRecord {
  /** Format version: 1. */
  version: 1;
  /** What the record names: `address`, the one wallet that receives the payments. */
  type: 'address';
  /** The Quasar app whose payments it receives. */
  app: string;
  /** The networks it receives on: CAIP-2, of one family, sorted and without repeats. */
  chains: string[];
  /** The wallet: an EVM address in its checksum form (EIP-55), or a Solana address. */
  address: string;
  /** When the record was made: ISO 8601 in UTC with milliseconds. */
  issuedAt: string;
}

/**
 * A payout wallet's meta-address record (version 2): the keys of the wallet receive the payments of a Quasar app at an
 * address of their own for each invoice (ERC-5564). Every field is in one canonical form: the signature covers the text
 * made of them ({@link metaAddressRecordText}).
 */
export interface MetaAddressRecord {
  /** Format version: 2. */
  version: 2;
  /** What the record names: `meta-address`, the keys of the addresses of the invoices. */
  type: 'meta-address';
  /** The Quasar app whose invoices get the addresses. */
  app: string;
  /** The EVM networks the addresses take payments on: CAIP-2, sorted and without repeats. */
  chains: string[];
  /** The payout wallet that made the keys and signed the record: an ordinary wallet (EOA), in its checksum form. */
  address: string;
  /** The ERC-5564 meta-address: `st:eth:0x`, then the spending and the viewing public key, compressed. */
  metaAddress: string;
  /** The host the keys were made on. */
  keyDomain: string;
  /** The app the keys were made for. */
  keyAppId: string;
  /** When the record was made: ISO 8601 in UTC with milliseconds. */
  issuedAt: string;
}

/**
 * An invoice's own address in a quote (`quote.invoiceAddress`): the payout wallet's signed meta-address record and the
 * one-time key the address comes from, with which the page derives the address before it shows it.
 */
export interface CheckoutInvoiceAddress {
  /** The record. */
  record: MetaAddressRecord;
  /** Of {@link metaAddressRecordText}: EIP-191 `personal_sign` by `record.address`, an ordinary wallet. */
  signature: string;
  /** The invoice's index under its keys, in decimal. */
  index: string;
  /**
   * The one-time private key `r` of the address (`0x` hex): with the meta-address it gives the address. It shows only
   * that the address comes from the meta-address; it opens nothing.
   */
  ephemeralPrivateKey: string;
}

/** The payout record of a quote's receiving address with its wallet's signature, as Quasar sends it (`quote.payee`). */
export interface CheckoutPayee {
  /** The record. */
  record: PayoutRecord;
  /** Of {@link payoutRecordText}: hex (EIP-191 `personal_sign`) on EVM, base58 (Ed25519) on Solana. */
  signature: string;
}

/**
 * Checks the signature of a payout record by its own address: the chain adapters of `@tuwaio/nova-payments` do it on
 * EVM (an EOA by recovery, a smart wallet through its contract on `chainId`, ERC-1271 or ERC-6492) and on Solana
 * (Ed25519).
 *
 * @param params - The record, its signature and the network (CAIP-2) of the quote.
 * @returns Whether the signature is the record's address's, or `null` when this page cannot check signatures of the
 *   network's family (no chain adapter for it): the record is matched, its signature not checked (`signed: false`).
 */
export type PayeeVerifier = (params: {
  record: PayoutRecord;
  signature: string;
  chainId: string;
}) => Promise<boolean | null>;

/**
 * Checks an invoice's own address: that `address` comes from the record's meta-address and the one-time key, and that
 * the record's signature is its payout wallet's, an ordinary wallet's. The checkout of `@tuwaio/nova-payments` does it in
 * the page, with or without a chain adapter.
 *
 * @param params - The invoice's address of the quote, the address of its instructions and the network (CAIP-2).
 * @returns Whether both hold, or `null` when this page cannot check them: `checkQuotePayee` refuses an unverified
 *   invoice address (`payee_unverified`).
 */
export type InvoiceAddressVerifier = (params: {
  invoiceAddress: CheckoutInvoiceAddress;
  address: string;
  chainId: string;
}) => Promise<boolean | null>;

/** How a checkout store checks the payee of each quote (`payee` of `createCheckoutStore`). */
export interface PayeeOptions {
  /** Checks the signature of the payout record. Without it the signature is not checked (`signed: false`). */
  verify?: PayeeVerifier;
  /**
   * Checks an invoice's own address against its meta-address record. Required whenever `quote.invoiceAddress` is
   * present: without a positive cryptographic verification, `checkQuotePayee` fails closed (`payee_unverified`).
   */
  verifyInvoiceAddress?: InvoiceAddressVerifier;
  /**
   * The merchant's own receiving addresses, from their integration rather than from Quasar: a quote paid to any other
   * address is refused, whatever Quasar's database says. For an invoice's own address, the payout wallet that signed
   * its meta-address record must be among them. EVM addresses in any letter case.
   */
  addresses?: readonly string[];
  /**
   * When given, the payout or meta-address record's `app` must equal this app ID, preventing a signed record of one
   * app from being replayed on another.
   */
  app?: string;
}

/**
 * Why a quote's payee was refused: `payee_unsigned` (Quasar has no payout record of the address), `payee_mismatch`
 * (the places of the address disagree, or the record names another address or network), `payee_not_pinned` (the
 * address is not among the merchant's pinned addresses) or `payee_unverified` (the record's signature is not its
 * address's, or could not be checked).
 */
export type PayeeRefusal = 'payee_unsigned' | 'payee_mismatch' | 'payee_not_pinned' | 'payee_unverified';

/** What the check of a quote's payee found ({@link checkQuotePayee}). */
export type PayeeCheckResult =
  | {
      status: 'verified';
      /**
       * Whether the record's signature was checked: `false` without a verifier, or for an engine that sends no
       * payout record (before payout records); the places of the address and the pinned addresses are checked anyway.
       */
      signed: boolean;
    }
  | { status: 'refused'; reason: PayeeRefusal };

/**
 * The check of a quote's payee as a checkout store keeps it (`payeeCheck`): the quote it is about, `checking` until
 * the check ends, then what it found.
 */
export type PayeeCheck = { quote: CheckoutQuote } & ({ status: 'checking' } | PayeeCheckResult);

/** The key of the merchant's pinned payout addresses in the fragment of a payment link (`#payout=<address>,<address>`). */
export const PAYOUT_LINK_KEY = 'payout';

/**
 * A payment link with the merchant's pinned payout addresses in its fragment (`#payout=`). Browsers send no fragment to
 * a server, so the addresses go from the merchant's integration to the payment page without passing through Quasar;
 * the page passes them to the checkout (`payoutAddresses` of `PaymentCheckout` in `@tuwaio/nova-payments`), which
 * refuses a payment to any other address.
 *
 * @param payUrl - The payment link, as Quasar returned it.
 * @param addresses - The merchant's own receiving addresses; none leaves the link as it is.
 * @returns The link with the addresses in its fragment.
 */
export function withPayoutAddresses(payUrl: string, addresses: readonly string[]): string {
  if (addresses.length === 0) return payUrl;
  const at = payUrl.indexOf('#');
  const base = at === -1 ? payUrl : payUrl.slice(0, at);
  const params = new URLSearchParams(at === -1 ? '' : payUrl.slice(at + 1));
  // Remove any pre-existing payout entries instead of appending so an earlier fragment entry cannot override the pins
  params.delete(PAYOUT_LINK_KEY);
  const rest = params.toString();
  const pins = `${PAYOUT_LINK_KEY}=${addresses.map((address) => encodeURIComponent(address)).join(',')}`;
  return `${base}#${rest ? `${rest}&${pins}` : pins}`;
}

/** What a link whose entries disagree pins: a word that is no address of any network, so every price is refused. */
const CONFLICTING_PINS = 'conflicting';

/**
 * The merchant's pinned payout addresses in the fragment of a payment link ({@link withPayoutAddresses}).
 *
 * @param hashOrUrl - The fragment (`location.hash`, with or without `#`) or the whole link.
 * @returns The addresses, or `undefined` when the link pins none. When the link has several `payout` entries that
 *   disagree, nobody can tell which one is the merchant's: the only entry returned is no address, and a checkout given
 *   it refuses every price (`payee_not_pinned`).
 */
export function payoutAddressesOf(hashOrUrl: string): string[] | undefined {
  const at = hashOrUrl.indexOf('#');
  // Without a '#' fragment, a full URL, path, or query string carries no fragment pins: never parse query parameters
  // such as '?x=1&payout=...' as fragment payout pins.
  if (
    at === -1 &&
    (/^[a-zA-Z][a-zA-Z\d+.-]*:/.test(hashOrUrl) || hashOrUrl.startsWith('/') || hashOrUrl.startsWith('?'))
  ) {
    return undefined;
  }
  const fragment = at === -1 ? hashOrUrl : hashOrUrl.slice(at + 1);
  const values = new URLSearchParams(fragment).getAll(PAYOUT_LINK_KEY);
  if (values.length === 0) return undefined;
  const parsed = values.map((value) =>
    value
      .split(',')
      .map((address) => address.trim())
      .filter(Boolean),
  );
  if (parsed.length > 1) {
    // Neither the first entry nor no pins: whoever added an entry to the link would choose who is paid. No error either:
    // a page reads its link while it renders
    const canonicalOf = (list: string[]) =>
      list.map((address) => (EVM_ADDRESS.test(address) ? address.toLowerCase() : address)).join(',');
    const expected = canonicalOf(parsed[0]);
    if (parsed.some((list) => canonicalOf(list) !== expected)) {
      return [CONFLICTING_PINS];
    }
  }
  return parsed[0].length ? parsed[0] : undefined;
}

/** The first line of the signed text. */
const PAYOUT_RECORD_TITLE = 'Quasar payout address';

/**
 * The text a wallet signs for a payout record, made of the record's fields line by line: the same text Quasar builds
 * (`payoutRecordText` of `@tuwaio/shared/payments`), so a record anyone holds is checked against what was signed.
 *
 * @param record - The record.
 * @returns The text.
 */
export function payoutRecordText(record: PayoutRecord): string {
  return [
    PAYOUT_RECORD_TITLE,
    '',
    'This wallet receives the payments of a Quasar app on the networks below. Signing is free: it moves no funds and approves no transfer.',
    '',
    `Address: ${record.address}`,
    `Networks: ${record.chains.join(', ')}`,
    `App: ${record.app}`,
    `Issued At: ${record.issuedAt}`,
    `Record: ${record.type}, version ${record.version}`,
  ].join('\n');
}

/** The first line of the text a payout wallet signs for a meta-address record. */
const META_ADDRESS_RECORD_TITLE = 'Quasar invoice addresses';

/**
 * The text a payout wallet signs for a meta-address record (EIP-191 `personal_sign`), made of the record's fields line
 * by line: the same text Quasar builds (`metaAddressRecordText` of `@tuwaio/shared/payments`).
 *
 * @param record - The record.
 * @returns The text.
 */
export function metaAddressRecordText(record: MetaAddressRecord): string {
  return [
    META_ADDRESS_RECORD_TITLE,
    '',
    'The keys of this wallet receive the payments of a Quasar app, at an address of their own for each invoice. Signing is free: it moves no funds and approves no transfer.',
    '',
    `Wallet: ${record.address}`,
    `Meta-address: ${record.metaAddress}`,
    `Networks: ${record.chains.join(', ')}`,
    `App: ${record.app}`,
    `Keys made on: ${record.keyDomain}, app ${record.keyAppId}`,
    `Issued At: ${record.issuedAt}`,
    `Record: ${record.type}, version ${record.version}`,
  ].join('\n');
}

/** Whether two addresses of a family are one: EVM addresses without regard to case, Solana addresses exactly. */
const sameAddress = (evm: boolean, a: string, b: string) => (evm ? a.toLowerCase() === b.toLowerCase() : a === b);

/** 20-byte EVM address in hexadecimal form. */
const EVM_ADDRESS = /^0x[0-9a-fA-F]{40}$/;

/** 32-byte hexadecimal value (EIP-3009 nonce). */
const BYTES32_HEX = /^0x[0-9a-fA-F]{64}$/;

/** Unsigned base-10 integer string. */
const UINT_DECIMAL = /^\d+$/;

/** Maximum value of an unsigned 256-bit integer. */
const MAX_UINT256 = (1n << 256n) - 1n;

/** Exact EIP-712 domain field list emitted for EIP-3009 authorizations. */
const EIP712_DOMAIN_FIELDS = [
  { name: 'name', type: 'string' },
  { name: 'version', type: 'string' },
  { name: 'chainId', type: 'uint256' },
  { name: 'verifyingContract', type: 'address' },
] as const;

/** Exact EIP-712 primary type field list for EIP-3009 `TransferWithAuthorization`. */
const TRANSFER_WITH_AUTHORIZATION_FIELDS = [
  { name: 'from', type: 'address' },
  { name: 'to', type: 'address' },
  { name: 'value', type: 'uint256' },
  { name: 'validAfter', type: 'uint256' },
  { name: 'validBefore', type: 'uint256' },
  { name: 'nonce', type: 'bytes32' },
] as const;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const hasExactKeys = (value: Record<string, unknown>, keys: readonly string[]): boolean => {
  const actual = Object.keys(value);
  return actual.length === keys.length && keys.every((key) => Object.prototype.hasOwnProperty.call(value, key));
};

const matchesTypedFields = (value: unknown, expected: readonly { name: string; type: string }[]): boolean =>
  Array.isArray(value) &&
  value.length === expected.length &&
  expected.every((field, index) => {
    const entry = value[index];
    return (
      isRecord(entry) && hasExactKeys(entry, ['name', 'type']) && entry.name === field.name && entry.type === field.type
    );
  });

const parseUint256Decimal = (value: unknown): bigint | null => {
  if (typeof value !== 'string' || !UINT_DECIMAL.test(value)) return null;
  const parsed = BigInt(value);
  return parsed <= MAX_UINT256 ? parsed : null;
};

const parseChainId = (value: unknown): number | null => {
  if (typeof value === 'number') return Number.isSafeInteger(value) && value > 0 ? value : null;
  if (typeof value === 'string' && UINT_DECIMAL.test(value)) {
    const parsed = BigInt(value);
    return parsed > 0n && parsed <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(parsed) : null;
  }
  return null;
};

/** Expected bindings for validating an EIP-3009 `TransferWithAuthorization` typed-data payload. */
export interface TransferAuthorizationExpectation {
  /** Expected EVM chain ID in `domain.chainId`. */
  chainId?: number;
  /** Expected ERC-20 token contract address in `domain.verifyingContract`. */
  verifyingContract?: string;
  /** Expected payer address in `message.from`. */
  from?: string;
  /** Expected recipient address in `message.to`. */
  to?: string;
  /** Expected transfer amount in token base units in `message.value`. */
  value?: string;
}

/**
 * Checks that an EIP-712 payload is strictly a `TransferWithAuthorization` (EIP-3009) with the canonical
 * `EIP712Domain` and `TransferWithAuthorization` schemas, no extra types or fields, well-typed values, and exact
 * matches against every expected binding.
 *
 * A wallet signs the entire typed-data structure: checking only `message.to` allows substituting another primary type
 * (such as `Permit` with an ignored `to` field), altering the chain or token domain, or inflating the signed amount.
 *
 * @param typedData - The EIP-712 typed-data object to inspect.
 * @param expected - Optional bindings (chain ID, token contract, payer, recipient, base-unit amount) to require.
 * @returns `true` when the payload matches the strict schema and every provided binding; `false` otherwise.
 */
export function isValidTransferAuthorization(
  typedData: unknown,
  expected: TransferAuthorizationExpectation = {},
): typedData is TransferAuthorizationTypedData {
  if (!isRecord(typedData)) return false;
  if (typedData.primaryType !== 'TransferWithAuthorization') return false;

  const { types, domain, message } = typedData;
  if (!isRecord(types) || !hasExactKeys(types, ['EIP712Domain', 'TransferWithAuthorization'])) return false;
  if (!matchesTypedFields(types.EIP712Domain, EIP712_DOMAIN_FIELDS)) return false;
  if (!matchesTypedFields(types.TransferWithAuthorization, TRANSFER_WITH_AUTHORIZATION_FIELDS)) return false;

  if (!isRecord(domain) || !hasExactKeys(domain, ['name', 'version', 'chainId', 'verifyingContract'])) return false;
  if (typeof domain.name !== 'string' || domain.name.length === 0) return false;
  if (typeof domain.version !== 'string' || domain.version.length === 0) return false;
  const chainId = parseChainId(domain.chainId);
  if (chainId === null) return false;
  if (expected.chainId !== undefined && chainId !== expected.chainId) return false;
  if (typeof domain.verifyingContract !== 'string' || !EVM_ADDRESS.test(domain.verifyingContract)) return false;
  if (
    expected.verifyingContract !== undefined &&
    !sameAddress(true, domain.verifyingContract, expected.verifyingContract)
  ) {
    return false;
  }

  if (!isRecord(message) || !hasExactKeys(message, ['from', 'to', 'value', 'validAfter', 'validBefore', 'nonce'])) {
    return false;
  }
  if (typeof message.from !== 'string' || !EVM_ADDRESS.test(message.from)) return false;
  if (expected.from !== undefined && !sameAddress(true, message.from, expected.from)) return false;
  if (typeof message.to !== 'string' || !EVM_ADDRESS.test(message.to)) return false;
  if (expected.to !== undefined && !sameAddress(true, message.to, expected.to)) return false;

  const value = parseUint256Decimal(message.value);
  const validAfter = parseUint256Decimal(message.validAfter);
  const validBefore = parseUint256Decimal(message.validBefore);
  if (value === null || validAfter === null || validBefore === null || validBefore <= validAfter) return false;
  if (expected.value !== undefined) {
    const expectedValue = parseUint256Decimal(expected.value);
    if (expectedValue === null || value !== expectedValue) return false;
  }
  if (typeof message.nonce !== 'string' || !BYTES32_HEX.test(message.nonce)) return false;

  return true;
}

/** Extracts an EVM address from a bound quote payer (CAIP-10 or raw address); `undefined` if unbound, `null` if invalid. */
function evmAddressOfPayer(payer: string | null | undefined): string | null | undefined {
  if (payer === null || payer === undefined) return undefined;
  if (typeof payer !== 'string') return null;
  if (EVM_ADDRESS.test(payer)) return payer;
  if (payer.startsWith('eip155:')) {
    const parts = payer.split(':');
    return parts.length === 3 && EVM_ADDRESS.test(parts[2]) ? parts[2] : null;
  }
  return null;
}

/** The selector of ERC-20 `transfer(address,uint256)` followed by two 32-byte words. */
const ERC20_TRANSFER_CALLDATA = /^0xa9059cbb([0-9a-f]{24})([0-9a-f]{40})([0-9a-f]{64})$/;

/** Twelve zero bytes of ABI padding required ahead of a 20-byte address word. */
const ZERO_ADDRESS_PADDING = '0'.repeat(24);

/** Unsigned hex quantity (`0x…`) as serialized for ERC-7677 paymaster call values. */
const UINT_HEX = /^0x[0-9a-fA-F]+$/;

/** Plain unsigned decimal string without sign or exponent (Solana Pay `amount`). */
const UNSIGNED_DECIMAL = /^\d+(?:\.\d+)?$/;

const parseUint256Quantity = (value: unknown): bigint | null => {
  if (typeof value !== 'string') return null;
  if (!UINT_DECIMAL.test(value) && !UINT_HEX.test(value)) return null;
  const parsed = BigInt(value);
  return parsed <= MAX_UINT256 ? parsed : null;
};

const decimalToBaseUnits = (value: string, decimals: number): bigint | null => {
  if (!UNSIGNED_DECIMAL.test(value) || !Number.isSafeInteger(decimals) || decimals < 0 || decimals > 77) return null;
  const [whole, fraction = ''] = value.split('.');
  if (fraction.length > decimals) return null;
  return BigInt(whole + fraction.padEnd(decimals, '0'));
};

/**
 * The recipient of a paymaster call, after checking its target, selector, zero ABI padding, `value`, and transfer
 * amount against the quote's instructions; `null` if any field disagrees or is malformed.
 */
function callRecipient(call: unknown, token: string, expectedAmount: bigint): string | null {
  if (!isRecord(call) || typeof call.to !== 'string' || typeof call.data !== 'string') return null;
  const value = parseUint256Quantity(call.value);
  if (value === null) return null;
  const data = call.data.toLowerCase();
  if (token === 'native') {
    if (data !== '0x' && data !== '') return null;
    return value === expectedAmount && EVM_ADDRESS.test(call.to) ? call.to : null;
  }
  if (!sameAddress(true, call.to, token)) return null;
  // An ERC-20 transfer must not also attach native value
  if (value !== 0n) return null;
  const match = ERC20_TRANSFER_CALLDATA.exec(data);
  if (!match) return null;
  const [, padding, recipientHex, amountHex] = match;
  // Require strict zero upper-12-byte ABI padding on the encoded address word
  if (padding !== ZERO_ADDRESS_PADDING) return null;
  if (BigInt(`0x${amountHex}`) !== expectedAmount) return null;
  return `0x${recipientHex}`;
}

/**
 * The recipient of a Solana Pay transfer request (`solana:<recipient>?…`), after validating that `amount`,
 * `spl-token`, and `reference` each match the quote instructions with no duplicates.
 */
function solanaPayRecipient(
  url: string,
  expected: { token: string; amount: bigint; decimals: number; reference: string },
): string | null {
  if (typeof url !== 'string' || !url.startsWith('solana:') || url.includes('#')) return null;
  if (typeof expected.token !== 'string' || typeof expected.reference !== 'string') return null;
  const rest = url.slice('solana:'.length);
  const queryAt = rest.indexOf('?');
  if (queryAt === -1 || rest.indexOf('?', queryAt + 1) !== -1) return null;
  let recipient: string;
  try {
    recipient = decodeURIComponent(rest.slice(0, queryAt));
  } catch {
    return null;
  }
  const params = new URLSearchParams(rest.slice(queryAt + 1));
  const amounts = params.getAll('amount');
  if (amounts.length !== 1) return null;
  if (decimalToBaseUnits(amounts[0], expected.decimals) !== expected.amount) return null;

  const tokens = params.getAll('spl-token');
  if (expected.token === 'native') {
    if (tokens.length !== 0) return null;
  } else if (tokens.length !== 1 || tokens[0] !== expected.token) {
    return null;
  }

  const references = params.getAll('reference');
  if (!expected.reference || references.length !== 1 || references[0] !== expected.reference) return null;

  return recipient;
}

/** The places of a quote's receiving address other than its instructions, each read as an address. */
function otherPlaces(quote: CheckoutQuote, expectedAmount: bigint): (string | null)[] {
  const { instructions } = quote;
  if (instructions.family === 'solana') {
    return [
      solanaPayRecipient(instructions.solanaPayUrl, {
        token: instructions.token,
        amount: expectedAmount,
        decimals: instructions.decimals,
        reference: instructions.reference,
      }),
    ];
  }
  const places: (string | null)[] = [];
  const relay = quote.gasless?.relay;
  if (relay !== undefined) {
    const boundPayer = evmAddressOfPayer(quote.payer);
    if (
      instructions.token !== 'native' &&
      boundPayer !== null &&
      isValidTransferAuthorization(relay?.typedData, {
        chainId: instructions.chainId,
        verifyingContract: instructions.token,
        to: instructions.to,
        value: instructions.amount,
        from: boundPayer,
      })
    ) {
      places.push(relay.typedData.message.to);
    } else {
      places.push(null);
    }
  }
  const paymaster = quote.gasless?.paymaster;
  if (paymaster !== undefined) {
    // A sponsored quote executes exactly one transfer call: empty or extra calls could drop or duplicate a debit
    const calls = paymaster?.calls;
    if (!Array.isArray(calls) || calls.length !== 1) {
      places.push(null);
    } else {
      places.push(callRecipient(calls[0], instructions.token, expectedAmount));
    }
  }
  return places;
}

/**
 * Checks the payee of a quote before the page shows its address or asks a wallet for anything: every place of the
 * address names the address of the instructions (`payee_mismatch`), the merchant's pinned addresses include it
 * (`payee_not_pinned`), and the payout record covers its network and address and is signed by it (`verify`;
 * `payee_unverified`). A quote with `payee: null` has no record (`payee_unsigned`). A quote without the field comes
 * from an engine older than payout records: its places and the pinned addresses are still checked (`signed: false`).
 *
 * A quote to an invoice's own address (`invoiceAddress`) is checked against its meta-address record instead: an EVM
 * record of version 2 that names the quote's network (`payee_mismatch`), signed by a payout wallet among the pinned
 * addresses (`payee_not_pinned`), and an address that comes from the record's meta-address and the one-time key, with
 * the record's signature its wallet's (`verifyInvoiceAddress`; `payee_unverified`).
 *
 * @param quote - The quote.
 * @param options - The verifier of the signature and the pinned addresses.
 * @returns What the check found. A verifier that throws counts as `payee_unverified`; for `quote.payee`, a verifier
 *   that answers `null` leaves the signature unchecked (`signed: false`) while still enforcing `addresses` against
 *   `instructions.to`. For `quote.invoiceAddress`, a missing verifier or a `null` answer fails closed
 *   (`payee_unverified`).
 */
export async function checkQuotePayee(quote: CheckoutQuote, options: PayeeOptions = {}): Promise<PayeeCheckResult> {
  if (!isRecord(quote) || !isRecord(quote.instructions)) {
    return { status: 'refused', reason: 'payee_mismatch' };
  }
  const { instructions } = quote;
  const evm = instructions.family === 'eip155';
  const address = instructions.to;
  if (typeof address !== 'string' || !address) {
    return { status: 'refused', reason: 'payee_mismatch' };
  }
  const chainId = evm ? `eip155:${instructions.chainId}` : instructions.chainId;
  // The UI displays quote.amountToSend, decimals, and symbol while adapters execute instructions.amount
  const expectedAmount = parseUint256Decimal(instructions.amount);
  if (
    expectedAmount === null ||
    quote.amountToSend !== instructions.amount ||
    quote.decimals !== instructions.decimals ||
    quote.symbol !== instructions.symbol
  ) {
    return { status: 'refused', reason: 'payee_mismatch' };
  }
  if (otherPlaces(quote, expectedAmount).some((place) => place === null || !sameAddress(evm, place, address))) {
    return { status: 'refused', reason: 'payee_mismatch' };
  }
  const pinned = options.addresses ?? [];
  const own = quote.invoiceAddress;
  if (own) {
    if (!isRecord(own) || !isRecord(own.record)) {
      return { status: 'refused', reason: 'payee_mismatch' };
    }
    const { record } = own;
    if (
      !evm ||
      record.type !== 'meta-address' ||
      record.version !== 2 ||
      typeof record.address !== 'string' ||
      !Array.isArray(record.chains) ||
      (options.app !== undefined && record.app !== options.app) ||
      !record.chains.includes(chainId)
    ) {
      return { status: 'refused', reason: 'payee_mismatch' };
    }
    // The address is new for every invoice: the pins name the payout wallet whose keys it comes from
    if (pinned.length > 0 && !pinned.some((pin) => sameAddress(true, pin, record.address))) {
      return { status: 'refused', reason: 'payee_not_pinned' };
    }
    // Fail closed whenever an invoice-specific address cannot be cryptographically verified: without checking both
    // the meta-address signature and stealth derivation, an untrusted server could pair a forged record naming a
    // pinned payout address with an arbitrary instructions.to recipient.
    if (!options.verifyInvoiceAddress) return { status: 'refused', reason: 'payee_unverified' };
    let holds: boolean | null;
    try {
      holds = await options.verifyInvoiceAddress({ invoiceAddress: own, address, chainId });
    } catch {
      return { status: 'refused', reason: 'payee_unverified' };
    }
    return holds === true ? { status: 'verified', signed: true } : { status: 'refused', reason: 'payee_unverified' };
  }
  if (pinned.length > 0 && !pinned.some((pin) => sameAddress(evm, pin, address))) {
    return { status: 'refused', reason: 'payee_not_pinned' };
  }
  const { payee } = quote;
  if (payee === undefined) return { status: 'verified', signed: false };
  if (payee === null) return { status: 'refused', reason: 'payee_unsigned' };
  if (!isRecord(payee) || !isRecord(payee.record)) {
    return { status: 'refused', reason: 'payee_mismatch' };
  }
  const { record } = payee;
  // Require canonical payout record version 1 and, when pinned by the caller, an exact app ID match
  if (
    record.version !== 1 ||
    record.type !== 'address' ||
    typeof record.address !== 'string' ||
    !Array.isArray(record.chains) ||
    (options.app !== undefined && record.app !== options.app) ||
    !record.chains.includes(chainId) ||
    !sameAddress(evm, record.address, address)
  ) {
    return { status: 'refused', reason: 'payee_mismatch' };
  }
  if (!options.verify) return { status: 'verified', signed: false };
  let holds: boolean | null;
  try {
    holds = await options.verify({ record, signature: payee.signature, chainId });
  } catch {
    return { status: 'refused', reason: 'payee_unverified' };
  }
  if (holds === null) return { status: 'verified', signed: false };
  return holds ? { status: 'verified', signed: true } : { status: 'refused', reason: 'payee_unverified' };
}
