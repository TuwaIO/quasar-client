import { describe, expect, it, vi } from 'vitest';

import {
  checkQuotePayee,
  type MetaAddressRecord,
  metaAddressRecordText,
  payoutAddressesOf,
  type PayoutRecord,
  payoutRecordText,
  withPayoutAddresses,
} from '../checkout/payee';
import type { CheckoutQuote } from '../checkout/types';

const MERCHANT = '0x52908400098527886E0F7030069857D2E4169EE7';
const OTHER = '0x0000000000000000000000000000000000000001';
const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
const SOLANA = 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp';
const SOL_MERCHANT = '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM';

const RECORD: PayoutRecord = {
  version: 1,
  type: 'address',
  app: 'app_7Kq2',
  chains: ['eip155:1', 'eip155:8453'],
  address: MERCHANT,
  issuedAt: '2026-11-15T01:30:00.000Z',
};

/** A valid EIP-3009 `TransferWithAuthorization` payload matching the default EVM quote. */
const validRelayTypedData = (overrides?: {
  domain?: Record<string, unknown>;
  types?: Record<string, { name: string; type: string }[]>;
  primaryType?: string;
  message?: Record<string, string>;
}) => ({
  domain: {
    name: 'USD Coin',
    version: '2',
    chainId: 8453,
    verifyingContract: USDC,
    ...overrides?.domain,
  },
  types: overrides?.types ?? {
    EIP712Domain: [
      { name: 'name', type: 'string' },
      { name: 'version', type: 'string' },
      { name: 'chainId', type: 'uint256' },
      { name: 'verifyingContract', type: 'address' },
    ],
    TransferWithAuthorization: [
      { name: 'from', type: 'address' },
      { name: 'to', type: 'address' },
      { name: 'value', type: 'uint256' },
      { name: 'validAfter', type: 'uint256' },
      { name: 'validBefore', type: 'uint256' },
      { name: 'nonce', type: 'bytes32' },
    ],
  },
  primaryType: overrides?.primaryType ?? 'TransferWithAuthorization',
  message: {
    from: OTHER,
    to: MERCHANT,
    value: '1000000',
    validAfter: '0',
    validBefore: '1900000000',
    nonce: `0x${'ab'.repeat(32)}`,
    ...overrides?.message,
  },
});

/** An ERC-20 `transfer(to, amount)` call of USDC. */
const transfer = (to: string, amount = 1_000_000n) => ({
  to: USDC,
  value: '0',
  data: `0xa9059cbb${to.slice(2).toLowerCase().padStart(64, '0')}${amount.toString(16).padStart(64, '0')}`,
});

const evmQuote = (overrides: Partial<CheckoutQuote> = {}): CheckoutQuote =>
  ({
    object: 'checkout_quote',
    methodId: 'ap_1',
    payer: `eip155:8453:${OTHER}`,
    amountToSend: '1000000',
    decimals: 6,
    symbol: 'USDC',
    instructions: {
      family: 'eip155',
      chainId: 8453,
      to: MERCHANT.toLowerCase(),
      token: USDC,
      amount: '1000000',
      decimals: 6,
      symbol: 'USDC',
    },
    gasless: null,
    payee: { record: RECORD, signature: '0xsig' },
    ...overrides,
  }) as CheckoutQuote;

const solanaQuote = (
  url: string,
  payee: CheckoutQuote['payee'],
  token = 'native',
  decimals = 9,
  amount = '1000',
): CheckoutQuote =>
  ({
    object: 'checkout_quote',
    methodId: 'ap_2',
    payer: null,
    amountToSend: amount,
    decimals,
    symbol: token === 'native' ? 'SOL' : 'USDC',
    instructions: {
      family: 'solana',
      chainId: SOLANA,
      to: SOL_MERCHANT,
      token,
      amount,
      decimals,
      symbol: token === 'native' ? 'SOL' : 'USDC',
      reference: 'ref',
      solanaPayUrl: url,
    },
    gasless: null,
    payee,
  }) as CheckoutQuote;

describe('the payout record', () => {
  // Quasar signs and checks the same text (`payoutRecordText` of @tuwaio/shared/payments): one byte of difference and
  // no record would verify
  it('is signed as the text Quasar makes of it, line by line', () => {
    expect(payoutRecordText(RECORD)).toBe(
      [
        'Quasar payout address',
        '',
        'This wallet receives the payments of a Quasar app on the networks below. Signing is free: it moves no funds and approves no transfer.',
        '',
        `Address: ${MERCHANT}`,
        'Networks: eip155:1, eip155:8453',
        'App: app_7Kq2',
        'Issued At: 2026-11-15T01:30:00.000Z',
        'Record: address, version 1',
      ].join('\n'),
    );
  });
});

describe('checkQuotePayee', () => {
  it("verifies a quote whose record covers its network and address, by the address's own signature", async () => {
    const verify = vi.fn(async () => true);
    await expect(checkQuotePayee(evmQuote(), { verify })).resolves.toEqual({ status: 'verified', signed: true });
    expect(verify).toHaveBeenCalledWith({ record: RECORD, signature: '0xsig', chainId: 'eip155:8453' });
  });

  it('refuses a signature the verifier does not take, or cannot check', async () => {
    await expect(checkQuotePayee(evmQuote(), { verify: async () => false })).resolves.toEqual({
      status: 'refused',
      reason: 'payee_unverified',
    });
    await expect(
      checkQuotePayee(evmQuote(), {
        verify: async () => {
          throw new Error('rpc down');
        },
      }),
    ).resolves.toEqual({ status: 'refused', reason: 'payee_unverified' });
  });

  it('refuses a quote Quasar has no record for, and one whose record names another address or network', async () => {
    const verify = vi.fn(async () => true);
    await expect(checkQuotePayee(evmQuote({ payee: null }), { verify })).resolves.toEqual({
      status: 'refused',
      reason: 'payee_unsigned',
    });
    await expect(
      checkQuotePayee(evmQuote({ payee: { record: { ...RECORD, address: OTHER }, signature: '0xsig' } }), { verify }),
    ).resolves.toEqual({ status: 'refused', reason: 'payee_mismatch' });
    await expect(
      checkQuotePayee(evmQuote({ payee: { record: { ...RECORD, chains: ['eip155:1'] }, signature: '0xsig' } }), {
        verify,
      }),
    ).resolves.toEqual({ status: 'refused', reason: 'payee_mismatch' });
    expect(verify).not.toHaveBeenCalled();
  });

  // The wallet signs the authorization or sends the calls, not the instructions: each must pay the same address
  it('refuses a gasless offer that pays another address than the instructions', async () => {
    const verify = vi.fn(async () => true);
    const relay = (to: string) =>
      evmQuote({
        gasless: {
          relay: { typedData: validRelayTypedData({ message: { to } }) },
        },
      });
    await expect(checkQuotePayee(relay(MERCHANT), { verify })).resolves.toMatchObject({ status: 'verified' });
    await expect(checkQuotePayee(relay(OTHER), { verify })).resolves.toEqual({
      status: 'refused',
      reason: 'payee_mismatch',
    });

    const paymaster = (calls: { to: string; value: string; data: string }[]) =>
      evmQuote({ gasless: { paymaster: { calls } } });
    await expect(checkQuotePayee(paymaster([transfer(MERCHANT)]), { verify })).resolves.toMatchObject({
      status: 'verified',
    });
    for (const calls of [
      [transfer(OTHER)],
      [{ ...transfer(MERCHANT), to: OTHER }],
      [{ to: USDC, value: '0', data: '0x23b872dd' }],
      [transfer(MERCHANT), transfer(OTHER)],
    ]) {
      await expect(checkQuotePayee(paymaster(calls), { verify })).resolves.toEqual({
        status: 'refused',
        reason: 'payee_mismatch',
      });
    }
  });

  // A wallet signs the full EIP-712 typed data, not only message.to: substituted Permit types or altered domain/fields must be refused
  it('refuses a relay authorization with unexpected primaryType, types, domain, amount, payer, or validity fields', async () => {
    const verify = vi.fn(async () => true);
    const base = validRelayTypedData();
    const cases = [
      // Everything else as it should be: the wallet would sign another type than the one the page names
      validRelayTypedData({ primaryType: 'EIP712Domain' }),
      validRelayTypedData({ primaryType: 'ReceiveWithAuthorization' }),
      validRelayTypedData({
        primaryType: 'Permit',
        domain: { chainId: 1, verifyingContract: OTHER },
        types: {
          EIP712Domain: base.types.EIP712Domain,
          Permit: [
            { name: 'holder', type: 'address' },
            { name: 'spender', type: 'address' },
            { name: 'value', type: 'uint256' },
            { name: 'nonce', type: 'uint256' },
            { name: 'deadline', type: 'uint256' },
          ],
        },
        message: { holder: OTHER, spender: OTHER, value: String((1n << 256n) - 1n), to: MERCHANT },
      }),
      validRelayTypedData({
        types: {
          ...base.types,
          Permit: [{ name: 'spender', type: 'address' }],
        },
      }),
      validRelayTypedData({
        types: { TransferWithAuthorization: base.types.TransferWithAuthorization },
      }),
      validRelayTypedData({
        types: {
          EIP712Domain: base.types.EIP712Domain.slice(0, 2),
          TransferWithAuthorization: base.types.TransferWithAuthorization,
        },
      }),
      validRelayTypedData({
        types: {
          EIP712Domain: base.types.EIP712Domain,
          TransferWithAuthorization: base.types.TransferWithAuthorization.slice(0, 5),
        },
      }),
      validRelayTypedData({ domain: { chainId: 1 } }),
      validRelayTypedData({ domain: { chainId: '8453.5' } }),
      validRelayTypedData({ domain: { chainId: true } }),
      validRelayTypedData({ domain: { verifyingContract: OTHER } }),
      validRelayTypedData({ domain: { name: '' } }),
      validRelayTypedData({ domain: { version: '' } }),
      validRelayTypedData({ domain: { salt: `0x${'00'.repeat(32)}` } }),
      validRelayTypedData({ message: { value: '2000000' } }),
      validRelayTypedData({ message: { value: String(1n << 256n) } }),
      validRelayTypedData({ message: { from: MERCHANT } }),
      validRelayTypedData({ message: { spender: OTHER } }),
      validRelayTypedData({ message: { validAfter: '-1' } }),
      validRelayTypedData({ message: { validBefore: '0' } }),
      validRelayTypedData({ message: { validAfter: '100', validBefore: '100' } }),
      validRelayTypedData({ message: { nonce: '0x1234' } }),
      validRelayTypedData({ message: { nonce: 'not-hex' } }),
    ];
    for (const typedData of cases) {
      await expect(checkQuotePayee(evmQuote({ gasless: { relay: { typedData } } }), { verify })).resolves.toEqual({
        status: 'refused',
        reason: 'payee_mismatch',
      });
    }
    // Native transfers cannot carry an EIP-3009 authorization
    const nativeQuote = evmQuote({
      instructions: { ...evmQuote().instructions, token: 'native' } as CheckoutQuote['instructions'],
      gasless: { relay: { typedData: validRelayTypedData() } },
    });
    await expect(checkQuotePayee(nativeQuote, { verify })).resolves.toEqual({
      status: 'refused',
      reason: 'payee_mismatch',
    });
    // A quote with no bound payer still requires valid message.from syntax
    await expect(
      checkQuotePayee(evmQuote({ payer: null, gasless: { relay: { typedData: validRelayTypedData() } } }), { verify }),
    ).resolves.toEqual({ status: 'verified', signed: true });
    await expect(
      checkQuotePayee(
        evmQuote({ payer: null, gasless: { relay: { typedData: validRelayTypedData({ message: { from: '0x1' } }) } } }),
        { verify },
      ),
    ).resolves.toEqual({ status: 'refused', reason: 'payee_mismatch' });
  });

  it('refuses a Solana Pay link to another recipient than the instructions', async () => {
    const payee = { record: { ...RECORD, chains: [SOLANA], address: SOL_MERCHANT }, signature: 'sig' };
    const verify = vi.fn(async () => true);
    await expect(
      checkQuotePayee(solanaQuote(`solana:${SOL_MERCHANT}?amount=0.000001&reference=ref`, payee), { verify }),
    ).resolves.toEqual({ status: 'verified', signed: true });
    await expect(
      checkQuotePayee(solanaQuote(`solana:${OTHER}?amount=0.000001&reference=ref`, payee), { verify }),
    ).resolves.toEqual({ status: 'refused', reason: 'payee_mismatch' });
    // A Solana address is case-sensitive
    await expect(
      checkQuotePayee(solanaQuote(`solana:${SOL_MERCHANT.toLowerCase()}?amount=1`, payee), { verify }),
    ).resolves.toEqual({ status: 'refused', reason: 'payee_mismatch' });
  });

  // The UI displays quote.amountToSend while wallets execute instructions.amount, paymaster.calls, or solanaPayUrl
  it('refuses mismatched amountToSend, decimals, or symbol between quote and instructions', async () => {
    const verify = vi.fn(async () => true);
    for (const overrides of [
      { amountToSend: '999999' },
      { amountToSend: '1000000&address=0x0' },
      { amountToSend: undefined as unknown as string },
      { decimals: 18 },
      { symbol: 'USDT' },
    ]) {
      await expect(checkQuotePayee(evmQuote(overrides), { verify })).resolves.toEqual({
        status: 'refused',
        reason: 'payee_mismatch',
      });
    }
  });

  it('refuses paymaster calls with wrong count, non-zero ERC-20 value, dirty padding, or mismatched amount', async () => {
    const verify = vi.fn(async () => true);
    const paymaster = (calls: { to: string; value: string; data: string }[]) =>
      evmQuote({ gasless: { paymaster: { calls } } });
    // Hex zero value is accepted for ERC-20 transfers
    await expect(checkQuotePayee(paymaster([{ ...transfer(MERCHANT), value: '0x0' }]), { verify })).resolves.toEqual({
      status: 'verified',
      signed: true,
    });
    const dirtyPadding = `0xa9059cbb0000000000000000deadbeef${MERCHANT.slice(2).toLowerCase()}${1_000_000n.toString(16).padStart(64, '0')}`;
    const nonHexData = `0xa9059cbb${'0'.repeat(24)}${MERCHANT.slice(2).toLowerCase()}${'z'.repeat(64)}`;
    for (const calls of [
      [],
      [transfer(MERCHANT), transfer(MERCHANT)],
      [{ ...transfer(MERCHANT), value: '1' }],
      [{ ...transfer(MERCHANT), value: '0x1' }],
      [{ ...transfer(MERCHANT), value: '-1' }],
      [{ ...transfer(MERCHANT), value: '' }],
      [{ ...transfer(MERCHANT), value: '0x' }],
      [{ to: USDC, value: '0', data: dirtyPadding }],
      [{ to: USDC, value: '0', data: nonHexData }],
      [transfer(MERCHANT, 2_000_000n)],
    ]) {
      await expect(checkQuotePayee(paymaster(calls), { verify })).resolves.toEqual({
        status: 'refused',
        reason: 'payee_mismatch',
      });
    }
    const native = (calls: { to: string; value: string; data: string }[]) =>
      evmQuote({
        instructions: { ...evmQuote().instructions, token: 'native' } as CheckoutQuote['instructions'],
        gasless: { paymaster: { calls } },
      });
    await expect(
      checkQuotePayee(native([{ to: MERCHANT, value: '1000000', data: '0x' }]), { verify }),
    ).resolves.toEqual({
      status: 'verified',
      signed: true,
    });
    await expect(checkQuotePayee(native([{ to: MERCHANT, value: '0xf4240', data: '' }]), { verify })).resolves.toEqual({
      status: 'verified',
      signed: true,
    });
    for (const calls of [
      [{ to: MERCHANT, value: '999999', data: '0x' }],
      [{ to: MERCHANT, value: '1000000', data: '0x1234' }],
    ]) {
      await expect(checkQuotePayee(native(calls), { verify })).resolves.toEqual({
        status: 'refused',
        reason: 'payee_mismatch',
      });
    }
  });

  it('validates amount, spl-token, and reference query parameters on Solana Pay links and rejects duplicates', async () => {
    const payee = { record: { ...RECORD, chains: [SOLANA], address: SOL_MERCHANT }, signature: 'sig' };
    const mint = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
    const verify = vi.fn(async () => true);
    // Valid native and SPL links (including trailing zeros and optional label/message)
    await expect(
      checkQuotePayee(solanaQuote(`solana:${SOL_MERCHANT}?amount=0.000001000&reference=ref&label=Acme`, payee), {
        verify,
      }),
    ).resolves.toEqual({ status: 'verified', signed: true });
    await expect(
      checkQuotePayee(
        solanaQuote(`solana:${SOL_MERCHANT}?amount=1&spl-token=${mint}&reference=ref`, payee, mint, 6, '1000000'),
        { verify },
      ),
    ).resolves.toEqual({ status: 'verified', signed: true });

    for (const badNative of [
      `solana:${SOL_MERCHANT}`,
      `solana:${SOL_MERCHANT}?amount=0.000001&reference=ref#frag`,
      `solana:${SOL_MERCHANT}?reference=ref`,
      `solana:${SOL_MERCHANT}?amount=999&reference=ref`,
      `solana:${SOL_MERCHANT}?amount=0.000001&amount=999&reference=ref`,
      `solana:${SOL_MERCHANT}?amount=1e-6&reference=ref`,
      `solana:${SOL_MERCHANT}?amount=-0.000001&reference=ref`,
      `solana:${SOL_MERCHANT}?amount=0.0000000001&reference=ref`,
      `solana:${SOL_MERCHANT}?amount=0.000001&spl-token=${mint}&reference=ref`,
      `solana:${SOL_MERCHANT}?amount=0.000001`,
      `solana:${SOL_MERCHANT}?amount=0.000001&reference=wrong`,
      `solana:${SOL_MERCHANT}?amount=0.000001&reference=ref&reference=ref2`,
    ]) {
      await expect(checkQuotePayee(solanaQuote(badNative, payee), { verify })).resolves.toEqual({
        status: 'refused',
        reason: 'payee_mismatch',
      });
    }

    for (const badSpl of [
      `solana:${SOL_MERCHANT}?amount=1&reference=ref`,
      `solana:${SOL_MERCHANT}?amount=1&spl-token=${mint.toLowerCase()}&reference=ref`,
      `solana:${SOL_MERCHANT}?amount=1&spl-token=${mint}&spl-token=${SOL_MERCHANT}&reference=ref`,
      `solana:${SOL_MERCHANT}?amount=2&spl-token=${mint}&reference=ref`,
    ]) {
      await expect(checkQuotePayee(solanaQuote(badSpl, payee, mint, 6, '1000000'), { verify })).resolves.toEqual({
        status: 'refused',
        reason: 'payee_mismatch',
      });
    }
  });

  // A swap in Quasar's database can carry a record its own wallet signed: only the merchant's pinned addresses stop it
  it("refuses an address outside the merchant's pinned addresses, even with a valid record", async () => {
    const verify = vi.fn(async () => true);
    await expect(checkQuotePayee(evmQuote(), { verify, addresses: [OTHER] })).resolves.toEqual({
      status: 'refused',
      reason: 'payee_not_pinned',
    });
    expect(verify).not.toHaveBeenCalled();
    await expect(checkQuotePayee(evmQuote(), { verify, addresses: [MERCHANT.toLowerCase()] })).resolves.toEqual({
      status: 'verified',
      signed: true,
    });
  });

  it('checks the places and the pinned addresses of an engine older than payout records, without a signature', async () => {
    await expect(checkQuotePayee(evmQuote({ payee: undefined }))).resolves.toEqual({
      status: 'verified',
      signed: false,
    });
    await expect(checkQuotePayee(evmQuote({ payee: undefined }), { addresses: [OTHER] })).resolves.toEqual({
      status: 'refused',
      reason: 'payee_not_pinned',
    });
    // Without a verifier the record is matched, its signature not checked
    await expect(checkQuotePayee(evmQuote())).resolves.toEqual({ status: 'verified', signed: false });
  });

  // A page with no chain adapter of the quote's family cannot check the signature: the record is still matched
  it('leaves the signature unchecked when the verifier cannot check the network, and still matches the record', async () => {
    await expect(checkQuotePayee(evmQuote(), { verify: async () => null })).resolves.toEqual({
      status: 'verified',
      signed: false,
    });
    await expect(
      checkQuotePayee(evmQuote({ payee: { record: { ...RECORD, address: OTHER }, signature: '0xsig' } }), {
        verify: async () => null,
      }),
    ).resolves.toEqual({ status: 'refused', reason: 'payee_mismatch' });
  });
});

describe('the pinned payout addresses of a payment link', () => {
  it('travel in the fragment and are read back from it, or from location.hash', () => {
    const link = withPayoutAddresses('https://app.example/pay/tok_1', [MERCHANT, SOL_MERCHANT]);
    expect(link).toBe(`https://app.example/pay/tok_1#payout=${MERCHANT},${SOL_MERCHANT}`);
    expect(payoutAddressesOf(link)).toEqual([MERCHANT, SOL_MERCHANT]);
    expect(payoutAddressesOf(`#payout=${MERCHANT}`)).toEqual([MERCHANT]);
    // A link with a fragment of its own keeps it
    expect(payoutAddressesOf(withPayoutAddresses('https://app.example/pay/tok_1#lang=uk', [MERCHANT]))).toEqual([
      MERCHANT,
    ]);
  });

  it('are none for a link without them, and leave a link without pins as it is', () => {
    expect(withPayoutAddresses('https://app.example/pay/tok_1', [])).toBe('https://app.example/pay/tok_1');
    expect(payoutAddressesOf('https://app.example/pay/tok_1')).toBeUndefined();
    expect(payoutAddressesOf('#payout=')).toBeUndefined();
    expect(payoutAddressesOf('')).toBeUndefined();
  });

  // Appending a second payout parameter lets an earlier fragment entry win in URLSearchParams.get
  it('replaces any existing payout parameter instead of appending and preserves other fragment params', () => {
    expect(withPayoutAddresses(`https://app.example/pay/tok_1#payout=${OTHER}`, [MERCHANT])).toBe(
      `https://app.example/pay/tok_1#payout=${MERCHANT}`,
    );
    expect(
      withPayoutAddresses(`https://app.example/pay/tok_1#payout=${OTHER}&lang=uk&payout=${OTHER}`, [MERCHANT]),
    ).toBe(`https://app.example/pay/tok_1#lang=uk&payout=${MERCHANT}`);
    expect(withPayoutAddresses(`https://app.example/pay/tok_1#%70ayout=${OTHER}`, [MERCHANT])).toBe(
      `https://app.example/pay/tok_1#payout=${MERCHANT}`,
    );
    expect(withPayoutAddresses('https://app.example/pay/tok_1#', [MERCHANT])).toBe(
      `https://app.example/pay/tok_1#payout=${MERCHANT}`,
    );
    expect(payoutAddressesOf(withPayoutAddresses(`https://app.example/pay/tok_1#payout=${OTHER}`, [MERCHANT]))).toEqual(
      [MERCHANT],
    );
  });

  it('ignores query-string payout parameters on full URLs, paths, or queries without a fragment', () => {
    expect(payoutAddressesOf(`https://app.example/pay/tok_1?foo=1&payout=${OTHER}`)).toBeUndefined();
    expect(payoutAddressesOf(`https://app.example/pay/tok_1?payout=${OTHER}`)).toBeUndefined();
    expect(payoutAddressesOf(`/pay/tok_1?foo=1&payout=${OTHER}`)).toBeUndefined();
    expect(payoutAddressesOf(`?foo=1&payout=${OTHER}`)).toBeUndefined();
    expect(payoutAddressesOf(`https://app.example/pay/tok_1?foo=1&payout=${OTHER}#payout=${MERCHANT}`)).toEqual([
      MERCHANT,
    ]);
    // Bare fragment strings without a leading '#' still parse
    expect(payoutAddressesOf(`payout=${MERCHANT}`)).toEqual([MERCHANT]);
    expect(payoutAddressesOf(`lang=uk&payout=${MERCHANT}`)).toEqual([MERCHANT]);
  });

  // Nobody can tell which of two entries is the merchant's. A page reads them while it renders: an error thrown there
  // breaks it, while a price that is refused says that the payment is stopped and nothing was sent
  it('lets no address pass when the entries of a fragment disagree', async () => {
    const refused = { status: 'refused', reason: 'payee_not_pinned' };
    const solana = solanaQuote(`solana:${SOL_MERCHANT}?amount=0.000001&reference=ref`, undefined);
    expect(await checkQuotePayee(evmQuote(), { addresses: [MERCHANT] })).toMatchObject({ status: 'verified' });
    expect(await checkQuotePayee(solana, { addresses: [SOL_MERCHANT] })).toMatchObject({ status: 'verified' });
    for (const [fragment, quote] of [
      [`#payout=${OTHER}&payout=${MERCHANT}`, evmQuote()],
      [`#payout=${MERCHANT}&payout=${OTHER}`, evmQuote()],
      [`#payout=${MERCHANT}&payout=${MERCHANT},${OTHER}`, evmQuote()],
      [`#payout=&payout=${MERCHANT}`, evmQuote()],
      [`#payout=${SOL_MERCHANT}&payout=${SOL_MERCHANT.toLowerCase()}`, solana],
    ] as const) {
      const addresses = payoutAddressesOf(fragment);
      expect(await checkQuotePayee(quote, { addresses })).toEqual(refused);
      // So does the phone the page hands its link over to
      const link = withPayoutAddresses(`https://app.example/pay/tok_1${fragment}`, addresses ?? []);
      expect(await checkQuotePayee(quote, { addresses: payoutAddressesOf(link) })).toEqual(refused);
    }
  });

  it('reads the same addresses given twice as one entry', () => {
    expect(payoutAddressesOf(`#payout=${MERCHANT}&payout=${MERCHANT.toLowerCase()}`)).toEqual([MERCHANT]);
    expect(payoutAddressesOf(`#payout=${SOL_MERCHANT}&payout=${SOL_MERCHANT}`)).toEqual([SOL_MERCHANT]);
  });
});

describe("an invoice's own address", () => {
  const OWN = '0x91e3d440bAD234d893C7eBbB7f0cd8DEE584E1Ae';
  const META_RECORD: MetaAddressRecord = {
    version: 2,
    type: 'meta-address',
    app: 'app_7Kq2',
    chains: ['eip155:1', 'eip155:8453'],
    address: MERCHANT,
    metaAddress:
      'st:eth:0x03730b233d71c2cacf3eafde565dcc253ecd7c9f8f0eb71b1537eba38b740f81bd039add8463fd9ad9411f6ff0457f599adb680dc701f6dd69a99e81d122457ddec9',
    keyDomain: 'dashboard.example.com',
    keyAppId: 'app_7Kq2',
    issuedAt: '2026-11-15T12:00:00.000Z',
  };
  const ownQuote = (overrides: Partial<CheckoutQuote> = {}) =>
    evmQuote({
      instructions: { ...evmQuote().instructions, to: OWN } as CheckoutQuote['instructions'],
      payee: null,
      invoiceAddress: {
        record: META_RECORD,
        signature: '0xsig',
        index: '0',
        ephemeralPrivateKey: '0xda798b43f121542887649d6397efa7663f2f6c124efd4684d799773ae1c5e928',
      },
      ...overrides,
    });

  // Quasar signs and checks the same text (`metaAddressRecordText` of @tuwaio/shared/payments)
  it('is signed by the payout wallet as the text Quasar makes of its record, line by line', () => {
    expect(metaAddressRecordText(META_RECORD).split('\n')).toEqual([
      'Quasar invoice addresses',
      '',
      'The keys of this wallet receive the payments of a Quasar app, at an address of their own for each invoice. Signing is free: it moves no funds and approves no transfer.',
      '',
      `Wallet: ${MERCHANT}`,
      `Meta-address: ${META_RECORD.metaAddress}`,
      'Networks: eip155:1, eip155:8453',
      'App: app_7Kq2',
      'Keys made on: dashboard.example.com, app app_7Kq2',
      'Issued At: 2026-11-15T12:00:00.000Z',
      'Record: meta-address, version 2',
    ]);
  });

  it('is shown once the address comes from the signed meta-address, and the record is its wallet’s', async () => {
    const verifyInvoiceAddress = vi.fn(async () => true);
    expect(await checkQuotePayee(ownQuote(), { verifyInvoiceAddress })).toEqual({ status: 'verified', signed: true });
    expect(verifyInvoiceAddress).toHaveBeenCalledWith({
      invoiceAddress: ownQuote().invoiceAddress,
      address: OWN,
      chainId: 'eip155:8453',
    });
    // Without cryptographic verification of the meta-address signature and stealth derivation, fail closed
    expect(await checkQuotePayee(ownQuote())).toEqual({ status: 'refused', reason: 'payee_unverified' });
    expect(await checkQuotePayee(ownQuote(), { verifyInvoiceAddress: async () => null })).toEqual({
      status: 'refused',
      reason: 'payee_unverified',
    });
  });

  it('refuses a forged invoiceAddress claiming a pinned payout address when no verifier can cryptographically confirm it', async () => {
    const forged = ownQuote({
      instructions: { ...evmQuote().instructions, to: OTHER } as CheckoutQuote['instructions'],
      invoiceAddress: {
        record: META_RECORD,
        signature: '0xdeadbeef',
        index: '0',
        ephemeralPrivateKey: '0x00',
      },
    });
    expect(await checkQuotePayee(forged, { addresses: [MERCHANT] })).toEqual({
      status: 'refused',
      reason: 'payee_unverified',
    });
    expect(
      await checkQuotePayee(forged, {
        addresses: [MERCHANT],
        verifyInvoiceAddress: async () => null,
      }),
    ).toEqual({
      status: 'refused',
      reason: 'payee_unverified',
    });
  });

  it('refuses cleanly without throwing on null or malformed solanaPayUrl, record, or record.chains', async () => {
    const verify = vi.fn(async () => true);
    const verifyInvoiceAddress = vi.fn(async () => true);
    const solanaPayee = { record: { ...RECORD, chains: [SOLANA], address: SOL_MERCHANT }, signature: 'sig' };
    await expect(checkQuotePayee(solanaQuote(null as unknown as string, solanaPayee), { verify })).resolves.toEqual({
      status: 'refused',
      reason: 'payee_mismatch',
    });
    await expect(
      checkQuotePayee(ownQuote({ invoiceAddress: { record: null } as unknown as CheckoutQuote['invoiceAddress'] }), {
        verifyInvoiceAddress,
      }),
    ).resolves.toEqual({ status: 'refused', reason: 'payee_mismatch' });
    await expect(
      checkQuotePayee(
        ownQuote({
          invoiceAddress: {
            ...ownQuote().invoiceAddress!,
            record: { ...META_RECORD, chains: null as unknown as string[] },
          },
        }),
        { verifyInvoiceAddress },
      ),
    ).resolves.toEqual({ status: 'refused', reason: 'payee_mismatch' });
    await expect(
      checkQuotePayee(evmQuote({ payee: { record: null, signature: '0x' } as unknown as CheckoutQuote['payee'] }), {
        verify,
      }),
    ).resolves.toEqual({ status: 'refused', reason: 'payee_mismatch' });
    await expect(
      checkQuotePayee(
        evmQuote({
          payee: { record: { ...RECORD, chains: null as unknown as string[] }, signature: '0xsig' },
        }),
        { verify },
      ),
    ).resolves.toEqual({ status: 'refused', reason: 'payee_mismatch' });
  });

  // A server that swaps the address for one of its own has no one-time key that gives it from the signed meta-address
  it('is refused when it does not come from the meta-address, or the check fails', async () => {
    expect(await checkQuotePayee(ownQuote(), { verifyInvoiceAddress: async () => false })).toEqual({
      status: 'refused',
      reason: 'payee_unverified',
    });
    const failing = async (): Promise<boolean> => {
      throw new Error('rpc down');
    };
    expect(await checkQuotePayee(ownQuote(), { verifyInvoiceAddress: failing })).toEqual({
      status: 'refused',
      reason: 'payee_unverified',
    });
  });

  // The address is new for every invoice: the merchant pins the payout wallet whose keys give it
  it('takes the pins of the payout wallet that signed the record, not of the address itself', async () => {
    const verifyInvoiceAddress = async () => true;
    expect(await checkQuotePayee(ownQuote(), { verifyInvoiceAddress, addresses: [MERCHANT.toLowerCase()] })).toEqual({
      status: 'verified',
      signed: true,
    });
    expect(await checkQuotePayee(ownQuote(), { verifyInvoiceAddress, addresses: [OWN] })).toEqual({
      status: 'refused',
      reason: 'payee_not_pinned',
    });
  });

  it('is refused on a network its record does not name, and in a record of another kind', async () => {
    const verifyInvoiceAddress = async () => true;
    const own = ownQuote().invoiceAddress!;
    const elsewhere = ownQuote({ invoiceAddress: { ...own, record: { ...META_RECORD, chains: ['eip155:1'] } } });
    expect(await checkQuotePayee(elsewhere, { verifyInvoiceAddress })).toEqual({
      status: 'refused',
      reason: 'payee_mismatch',
    });
    const version1 = ownQuote({
      invoiceAddress: { ...own, record: { ...META_RECORD, version: 1 } as unknown as MetaAddressRecord },
    });
    expect(await checkQuotePayee(version1, { verifyInvoiceAddress })).toEqual({
      status: 'refused',
      reason: 'payee_mismatch',
    });
  });

  // A gasless offer pays the address too: any place that names another address refuses the quote
  it('is refused when a place of the quote names another address', async () => {
    const relayed = ownQuote({
      gasless: { paymaster: { calls: [transfer(MERCHANT)] } } as CheckoutQuote['gasless'],
    });
    expect(await checkQuotePayee(relayed, { verifyInvoiceAddress: async () => true })).toEqual({
      status: 'refused',
      reason: 'payee_mismatch',
    });
  });

  it('refuses a payout record whose version is not 1 or whose app does not match the expected app', async () => {
    const verify = vi.fn(async () => true);
    const badVersion = evmQuote({
      payee: { record: { ...RECORD, version: 2 } as unknown as PayoutRecord, signature: '0xsig' },
    });
    expect(await checkQuotePayee(badVersion, { verify })).toEqual({ status: 'refused', reason: 'payee_mismatch' });
    expect(verify).not.toHaveBeenCalled();

    expect(await checkQuotePayee(evmQuote(), { verify, app: RECORD.app })).toEqual({
      status: 'verified',
      signed: true,
    });
    expect(await checkQuotePayee(evmQuote(), { verify, app: 'app_other' })).toEqual({
      status: 'refused',
      reason: 'payee_mismatch',
    });

    const verifyInvoiceAddress = vi.fn(async () => true);
    expect(await checkQuotePayee(ownQuote(), { verifyInvoiceAddress, app: META_RECORD.app })).toEqual({
      status: 'verified',
      signed: true,
    });
    expect(await checkQuotePayee(ownQuote(), { verifyInvoiceAddress, app: 'app_other' })).toEqual({
      status: 'refused',
      reason: 'payee_mismatch',
    });
  });
});
