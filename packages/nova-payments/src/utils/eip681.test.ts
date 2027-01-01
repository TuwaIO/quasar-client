import { describe, expect, it } from 'vitest';

import { eip681Of } from './eip681';

const ADDRESS = '0x91e3d440bAD234d893C7eBbB7f0cd8DEE584E1Ae';
const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';

describe('the EIP-681 link of a quote', () => {
  // A phone wallet fills in what to send from the link: one digit off and the invoice is underpaid
  it("transfers the token's exact amount in base units to the invoice's address, on the quote's network", () => {
    expect(
      eip681Of(
        { family: 'eip155', chainId: 8453, to: ADDRESS, token: USDC, amount: '49000000', decimals: 6, symbol: 'USDC' },
        '49000000',
      ),
    ).toBe(`ethereum:${USDC}@8453/transfer?address=${ADDRESS}&uint256=49000000`);
  });

  it("sends the chain's coin as a value in wei", () => {
    expect(
      eip681Of(
        { family: 'eip155', chainId: 1, to: ADDRESS, token: 'native', amount: '1', decimals: 18, symbol: 'ETH' },
        '16000000000000000',
      ),
    ).toBe(`ethereum:${ADDRESS}@1?value=16000000000000000`);
  });

  it('rejects non-numeric amounts, invalid addresses, and query-delimiter injection', () => {
    const base = {
      family: 'eip155' as const,
      chainId: 8453,
      to: ADDRESS,
      token: USDC,
      amount: '10000000',
      decimals: 6,
      symbol: 'USDC',
    };
    const attacker = '0x9999999999999999999999999999999999999999';
    expect(() => eip681Of(base, `10000000&address=${attacker}`)).toThrow();
    expect(() => eip681Of(base, '10.5')).toThrow();
    expect(() => eip681Of(base, '-1')).toThrow();
    expect(() => eip681Of(base, '')).toThrow();
    expect(() => eip681Of({ ...base, to: `${ADDRESS}&uint256=999` }, '10000000')).toThrow();
    expect(() => eip681Of({ ...base, to: 'not-an-address' }, '10000000')).toThrow();
    expect(() => eip681Of({ ...base, token: `${USDC}?address=${attacker}#` }, '10000000')).toThrow();
    expect(() => eip681Of({ ...base, token: '0x1234' }, '10000000')).toThrow();
    expect(() => eip681Of({ ...base, chainId: 0 }, '10000000')).toThrow();
    expect(() => eip681Of({ ...base, chainId: Number.NaN }, '10000000')).toThrow();
  });
});
