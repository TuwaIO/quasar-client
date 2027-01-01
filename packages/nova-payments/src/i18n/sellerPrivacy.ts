import { type CheckoutLocale, checkoutLocaleOf } from './locales';

/** The line of the checkout on how the seller uses the data of the buyer, and the words of the link in it. */
export interface SellerPrivacyText {
  /** The line: `{seller}` is the seller as the invoice names them, `{privacy}` the link to its privacy notice. */
  text: string;
  /** The words of the link. */
  link: string;
}

/**
 * Where the buyer reads how the seller uses their data, in each language of the checkout. It is no label, as who sells
 * is none (`SELLER_ROLE`): neither the `labels` of `NovaPaymentsProvider` or of the checkout nor
 * `customization.labels.transform` changes it, so a page that embeds the checkout can neither take it away nor make it
 * say otherwise. A language the package does not have gets the English line.
 */
export const SELLER_PRIVACY: Readonly<Record<CheckoutLocale, SellerPrivacyText>> = {
  en: { text: 'How {seller} uses your data: {privacy}', link: 'privacy notice' },
  uk: {
    text: 'Як продавець {seller} використовує ваші дані: {privacy}',
    link: 'повідомлення про конфіденційність',
  },
  'zh-CN': { text: '{seller} 如何使用您的数据：{privacy}', link: '隐私声明' },
  es: { text: 'Cómo usa tus datos {seller}: {privacy}', link: 'aviso de privacidad' },
  it: { text: 'Come {seller} usa i tuoi dati: {privacy}', link: 'informativa sulla privacy' },
  de: { text: 'Wie {seller} Ihre Daten nutzt: {privacy}', link: 'Datenschutzhinweise' },
};

/**
 * The line of the checkout on how the seller uses the data of the buyer.
 *
 * @param locale - The language of the checkout; one the package does not have gets English.
 * @returns The line and the words of its link.
 */
export function sellerPrivacyText(locale: string | null | undefined): SellerPrivacyText {
  return SELLER_PRIVACY[checkoutLocaleOf(locale) ?? 'en'];
}
