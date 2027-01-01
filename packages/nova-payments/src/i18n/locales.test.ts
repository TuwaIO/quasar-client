import { describe, expect, it } from 'vitest';

import { defaultLabels } from './en';
import { CHECKOUT_LOCALES, checkoutLocaleOf, hasLabels, labelsForLocale, loadLabels, mergeLabels } from './locales';
import type { NovaPaymentsLabels } from './types';

// Which placeholders a text has, not how often: a language may name a thing again where English says "it"
const placeholders = (text: string) => [...new Set([...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]))].sort();

const texts = (labels: NovaPaymentsLabels) =>
  Object.entries(labels).flatMap(([group, entries]) =>
    Object.entries(entries as Record<string, string>).map(([key, text]) => [`${group}.${key}`, text] as const),
  );

describe('checkout languages', () => {
  it('lists the six languages of Quasar documents under their own names', () => {
    expect(CHECKOUT_LOCALES.map((locale) => locale.code)).toEqual(['en', 'uk', 'zh-CN', 'es', 'it', 'de']);
    expect(CHECKOUT_LOCALES.find((locale) => locale.code === 'uk')?.name).toBe('Українська');
  });

  it('gives English for English and for a language the package does not have, without loading anything', async () => {
    for (const locale of ['en', 'xx', 'toString', '', null, undefined]) {
      expect(hasLabels(locale)).toBe(true);
      expect(labelsForLocale(locale)).toBe(defaultLabels);
    }
    expect(await loadLabels('xx')).toBe(defaultLabels);
  });

  it('loads every other language on demand, once, and keeps it', async () => {
    expect(hasLabels('uk')).toBe(false);
    expect(labelsForLocale('uk')).toBe(defaultLabels);
    const uk = await loadLabels('uk');
    expect(uk).not.toBe(defaultLabels);
    expect(uk.common.close).toBe('Закрити');
    expect(hasLabels('uk')).toBe(true);
    expect(labelsForLocale('uk')).toBe(uk);
    expect(await loadLabels('uk')).toBe(uk);
  });

  // Somebody who speaks to their device says the word they see (WCAG 2.5.3)
  it.each(CHECKOUT_LOCALES.map((locale) => locale.code))('names a button with the word on it in %s', async (locale) => {
    const { pay } = await loadLabels(locale);
    expect(pay.changeWallet.toLowerCase()).toContain(pay.change.toLowerCase());
  });

  it.each(CHECKOUT_LOCALES.filter((locale) => locale.code !== 'en').map((locale) => locale.code))(
    'translates every text of %s, with the placeholders of the English one',
    async (code) => {
      const labels = await loadLabels(code);
      const english = new Map(texts(defaultLabels));
      const own = new Map(texts(labels));
      expect([...own.keys()]).toEqual([...english.keys()]);
      for (const [key, text] of own) {
        expect(text.trim(), key).not.toBe('');
        expect(placeholders(text), key).toEqual(placeholders(english.get(key)!));
      }
      // Some texts stay the same in another language (`Email`, `{amount} · {invoice}`), most do not
      const same = [...own].filter(([key, text]) => text === english.get(key)).length;
      expect(same / own.size).toBeLessThan(0.1);
    },
  );

  // «КРОК 2 З 4» reads "2 3 4": the letter is the digit in the capitals and in the monospace font of the steps
  it('counts steps and transfers in Ukrainian with a slash, not with the letter that reads as a three', async () => {
    const counted = texts(await loadLabels('uk')).filter(([, text]) => /\{(?:current|index)\}/.test(text));
    expect(counted.map(([key]) => key)).toEqual(expect.arrayContaining(['steps.progress', 'confirm.transferOf']));
    for (const [key, text] of counted) expect(text, key).not.toMatch(/\}\s+з\s+\{/);
  });

  // A payment reaches the seller's wallet directly: words that read as escrow ("held", "on hold") would say that
  // someone else keeps the money, in the keys a page overrides and in the texts a buyer reads
  it('never says that a payment or a transfer is held, in a key or in an English text', () => {
    for (const [key, text] of texts(defaultLabels)) {
      expect(key, key).not.toMatch(/held|hold/i);
      expect(text, key).not.toMatch(/\bheld\b|\bon hold\b|\bholds? (?:it|the payment|the transfer)\b/i);
    }
  });

  // "antes del plazo" reads as "early"; the payment was sent before the deadline passed
  it('says in Spanish that the payment was sent before the deadline passed', async () => {
    const es = await loadLabels('es');
    expect(es.confirm.afterDeadline).toBe('Tu pago se envió antes de que venciera el plazo y se está confirmando.');
  });

  // Italian test-mode documents, emails and checkout all name test invoices "Test", never "Prova" or "di prova"
  it('names test invoices "Test" in Italian, with no test-mode "Prova" or "di prova"', async () => {
    const italian = await loadLabels('it');
    expect(italian.summary.test).toBe('Test');
    expect(italian.summary.testHint).toBe('Fattura di test: si paga su una rete di test.');
    for (const [key, text] of texts(italian)) {
      expect(text, key).not.toMatch(/\bprova\b/i);
    }
  });

  // Quasar records the transaction a buyer names: it neither takes nor accepts the money, the seller does
  it.each([
    ['en', /\bcould not record\b/],
    ['uk', /не зміг записати/],
    ['de', /nicht erfassen/],
    ['es', /no pudo registrar/],
    ['it', /non ha potuto registrare/],
    ['zh-CN', /无法记录/],
  ])('says in %s that Quasar could not record the transaction the buyer named', async (locale, record) => {
    const { outcome } = await loadLabels(locale);
    expect(outcome.nameHashRefused).toMatch(record);
  });

  it('overrides some labels of a group and keeps the rest', () => {
    const merged = mergeLabels(defaultLabels, { common: { close: 'Done' }, steps: { pay: 'Payment' } });
    expect(merged.common).toEqual({ ...defaultLabels.common, close: 'Done' });
    expect(merged.steps.pay).toBe('Payment');
    expect(merged.summary).toBe(defaultLabels.summary);
    expect(mergeLabels(defaultLabels, undefined)).toBe(defaultLabels);
  });

  // The page around the checkout says its language as it has it: `uk-UA` of a browser, `zh-Hans` of a site
  it('finds the language of the checkout that a language tag names', () => {
    for (const { code } of CHECKOUT_LOCALES) expect(checkoutLocaleOf(code)).toBe(code);
    expect(checkoutLocaleOf('uk-UA')).toBe('uk');
    expect(checkoutLocaleOf('de-AT')).toBe('de');
    expect(checkoutLocaleOf('es_MX')).toBe('es');
    expect(checkoutLocaleOf('EN-gb')).toBe('en');
    // The checkout has one Chinese
    for (const tag of ['zh', 'zh-cn', 'zh-Hans', 'zh-Hans-CN', 'zh-TW']) expect(checkoutLocaleOf(tag)).toBe('zh-CN');
  });

  it('has no language for a tag it does not know, so the language of the invoice stays', () => {
    for (const tag of ['fr', 'pl-PL', 'ukr', '', '  ', null, undefined]) expect(checkoutLocaleOf(tag)).toBeNull();
  });
});
