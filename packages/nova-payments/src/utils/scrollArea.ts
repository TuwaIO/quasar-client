/**
 * @file What scrolls around a step.
 */

/**
 * The element that scrolls around the footer of a step: the pane of the checkout (`[data-novapay-scroll]`), or outside
 * a checkout, as in the refund window, the nearest element that scrolls, which there is the window of Nova.
 *
 * @param footer - The footer.
 * @returns The element, or `null` where only the page scrolls.
 * @internal
 */
export function scrollAreaAround(footer: HTMLElement): HTMLElement | null {
  const pane = footer.closest<HTMLElement>('[data-novapay-scroll]');
  if (pane) return pane;
  let around = footer.parentElement;
  while (around && !/auto|scroll/.test(getComputedStyle(around).overflowY)) around = around.parentElement;
  return around;
}
