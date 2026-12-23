/**
 * @file Where an address with an anchor leads in the docs (`…--docs#webhook-relay`).
 *
 * Storybook aims at the part once, 200ms after it has drawn the page. The code blocks come later: their highlighter is a
 * script of its own, and each block is empty until it has loaded. On a page with many of them the part had moved down by
 * then, by two screens on the page of the Quasar SDK.
 */

/** How long a page is given to grow to its height: the highlighter takes seconds on a slow network. */
export const HOLD_MS = 10_000;

/** What a reader does to go elsewhere on the page. */
const READER_EVENTS = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;

/** The part the address names. The address is that of the window around the page: the page itself is in a frame. */
function partOf(view: Window): HTMLElement | null {
  try {
    const { hash } = view.parent.location;
    return hash ? view.document.getElementById(decodeURIComponent(hash.slice(1))) : null;
  } catch {
    // The docs in a frame of another site, which keeps its address to itself, or an anchor that is no valid text
    return null;
  }
}

/**
 * Goes to the part the address names and stays there while the page grows, until the reader moves, or for
 * {@link HOLD_MS}. An address without an anchor, or with one the page does not have, changes nothing.
 *
 * Side effects: scrolls the window, watches the size of the page and listens for the input of the reader, until it ends.
 *
 * @param view - The window of the page.
 * @returns Ends it, for a page that is left.
 */
export function holdAnchor(view: Window & typeof globalThis = window): () => void {
  const part = partOf(view);
  if (!part) return () => undefined;

  const growth = new view.ResizeObserver(() => part.scrollIntoView({ block: 'start', behavior: 'instant' }));
  const release = () => {
    growth.disconnect();
    view.clearTimeout(timer);
    for (const name of READER_EVENTS) view.removeEventListener(name, release);
  };
  const timer = view.setTimeout(release, HOLD_MS);
  for (const name of READER_EVENTS) view.addEventListener(name, release, { passive: true });
  growth.observe(part.closest('#storybook-docs') ?? view.document.body);
  return release;
}
