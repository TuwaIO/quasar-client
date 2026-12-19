import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const REPO_ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const README_PATH = fileURLToPath(new URL('../README.md', import.meta.url));
const readme = () => readFileSync(README_PATH, 'utf8');

describe('nova-payments README', () => {
  it('does not instruct users to install removed @web3icons packages', () => {
    const text = readme();
    expect(text).not.toContain('@web3icons/react');
    expect(text).not.toContain('@web3icons/common');
  });

  it('does not mention removed /relay checkout route or nonexistent ERC-7715 automatic charges', () => {
    const text = readme();
    expect(text).not.toMatch(/ERC-7715|auto-?charge|automatic charges/i);
    expect(text).not.toContain('/checkout/{token}/relay');
    expect(text).not.toContain('`relay`');
  });

  it('documents ./pulsar entry point and non-custodial ephemeral seed wording accurately across repo READMEs', () => {
    const rootReadme = readFileSync(join(REPO_ROOT, 'README.md'), 'utf8');
    expect(rootReadme).toContain('./pulsar');

    const sdkReadme = readFileSync(join(REPO_ROOT, 'packages/quasar-sdk/README.md'), 'utf8');
    expect(sdkReadme).toContain('spending or viewing keys');
    expect(sdkReadme).toContain('encrypted ephemeral seed');
  });

  it('declares sideEffects and Node >=22 engines across published packages', () => {
    const readPkg = (rel: string) =>
      JSON.parse(readFileSync(join(REPO_ROOT, rel), 'utf8')) as {
        sideEffects?: boolean | string[];
        engines?: { node?: string };
      };

    expect(readPkg('package.json').engines?.node).toBe('>=22');
    expect(readPkg('packages/quasar-sdk/package.json')).toMatchObject({
      sideEffects: false,
      engines: { node: '>=22' },
    });
    expect(readPkg('packages/nova-payments/package.json')).toMatchObject({
      sideEffects: ['*.css'],
      engines: { node: '>=22' },
    });
    expect(readPkg('packages/payments-sdk/package.json')).toMatchObject({
      sideEffects: ['*.css'],
      engines: { node: '>=22' },
    });
  });
});
