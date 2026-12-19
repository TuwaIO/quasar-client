/**
 * @file The texts of the Storybook around the pages: the language and theme tools of the toolbar, the note on pages
 * that stay in English and the docs footer. The wording follows `docsLabels` of `@tuwaio/docs-ui`
 * (`1.0.0-feat-payments-alpha.9.90813e3`, packages/docs-ui/src/docsLabels.ts in TuwaIO/docs), which the Storybook
 * cannot import because it is not a dependency here; keep the two in step. Storybook's own interface (sidebar,
 * controls, story names) stays in English.
 */

import type { StorybookLocale } from './locale';

/** Localized accessible names and tooltips for the four states of the theme switch. */
export interface ThemeStateLabels {
  /** Following the OS theme while resolved to dark. */
  systemDark: string;
  /** Following the OS theme while resolved to light. */
  systemLight: string;
  /** Manually pinned to dark. */
  dark: string;
  /** Manually pinned to light. */
  light: string;
}

/** A language in the language tool of the toolbar. */
export interface LocaleOption {
  /** The language. */
  code: StorybookLocale;
  /** The name of the language in that language. */
  label: string;
  /** The short label on the toolbar button. */
  short: string;
}

/** The languages of the language tool, in the order of `DEFAULT_LOCALES` of `@tuwaio/docs-ui`. */
export const LOCALE_OPTIONS: readonly LocaleOption[] = [
  { code: 'en', label: 'English', short: 'EN' },
  { code: 'uk', label: 'Українська', short: 'UK' },
  { code: 'zh-CN', label: '简体中文', short: 'ZH' },
];

/** The slug of a TUWA policy linked from the footer, in the order of `footerPolicies` of `@tuwaio/docs-ui`. */
export type FooterPolicySlug = 'terms' | 'privacy' | 'cookie' | 'security' | 'dpa';

/** The texts of one language. */
export interface StorybookLabels {
  /** Accessible name of the language tool. */
  selectLanguage: string;
  /** Localized accessible names and tooltips for the four states of the theme tool. */
  themeState: ThemeStateLabels;
  /**
   * The note above a docs page that has no translation: the package pages, the API reference and the component pages,
   * whose texts come from the source code.
   */
  englishOnly: string;
  /** The texts of the docs footer. */
  footer: {
    /** Accessible name of the npm and GitHub links. */
    linksAriaLabel: string;
    /** Description of TUWA. */
    description: string;
    /** License notice. */
    license: string;
    /** Accessible name of the policy links. */
    policiesAriaLabel: string;
    /** The link to all policies. */
    allPolicies: string;
    /** Copyright text after the years. */
    copyright: string;
    /** The titles of the policies. */
    policyTitles: Record<FooterPolicySlug, string>;
  };
}

const en: StorybookLabels = {
  selectLanguage: 'Select language',
  themeState: {
    systemDark: 'Theme: follows system (dark)',
    systemLight: 'Theme: follows system (light)',
    dark: 'Theme: dark',
    light: 'Theme: light',
  },
  englishOnly:
    'This page is in English only: package READMEs, the API reference and the component descriptions are generated from the source code and are not translated.',
  footer: {
    linksAriaLabel: 'TUWA on the web',
    description:
      'Open-source TypeScript packages and backend software for self-custodial apps and direct-to-wallet crypto payments on EVM and Solana.',
    license: 'Licensed under Apache 2.0. Open source and free to use.',
    policiesAriaLabel: 'Policies',
    allPolicies: 'All policies',
    copyright: 'All rights reserved.',
    policyTitles: {
      terms: 'Terms of Service',
      privacy: 'Privacy Policy',
      cookie: 'Cookie Policy',
      security: 'Security Policy',
      dpa: 'Data Processing Addendum',
    },
  },
};

const uk: StorybookLabels = {
  selectLanguage: 'Оберіть мову',
  themeState: {
    systemDark: 'Тема: підхоплюється з системи (зараз темна)',
    systemLight: 'Тема: підхоплюється з системи (зараз світла)',
    dark: 'Тема: темна',
    light: 'Тема: світла',
  },
  englishOnly:
    'Ця сторінка доступна лише англійською: README пакетів, довідник API та описи компонентів генеруються з вихідного коду й не перекладаються.',
  footer: {
    linksAriaLabel: 'TUWA в мережі',
    description:
      'Open-source TypeScript пакети та бекенд для self-custodial застосунків і прямих криптоплатежів на гаманець у мережах EVM і Solana.',
    license: 'Ліцензовано під Apache 2.0. Відкритий код та безкоштовне використання.',
    policiesAriaLabel: 'Політики',
    allPolicies: 'Усі політики',
    copyright: 'Усі права захищено.',
    policyTitles: {
      terms: 'Умови надання послуг',
      privacy: 'Політика конфіденційності',
      cookie: 'Політика щодо файлів cookie',
      security: 'Політика безпеки',
      dpa: 'Додаток про обробку даних',
    },
  },
};

const zhCN: StorybookLabels = {
  selectLanguage: '选择语言',
  themeState: {
    systemDark: '主题：跟随系统设置（深色）',
    systemLight: '主题：跟随系统设置（浅色）',
    dark: '主题：深色',
    light: '主题：浅色',
  },
  englishOnly: '本页仅提供英文版：软件包 README、API 参考与组件说明均由源代码生成，不提供翻译。',
  footer: {
    linksAriaLabel: 'TUWA 官方链接',
    description: '面向 EVM 与 Solana 上非托管应用及直达钱包加密支付的开源 TypeScript 包和后端软件。',
    license: '基于 Apache 2.0 协议开源。完全免费使用。',
    policiesAriaLabel: '法律与安全政策',
    allPolicies: '全部政策',
    copyright: '保留所有权利。',
    policyTitles: {
      terms: '服务条款',
      privacy: '隐私政策',
      cookie: 'Cookie 政策',
      security: '安全政策',
      dpa: '数据处理协议（DPA）',
    },
  },
};

/** The {@link StorybookLabels} of every language. */
export const storybookLabels: Readonly<Record<StorybookLocale, StorybookLabels>> = { en, uk, 'zh-CN': zhCN };

/**
 * The language of the TUWA policies for a Storybook language: the policies exist in English and Ukrainian only.
 *
 * @param locale - The language of the Storybook.
 * @returns `uk` for Ukrainian, `en` otherwise.
 */
export function policyLanguageOf(locale: StorybookLocale): 'en' | 'uk' {
  return locale === 'uk' ? 'uk' : 'en';
}
