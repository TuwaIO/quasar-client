import { describe, expect, it } from 'vitest';

import { storybookLabels } from './labels';
import { readUrlLocale } from './locale';

const windowAt = (search: string, parentSearch = '') =>
  ({ location: { search }, parent: { location: { search: parentSearch } } }) as unknown as Window;

describe('the language in the URL', () => {
  it('reads the language a link names, in the manager and in the iframe of a story', () => {
    expect(readUrlLocale(windowAt('?path=/docs/x&lang=uk'))).toBe('uk');
    expect(readUrlLocale(windowAt('?id=x', '?path=/docs/x&lang=zh-CN'))).toBe('zh-CN');
  });

  it('names no language without the parameter or with an unknown one', () => {
    expect(readUrlLocale(windowAt('?path=/docs/x'))).toBeNull();
    expect(readUrlLocale(windowAt('?lang=de'))).toBeNull();
  });

  it('keeps working when the Storybook is embedded in a page of another origin', () => {
    const embedded = {
      location: { search: '' },
      get parent(): never {
        throw new Error('blocked');
      },
    } as unknown as Window;
    expect(readUrlLocale(embedded)).toBeNull();
  });
});

describe('docs footer labels', () => {
  it('uses the payments-ready footer tagline and official policy titles across en, uk and zh-CN', () => {
    expect(storybookLabels.en.footer.description).toBe(
      'Open-source TypeScript packages and backend software for self-custodial apps and direct-to-wallet crypto payments on EVM and Solana.',
    );
    expect(storybookLabels.uk.footer.description).toBe(
      'Open-source TypeScript пакети та бекенд для self-custodial застосунків і прямих криптоплатежів на гаманець у мережах EVM і Solana.',
    );
    expect(storybookLabels['zh-CN'].footer.description).toBe(
      '面向 EVM 与 Solana 上非托管应用及直达钱包加密支付的开源 TypeScript 包和后端软件。',
    );
    expect(storybookLabels['zh-CN'].footer.description).not.toContain('自托管应用');
    expect(storybookLabels.uk.footer.policyTitles).toMatchObject({
      terms: 'Умови надання послуг',
      cookie: 'Політика щодо файлів cookie',
      dpa: 'Додаток про обробку даних',
    });
    expect(storybookLabels['zh-CN'].footer.policyTitles.dpa).toBe('数据处理协议（DPA）');
  });
});
