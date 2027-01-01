import { expect, it, vi } from 'vitest';

import { OWN, OWN_ADDRESS } from '../testing/invoiceAddressFixture';

// viem is an optional peer: a page that shows QR codes only does not install it, and an import of it breaks its build
const absent = vi.hoisted(() => () => {
  throw new Error('viem is not installed');
});
vi.mock('viem', absent);
vi.mock('viem/accounts', absent);

it('checks the address of an invoice of its own without viem', async () => {
  const { verifyInvoiceAddressWith } = await import('./payee');
  const params = { invoiceAddress: OWN_ADDRESS, chainId: 'eip155:8453' };
  await expect(verifyInvoiceAddressWith(undefined, { ...params, address: OWN })).resolves.toBe(true);
  await expect(verifyInvoiceAddressWith(undefined, { ...params, address: OWN_ADDRESS.record.address })).resolves.toBe(
    false,
  );
});
