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

/** Another try, in each language of the checkout. */
const TRY_AGAIN: Record<string, RegExp> = {
  en: /try again/i,
  uk: /спробуйте/i,
  de: /versuchen Sie/i,
  es: /inténtalo|vuelve a intentar/i,
  it: /riprova/i,
  'zh-CN': /重试/,
};

// A method that lacks a price source, an RPC of its network or a signed wallet is refused alike each time, until the
// seller changes its settings
describe('what is said where only the settings of the seller can help', () => {
  it.each(Object.keys(TRY_AGAIN))('in %s asks nobody to try again', async (locale) => {
    const { method, refund } = await loadLabels(locale);
    expect(method.methodUnavailable).not.toMatch(TRY_AGAIN[locale]);
    expect(refund.refusedNoPrice).not.toMatch(TRY_AGAIN[locale]);
    // The same words where a price cannot be read for a moment do ask for it
    expect(method.priceUnavailable).toMatch(TRY_AGAIN[locale]);
    expect(refund.refusedPrice).toMatch(TRY_AGAIN[locale]);
  });
});

/** A word that sends the reader down the page, in each language of the checkout. */
const BELOW: Record<string, RegExp> = {
  en: /\bbelow\b/i,
  uk: /нижче/i,
  de: /\bunten\b/i,
  es: /\babajo\b/i,
  it: /\bsotto\b/i,
  'zh-CN': /下方|下面/,
};

// The steps of the QR code stand over the amount and the note on an exchange under it (`payeeGate.test.tsx` holds the
// order): a note that sends the buyer down for the exact amount sends them to nothing
describe('where the QR step has the buyer look for the amount', () => {
  it.each(Object.keys(BELOW))(
    'in %s the step points down to it, and the note on an exchange does not',
    async (locale) => {
      const { qr } = await loadLabels(locale);
      expect(qr.approveStep).toMatch(BELOW[locale]);
      expect(qr.exchangeAllowed).not.toMatch(BELOW[locale]);
    },
  );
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

/**
 * The refusal of a refund of money a wallet on a sanctions list sent, in each language of the checkout: that the law
 * may require a report, of a wallet among those that sent the money, and that its deadline may have begun before today.
 */
const SANCTIONED: Record<string, { mayRequire: RegExp; aWallet: RegExp; deadline: string }> = {
  en: {
    mayRequire: /the law may require you to block/,
    aWallet: /^A wallet that sent this money/,
    deadline: 'The 10 business days may have started before today.',
  },
  uk: {
    mayRequire: /закон може вимагати заблокувати/,
    aWallet: /^Щонайменше один гаманець/,
    deadline: 'Відлік 10 робочих днів міг початися ще до сьогодні.',
  },
  de: {
    mayRequire: /kann Sie das Gesetz verpflichten/,
    aWallet: /^Mindestens eines der Wallets/,
    deadline: 'Die Frist von 10 Geschäftstagen kann schon vor heute begonnen haben.',
  },
  es: {
    mayRequire: /la ley puede exigirte bloquear/,
    aWallet: /^Al menos una de las billeteras/,
    deadline: 'Es posible que el plazo de 10 días hábiles haya empezado antes de hoy.',
  },
  it: {
    mayRequire: /la legge può importi di bloccare/,
    aWallet: /^Almeno uno dei wallet/,
    deadline: 'Il termine di 10 giorni lavorativi potrebbe essere iniziato prima di oggi.',
  },
  'zh-CN': {
    mayRequire: /法律可能要求您封锁/,
    aWallet: /^发送这笔款项的钱包中至少有一个/,
    deadline: '这 10 个工作日可能在今天之前就已开始计算。',
  },
};

// A finding of the sanctions class may come from GoPlus as well as from a list of a government, and the money of a
// refund from more than one wallet; the deadline of a report counts from when the money arrived, not from the refusal
describe('the refusal of a refund of money a wallet on a sanctions list sent', () => {
  it.each(Object.keys(SANCTIONED))(
    'in %s says the law may require a report, of a wallet among those that sent it, and since when',
    async (locale) => {
      const { refusedSanctioned } = (await loadLabels(locale)).refund;
      const { mayRequire, aWallet, deadline } = SANCTIONED[locale];
      expect(refusedSanctioned).toMatch(mayRequire);
      expect(refusedSanctioned).toMatch(aWallet);
      expect(refusedSanctioned).toContain(deadline);
    },
  );
});

/**
 * What the refusal of too many wallets asks the buyer for, in each language of the checkout: a new payment link, in the
 * same words at both steps that meet it.
 */
const NEW_PAYMENT_LINK: Record<string, string> = {
  en: '{merchant} for a new payment link.',
  uk: 'у {merchant} нове посилання на оплату.',
  de: 'Sie {merchant} um einen neuen Zahlungslink.',
  es: 'a {merchant} un nuevo enlace de pago.',
  it: 'a {merchant} un nuovo link di pagamento.',
  'zh-CN': '向 {merchant} 索取新的付款链接。',
};

// The engine counts the wallets and their confirmations on a payment link (too_many_payers): a new payment link of
// the same invoice counts anew, while a new invoice would be a second bill for one purchase. The quote refuses a wallet
// before it pays, the confirmation as it signs, and both ask for the link
describe('the refusal of too many wallets on a payment link', () => {
  it.each(Object.keys(NEW_PAYMENT_LINK))('in %s asks for a new payment link at both steps', async (locale) => {
    const { method, payerProof } = await loadLabels(locale);
    const ask = NEW_PAYMENT_LINK[locale];
    expect([method.tooManyPayers, payerProof.tooManyWallets].map((text) => text.slice(-ask.length))).toEqual([
      ask,
      ask,
    ]);
  });
});

// One word for one thing and one form of address in a language, as the rest of its dictionary has them: the Ukrainian
// checkout names the invoice with the word of every other text, and the German one speaks to the buyer formally
describe('the words of a language of the checkout', () => {
  it('in Ukrainian names an invoice one way', async () => {
    const wrong = textsOf(await loadLabels('uk')).filter(([, text]) => /інвойс/i.test(text));
    expect(wrong).toEqual([]);
  });

  // Its pronouns, and the imperative of choosing, which the informal form makes without one
  it('in German addresses the buyer formally', async () => {
    const wrong = textsOf(await loadLabels('de')).filter(([, text]) =>
      /\b(du|dich|dir|dein(e[mnrs]?)?|wähle)\b/i.test(text),
    );
    expect(wrong).toEqual([]);
  });

  // A wallet's own name (Trust Wallet), Phantom's English menu label (Wallet Settings) and the placeholder of the buyer's wallet are no words of the language
  it('in Spanish calls a wallet a billetera', async () => {
    const wrong = textsOf(await loadLabels('es')).filter(([, text]) =>
      /\bwallets?\b/i.test(text.replace(/\{wallet\}|Trust Wallet|Wallet Settings/g, '')),
    );
    expect(wrong).toEqual([]);
  });

  it('in Chinese sets full-width punctuation beside Chinese characters', async () => {
    const wrong = textsOf(await loadLabels('zh-CN')).filter(([, text]) =>
      /[㐀-䶿一-鿿]\s*[,;:]|[,;:]\s*[㐀-䶿一-鿿]/.test(text),
    );
    expect(wrong).toEqual([]);
  });
});

/** The seller in each language of the checkout: its word, or the token of the merchant's name. */
const SELLER: Record<string, RegExp> = {
  en: /\bseller\b|\{merchant\}/i,
  uk: /продав|\{merchant\}/i,
  de: /verkäufer|\{merchant\}/i,
  es: /vendedor|\{merchant\}/i,
  it: /venditore|\{merchant\}/i,
  'zh-CN': /卖方|卖家|\{merchant\}/,
};

/** An email in each language of the checkout. */
const EMAIL: Record<string, RegExp> = {
  en: /e-?mail/i,
  uk: /лист|пошт/i,
  de: /e-?mail/i,
  es: /correo|e-?mail/i,
  it: /e-?mail|posta/i,
  'zh-CN': /邮件|邮箱/,
};

// The page says what it does itself: whether the seller sends a receipt, or whether the buyer got an email with the
// link of the invoice, it cannot know. The note that lets the window close names no seller, and the way back to an
// invoice left before paying is the same link
describe('what the checkout tells the buyer to count on', () => {
  it.each(Object.keys(SELLER))('in %s lets the window close without naming the seller', async (locale) => {
    expect((await loadLabels(locale)).confirm.canClose).not.toMatch(SELLER[locale]);
  });

  it.each(Object.keys(EMAIL))('in %s sends the buyer back to the same link, never to an email', async (locale) => {
    const { leave } = await loadLabels(locale);
    expect([leave.text, leave.textNoDate].filter((text) => EMAIL[locale].test(text))).toEqual([]);
  });
});

/**
 * The seller doing something with the buyer's money in each language of the checkout, the seller its subject: accepting
 * or returning it, refunding or crediting it, confirming the order, contacting the buyer, or being able to refund it; a
 * payment that waits for the seller to accept it, a check of the seller before confirming the order, and a refund that
 * becomes possible after the deadline.
 */
const SELLER_PROMISES: Record<string, RegExp[]> = {
  en: [
    /\baccepts\b[^.!?;]*\bor (returns|refunds)\b/i,
    /(\{merchant\}|\bseller\b)[^.!?;]*\b(returns|refunds|credits) (it|the difference)\b/i,
    /\bcontacts you\b/i,
    /\bcan refund\b/i,
    /\bconfirms the order\b/i,
    /\bwaits? for\b[^.!?;]*\bto accept\b/i,
    /\bconfirming the order\b/i,
    /\brefund possible after\b/i,
  ],
  uk: [
    /(прийме|приймає)[^.!?;]*(або|чи) (поверне|повертає)/iu,
    /(\{merchant\}|продав\p{L}*)[^.!?;]*(?<!\p{L})(поверне|повертає|зарахує)(?!\p{L})/iu,
    /зв[’']яжеться з вами/iu,
    /може повернути/iu,
    /підтвердить замовлення/iu,
    /чека\p{L}*[^.!?;]*(?<!\p{L})(прийме|приймає|прийняв)(?!\p{L})/iu,
    /підтвердж\p{L}* замовлення/iu,
    /повернення можливе/iu,
  ],
  de: [
    /(nimmt[^.!?;]*\ban|annimmt) oder erstattet/iu,
    /(\{merchant\}|verkäufer)[^.!?;]*\b(erstattet (sie|ihn|die Differenz)|schreibt es gut)\b/iu,
    /\bmeldet sich\b/iu,
    /\{merchant\} kann|kann \{merchant\}/iu,
    /bestätigt die Bestellung/iu,
    /\bwartet\b[^.!?;]*\b(annimmt|anzunehmen)\b/iu,
    /Bestellung bestätigt/iu,
    /erstattung möglich/iu,
  ],
  es: [
    /\bacepta\b[^.!?;]*\bo (lo|la) (devuelve|reembolsa)\b/iu,
    /(\{merchant\}|vendedor)[^.!?;]*\b((lo|la|te) devuelve\b|lo acreditará)/iu,
    /en contacto contigo/iu,
    /\{merchant\} puede/iu,
    /confirma el pedido/iu,
    /\bespera\b[^.!?;]*\b(lo|la) acepte\b/iu,
    /confirmar el pedido/iu,
    /reembolso posible/iu,
  ],
  it: [
    /\baccetta\b[^.!?;]*\bo (lo|la) (restituisce|rimborsa)\b/iu,
    /(\{merchant\}|venditore)[^.!?;]*\b((lo|la) restituisce\b|restituisce la differenza|lo accrediterà)/iu,
    /ti contatterà/iu,
    /\{merchant\} può/iu,
    /conferma l'ordine/iu,
    /\battende\b[^.!?;]*\b(lo|la) accetti\b/iu,
    /confermare l['’]ordine/iu,
    /rimborso possibile/iu,
  ],
  'zh-CN': [
    /接受或退/u,
    /将(其|差额)退回/u,
    /与您联系/u,
    /\{merchant\}\s*可以/u,
    /核实并入账/u,
    /会确认订单/u,
    /等待[^。！？；]*接受/u,
    /确认订单之前/u,
    /此后可退款/u,
  ],
};

// Quasar records a payment and shows it to the seller, who decides what happens to it: the page cannot promise that the
// seller accepts, returns or credits the money, or contacts the buyer. It says what Quasar records, and that the buyer
// contacts the seller with the transaction hash to get money back
describe('what the checkout says the seller does with the money', () => {
  it.each(Object.keys(SELLER_PROMISES))('in %s promises nothing for the seller', async (locale) => {
    const wrong = textsOf(await loadLabels(locale)).filter(([, text]) =>
      SELLER_PROMISES[locale].some((pattern) => pattern.test(text)),
    );
    expect(wrong.map(([path]) => path)).toEqual([]);
  });
});

// Plain wording in English: no em-dash afterthoughts, no exclamation marks, no "successfully", and no marketing filler
describe('plain English wording in the checkout', () => {
  const FILLER =
    /\b(seamless(ly)?|comprehensive|powerful|effortless(ly)?|robust|cutting-edge|next-gen|streamline[ds]?)\b/i;

  it('uses no em-dashes, exclamation marks, "successfully" or filler words in English labels', async () => {
    const wrong = textsOf(await loadLabels('en')).filter(([, text]) =>
      [/ — /, /!/, /\bsuccessfully\b/i, FILLER].some((pattern) => pattern.test(text)),
    );
    expect(wrong).toEqual([]);
  });

  // The warning asked to «записати» the transaction, the button under it said «Позначити», and the form an app opens
  // with it is «Зафіксувати повернення»: three names of one step. A transaction that paid a refund after all is
  // another step with a button of its own, «Записати транзакцію, яка його сплатила», and keeps its verb
  it('in Ukrainian has one verb for recording a refund', async () => {
    const { recordFailed, recordFailedHint, ...refund } = (await loadLabels('uk')).refund;
    expect(textsOf(refund).filter(([, text]) => /познач(ити|те)|запиш(іть|ите)/i.test(text))).toEqual([]);
    for (const text of [recordFailed, recordFailedHint]) expect(text).toMatch(/^Записати |запишіть /i);
  });

  it('states that a payment under review is recorded and waiting for the merchant in every language', async () => {
    const expected: Record<string, string> = {
      en: 'Payment recorded, waiting for {merchant}',
      uk: 'Платіж записано, чекає на {merchant}',
      'zh-CN': '付款已记录，等待 {merchant} 决定',
      es: 'Pago registrado, esperando a {merchant}',
      it: 'Pagamento registrato, in attesa di {merchant}',
      de: 'Zahlung erfasst, wartet auf {merchant}',
    };
    for (const [locale, title] of Object.entries(expected)) {
      expect((await loadLabels(locale)).outcome.reviewTitle, locale).toBe(title);
    }
  });
});
