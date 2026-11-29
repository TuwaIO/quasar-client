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
