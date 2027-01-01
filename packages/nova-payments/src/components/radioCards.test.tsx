import type { ReactElement, ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('react', async () => ({
  ...(await vi.importActual<object>('react')),
  ...(await import('../testing/hookHarness')).hooks,
}));

const { render } = await import('../testing/hookHarness');
const fixture = await import('../testing/checkoutFixture');
const { RadioCards } = await import('./RadioCards');

type Props = Record<string, unknown>;
const ITEMS = ['first', 'closed', 'third', 'fourth'];

const cards = (extra: Props = {}) => {
  const onChange = vi.fn();
  const tree = render(RadioCards<string>, {
    label: 'Options',
    items: ITEMS,
    value: null,
    getKey: (item: string) => item,
    onChange,
    isDisabled: (item: string) => item === 'closed',
    children: (item: string): ReactNode => item,
    ...extra,
  });
  const radios = fixture.elements(tree).filter((element) => element.props.role === 'radio') as ReactElement<Props>[];
  /** What a key selects from the option at an index. */
  const press = (index: number, key: string) => {
    onChange.mockClear();
    const preventDefault = vi.fn();
    (radios[index].props.onKeyDown as (event: unknown) => void)({ key, preventDefault });
    return onChange.mock.calls[0]?.[0] as string | undefined;
  };
  return { tree, radios, onChange, press };
};

describe('option cards', () => {
  it('are one tab stop, at the selected option, or the first that can be selected', () => {
    const stops = (extra?: Props) => cards(extra).radios.map((radio) => radio.props.tabIndex);
    expect(stops()).toEqual([0, -1, -1, -1]);
    expect(stops({ value: 'third' })).toEqual([-1, -1, 0, -1]);
    expect(stops({ isDisabled: (item: string) => item === 'first' })).toEqual([-1, 0, -1, -1]);
  });

  it('go from one that can be selected to the next, round the ends', () => {
    const { press } = cards();
    expect(press(0, 'ArrowDown')).toBe('third');
    expect(press(2, 'ArrowUp')).toBe('first');
    expect(press(3, 'ArrowRight')).toBe('first');
    expect(press(0, 'ArrowLeft')).toBe('fourth');
    expect([press(3, 'Home'), press(0, 'End')]).toEqual(['first', 'fourth']);
    expect(press(0, 'a')).toBeUndefined();
  });

  // It stays on the page, as a screen reader has to read why it is off
  it('show one that is off, and select it by nothing', () => {
    const { radios, onChange } = cards();
    expect(radios[1].props).toMatchObject({ 'aria-disabled': true, 'aria-checked': false });
    expect(radios[0].props['aria-disabled']).toBeUndefined();
    (radios[1].props.onClick as (() => void) | undefined)?.();
    expect(onChange).not.toHaveBeenCalled();
    (radios[2].props.onClick as () => void)();
    expect(onChange).toHaveBeenCalledWith('third');
  });

  it('keep a note under an option out of the option', () => {
    const { tree, radios } = cards({ note: (item: string) => (item === 'closed' ? 'a note' : null) });
    expect(fixture.text(tree)).toContain('a note');
    expect(radios.map((radio) => fixture.text(radio))).toEqual(ITEMS);
  });
});
