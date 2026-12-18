import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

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
});
