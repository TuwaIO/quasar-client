import { afterEach, describe, expect, it, vi } from 'vitest';

import type { CheckoutContextValue } from './checkoutContext';

vi.mock('react', async () => ({
  ...(await vi.importActual<object>('react')),
  ...(await import('../testing/hookHarness')).hooks,
}));

let ctx: CheckoutContextValue;
vi.mock('../hooks/useCheckoutContext', () => ({
  useCheckoutContext: () => ctx,
  useOptionalCheckoutContext: () => ctx,
}));

const { render, unmount } = await import('../testing/hookHarness');
const fixture = await import('../testing/checkoutFixture');
const { defaultLabels } = await import('../i18n');
const { NameTransaction } = await import('./NameTransaction');
const { FooterAction, ScreenError } = await import('./ScreenParts');

const HASH = `0x${'ab'.repeat(32)}`;
const SIGNATURE = '5'.repeat(88);
const FIRST_WALLET = `0x${'2'.repeat(40)}`;
const event = { preventDefault: () => {} };
type Handlers = { onClick: () => void; onChange: (e: unknown) => void; onSubmit: (e: unknown) => void };

function setup(
  family: 'eip155' | 'solana',
  submit = vi.fn(async () => true),
  {
    wallet = { family: 'eip155', address: '0xbuyer' },
    invoice = {},
  }: { wallet?: object | null; invoice?: object } = {},
) {
  ctx = fixture.checkoutContextValue(
    {},
    {
      checkout: {
        ...fixture.checkout,
        invoice: { ...fixture.checkout.invoice, ...invoice },
        quote: { instructions: { family } },
      } as never,
      store: { getState: () => ({ submit }) } as never,
      wallet: wallet as never,
    },
  );
  const open = () => {
    const tree = render(NameTransaction, {});
    (fixture.ofType(tree, FooterAction)[0].props as Handlers).onClick();
  };
  const type = (value: string) => {
    const input = fixture.elements(render(NameTransaction, {})).find((element) => element.type === 'input')!;
    (input.props as Handlers).onChange({ target: { value } });
  };
  const send = async () => {
    const form = fixture.elements(render(NameTransaction, {})).find((element) => element.type === 'form')!;
    (form.props as Handlers).onSubmit(event);
    await vi.waitFor(() => undefined);
    await Promise.resolve();
  };
  const errors = () =>
    fixture.ofType(render(NameTransaction, {}), ScreenError).map((element) => element.props.children);
  return { submit, open, type, send, errors };
}

describe('naming the transaction the wallet shows', () => {
  afterEach(() => unmount());

  it('hands over the hash the buyer names: Quasar reads it from the chain, naming it proves nothing', async () => {
    const { submit, open, type, send } = setup('eip155');
    open();
    type(` ${HASH} `);
    await send();
    expect(submit).toHaveBeenCalledWith({ txKey: HASH, from: '0xbuyer' });
  });

  // Paid by a QR code there is no payer in the price: without a sender Quasar refused the hash, and the money of the
  // transfer stayed with nobody knowing of it
  it.each([
    [
      'the wallet that paid a part of the invoice, with none connected',
      { wallet: null, invoice: { originWallet: `eip155:8453:${FIRST_WALLET}` } },
      FIRST_WALLET,
    ],
    [
      'the wallet the last payment came from, with none connected',
      {
        wallet: null,
        invoice: {
          payments: [
            { txKey: '0x1', chainId: 'eip155:8453', from: '0xolder' },
            { txKey: '0x2', chainId: 'eip155:8453', from: '0xlast' },
          ],
        },
      },
      '0xlast',
    ],
    ['nobody, when nothing says who sent it', { wallet: null }, undefined],
  ])('names %s', async (_name, page, from) => {
    const { submit, open, type, send } = setup('eip155', undefined, page);
    open();
    type(HASH);
    await send();
    expect(submit).toHaveBeenCalledWith({ txKey: HASH, ...(from && { from }) });
  });

  it('never names an EVM wallet as the sender of a Solana transaction', async () => {
    const { submit, open, type, send } = setup('solana', undefined, {
      invoice: { payments: [{ txKey: '3'.repeat(88), chainId: 'solana:mainnet', from: 'SoLanaPayer' }] },
    });
    open();
    type(SIGNATURE);
    await send();
    expect(submit).toHaveBeenCalledWith({ txKey: SIGNATURE, from: 'SoLanaPayer' });
  });

  it('asks nothing of Quasar for what is no transaction of this network', async () => {
    const { submit, open, type, send, errors } = setup('solana');
    open();
    type(HASH);
    await send();
    expect(submit).not.toHaveBeenCalled();
    expect(errors()).toEqual([defaultLabels.outcome.nameHashInvalid]);
  });

  it('says so when Quasar does not record it, in the language of the checkout', async () => {
    const { open, type, send, errors } = setup(
      'eip155',
      vi.fn(async () => false),
    );
    open();
    type(HASH);
    await send();
    expect(errors()).toEqual([defaultLabels.outcome.nameHashRefused]);
  });

  it('shows nothing without a locked price, as Quasar records a transaction only then', () => {
    ctx = fixture.checkoutContextValue({}, { checkout: { ...fixture.checkout, quote: null } as never });
    expect(render(NameTransaction, {})).toBeNull();
  });
});
