import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const SRC = fileURLToPath(new URL('..', import.meta.url));

/** The source files of the package, its tests left out. */
const sources = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : sources(path);
    return entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts') ? [path] : [];
  });

/**
 * What reads as if Quasar received the money: Quasar receives, takes or is handed a payment, a refund or the transaction
 * of one, as the wording test of Nova Payments has it. The page sends Quasar the transaction, and Quasar records it.
 */
const WRONG = [
  /\bQuasar (has not|hasn't|never|did not|didn't|does not|doesn't|could not|couldn't|cannot|can't) (yet )?(receive[sd]?|tak(e|es|en)|took|gets?|got)\b/i,
  /\bQuasar (may |might |will |then |later )?(receives?|received|takes?|took|taken|gets?|got) (it|them|(the|this|your|its|each|a) (transactions?|hand-overs?|payments?|refunds?))\b/i,
  /\b(hand|give|pass)(s|es|ing|ed)?( (the|your|this))? (payment|refund)( over)? to Quasar\b/i,
];
const wrong = (text: string) => WRONG.some((pattern) => pattern.test(text));

// The texts and the JSDoc of the SDK reach the developers of a shop, the payment docs and the buyers of the checkouts
// built on it: the money goes from the buyer to the merchant, and Quasar records the transaction of a payment or a refund
describe('what the SDK says of Quasar and the money', () => {
  it('never says that Quasar receives, takes or is handed a payment, a refund or its transaction', () => {
    const files = sources(SRC);
    expect(files.length).toBeGreaterThan(10);
    const found = files.flatMap((file) =>
      readFileSync(file, 'utf8')
        .split('\n')
        .flatMap((line, index) => (wrong(line) ? [`${relative(SRC, file)}:${index + 1}: ${line.trim()}`] : [])),
    );
    expect(found).toEqual([]);
  });

  it('tells such a sentence from one of what Quasar records or reads', () => {
    for (const claim of [
      'Quasar did not receive the payment.',
      'a transaction Quasar has not received yet',
      'the hand-overs Quasar has not taken yet',
      'Quasar never took it.',
      'once Quasar takes it',
      'hand the payment over to Quasar',
    ]) {
      expect(wrong(claim), claim).toBe(true);
    }
    for (const fine of [
      'Quasar has no record of this payment.',
      'a transaction Quasar has not recorded yet',
      "Quasar takes the payer's signature",
      'as the Quasar engine takes and returns them',
    ]) {
      expect(wrong(fine), fine).toBe(false);
    }
  });
});

/** The examples of a text: the code between its fences, without the asterisks of a JSDoc. */
const examplesOf = (text: string) =>
  [...text.replace(/^ \* ?/gm, '').matchAll(/^```ts\n([\s\S]*?)^```$/gm)].map(([, code]) => code);

// Shops copy the example as it is. A paid invoice says which order it was issued for, and nothing of what that order
// costs: the shop knows it
describe('an example that ships an order', () => {
  const texts = [...sources(SRC), fileURLToPath(new URL('../../README.md', import.meta.url))].map((file) => ({
    file: relative(SRC, file),
    text: readFileSync(file, 'utf8'),
  }));

  it('compares the invoice with it first: the total, the currency, live or test, and where it was issued', () => {
    const shipping = texts.flatMap(({ file, text }) =>
      examplesOf(text).flatMap((code) => (code.includes("event.type === 'invoice.paid'") ? [{ file, code }] : [])),
    );
    expect(shipping.map(({ file }) => file)).toEqual(['webhooks.ts', '../README.md']);
    for (const { file, code } of shipping) {
      expect(code.match(/shipOrder\(/g), file).toHaveLength(1);
      const before = code.slice(code.indexOf('findOrder('), code.indexOf('shipOrder('));
      for (const compared of [
        'invoice?.total === order.total',
        'invoice.currency === order.currency',
        'event.environment === order.environment',
        // Never `=== 'api'`: an invoice Quasar does not know it of would ship no order
        "invoice.issuedBy !== 'dashboard'",
      ]) {
        expect(before, `${file}: ${compared}`).toContain(compared);
      }
    }
  });

  it('is given what the shop saved of the invoice as it was issued, not the price it asked for', () => {
    const issuing = texts.flatMap(({ text }) => examplesOf(text).filter((code) => code.includes('saveOrder(')));
    expect(issuing).toHaveLength(1);
    for (const field of ['total', 'currency', 'environment'])
      expect(issuing[0]).toContain(`${field}: invoice.${field},`);
  });
});
