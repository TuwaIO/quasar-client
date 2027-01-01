import { afterEach, describe, expect, it, vi } from 'vitest';

import { scrollAreaAround } from './scrollArea';

/** An element as the search reads it: how it overflows, what is around it, and the marker of a checkout pane. */
const element = (overflowY: string, parentElement: unknown = null, pane: unknown = null) =>
  ({ overflowY, parentElement, closest: () => pane }) as unknown as HTMLElement;

afterEach(() => void vi.unstubAllGlobals());

// The footer of a step stays at the bottom while the step scrolls under it, and the area keeps a focused field clear of
// it. The refund window has no pane of its own: on a phone its longest step put the field a merchant types in under the
// footer
describe('what scrolls around the footer of a step', () => {
  const styles = () => vi.stubGlobal('getComputedStyle', (node: { overflowY: string }) => node);

  it('is the pane of the checkout, whatever scrolls inside it', () => {
    styles();
    const pane = element('auto');
    expect(scrollAreaAround(element('visible', element('auto'), pane))).toBe(pane);
  });

  it.each(['auto', 'scroll'])('is the nearest element that scrolls (%s) outside a checkout', (overflowY) => {
    styles();
    const dialog = element(overflowY, element('auto'));
    expect(scrollAreaAround(element('visible', element('hidden', dialog)))).toBe(dialog);
  });

  it('is nothing where only the page scrolls', () => {
    styles();
    expect(scrollAreaAround(element('auto', element('visible', element('hidden'))))).toBeNull();
  });
});
