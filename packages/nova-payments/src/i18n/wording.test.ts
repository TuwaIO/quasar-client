import { describe, expect, it } from 'vitest';

import { loadLabels } from '.';

/** Every text of a language's labels, with its path. */
const textsOf = (labels: object, path: string[] = []): [string, string][] =>
  Object.entries(labels).flatMap(([key, value]): [string, string][] => {
    if (typeof value === 'string') return [[[...path, key].join('.'), value]];
    return value && typeof value === 'object' ? textsOf(value as object, [...path, key]) : [];
  });

/**
 * Quasar taking or accepting something, in each language of the checkout: the verb after the name in the same sentence,
 * of which Quasar is then the subject.
 */
const QUASAR_TAKES: Record<string, RegExp> = {
  en: /\bQuasar\b[^.!?]*?\b(accept(s|ed|ing)?|tak(e|es|en|ing)|took)\b/i,
  uk: /\bQuasar\b[^.!?]*?(прийня|прийма|взя|бере)/i,
  de: /\bQuasar\b[^.!?]*?(annehm|angenommen|\bnimmt\b|genommen)/i,
  es: /\bQuasar\b[^.!?]*?\b(acept|tom[aóé])/i,
  it: /\bQuasar\b[^.!?]*?\b(accett|prend|pres[oa]\b)/i,
  'zh-CN': /Quasar[^。！？]*?(接受|收取)/,
};

// Quasar records the transactions of payments, and the money goes from the buyer to the merchant: a text that says
// Quasar gets, takes or is handed the payment, or the refund, reads as if Quasar received the money. The page sends
// Quasar the transaction of a payment or a refund, and says so
describe('what the checkout says of Quasar and the money', () => {
  it('never says that Quasar receives, takes or is handed the payment or the refund', async () => {
    const wrong = textsOf(await loadLabels('en')).filter(([, text]) =>
      [
        /(hand|give|pass)(s|es|ing|ed)?( (the|your|this))? (payment|refund)( over)? to Quasar/i,
        /Quasar (did not |does not |never )?(receive[sd]?|takes?|took|gets?|got)( this| the| your)? (payment|refund)/i,
        /Quasar (has not |hasn't |did not |does not |could not |couldn't |cannot |can't )?(takes?|took|taken) (its|the|this|your) transaction/i,
        /\bhand (it|them) over\b/i,
      ].some((pattern) => pattern.test(text)),
    );
    expect(wrong).toEqual([]);
  });

  // The same in every language of the checkout: «прийняти», «annehmen», «aceptar», «accettare» or 接受 read as Quasar
  // taking the money. An invoice that takes no more payments, or a seller who accepts one, says nothing of Quasar
  it.each(Object.keys(QUASAR_TAKES))('in %s never says that Quasar takes or accepts anything', async (locale) => {
    const wrong = textsOf(await loadLabels(locale)).filter(([, text]) => QUASAR_TAKES[locale].test(text));
    expect(wrong).toEqual([]);
  });

  // A price lock ends: nothing of a payment, its price included, is released, as an escrow would release it
  it('in English never says that anything is released', async () => {
    const wrong = textsOf(await loadLabels('en')).filter(([, text]) => /releas/i.test(text));
    expect(wrong).toEqual([]);
  });

  it('in Chinese never calls money released, kept in custody, held or frozen', async () => {
    const wrong = textsOf(await loadLabels('zh-CN')).filter(([, text]) => /释放|托管|保管|冻结/.test(text));
    expect(wrong).toEqual([]);
  });

  it('in Ukrainian says that a token charges its fee, never that it holds it back', async () => {
    const wrong = textsOf(await loadLabels('uk')).filter(([, text]) => /утрим/i.test(text));
    expect(wrong).toEqual([]);
  });

  // «Передаємо» Quasar reads as handing over the money: the page sends Quasar the transaction
  it('in Ukrainian never hands anything over to Quasar', async () => {
    const wrong = textsOf(await loadLabels('uk')).filter(
      ([, text]) => text.includes('Quasar') && /Перед(аємо|ати|айте|ає|аю)/i.test(text),
    );
    expect(wrong).toEqual([]);
  });
});

/**
 * The stem of the word the page gives a payment Quasar could not confirm, in each language of the checkout: «Unconfirmed»,
 * «Не підтверджено», «Unbestätigt», «Sin confirmar», «Non confermato», 未确认.
 */
const VERDICT_STEM: Record<string, RegExp> = {
  en: /confirm/i,
  uk: /підтверд/i,
  de: /bestätig/i,
  es: /confirm/i,
  it: /conferm/i,
  'zh-CN': /确认/,
};

// The toast of a transfer that went through stands beside the page, which may say that Quasar could not confirm the
// payment: the toast tells what the network did, the page what it did to the invoice. «Transfer confirmed» beside
// «Unconfirmed» told the buyer both
describe('the title of a transfer that went through', () => {
  it.each(Object.keys(VERDICT_STEM))('in %s names the merchant and no confirmation', async (locale) => {
    const { txTitle } = (await loadLabels(locale)).pay;
    expect(txTitle).toContain('{merchant}');
    expect(txTitle).not.toMatch(VERDICT_STEM[locale]);
  });
});
