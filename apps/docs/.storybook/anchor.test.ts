import { readFileSync } from 'node:fs';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HOLD_MS, holdAnchor } from './anchor';

/** A page of the docs in its frame, with one part, whose address is that of the window around it. */
function pageAt(hash: string | (() => never)) {
  const observers: { grow: () => void; watched: unknown[]; on: boolean }[] = [];
  const listeners = new Map<string, () => void>();
  const docs = { id: 'storybook-docs' };
  const part = {
    closest: (selector: string) => (selector === '#storybook-docs' ? docs : null),
    scrollIntoView: vi.fn(),
  };
  const view = {
    parent: {
      get location() {
        return { hash: typeof hash === 'string' ? hash : hash() };
      },
    },
    document: { body: {}, getElementById: (id: string) => (id === 'webhook-relay' || id === '🚀-usage' ? part : null) },
    ResizeObserver: class {
      private readonly observer;
      constructor(grow: () => void) {
        this.observer = { grow, watched: [] as unknown[], on: true };
        observers.push(this.observer);
      }
      observe(target: unknown) {
        this.observer.watched.push(target);
        // A browser reports the size once at the start
        this.observer.grow();
      }
      disconnect() {
        this.observer.on = false;
      }
    },
    addEventListener: (name: string, listener: () => void) => listeners.set(name, listener),
    removeEventListener: (name: string) => listeners.delete(name),
    setTimeout: (callback: () => void, delay: number) => setTimeout(callback, delay),
    clearTimeout: (timer: ReturnType<typeof setTimeout>) => clearTimeout(timer),
  } as unknown as Window & typeof globalThis;
  const grow = () => observers.filter(({ on }) => on).forEach((observer) => observer.grow());
  return { view, part, docs, observers, listeners, grow };
}

describe('an address with an anchor', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('leads to its part at once, and again each time the page above it grows', () => {
    const { view, part, docs, observers, grow } = pageAt('#webhook-relay');
    holdAnchor(view);
    expect(observers[0]!.watched).toEqual([docs]);
    expect(part.scrollIntoView).toHaveBeenCalledTimes(1);
    grow();
    vi.advanceTimersByTime(HOLD_MS - 1);
    grow();
    expect(part.scrollIntoView).toHaveBeenCalledTimes(3);
    // At once: a smooth scroll would still be on its way when the page grows again
    expect(part.scrollIntoView).toHaveBeenLastCalledWith({ block: 'start', behavior: 'instant' });
  });

  it('runs on every page of the docs, and stops a heading clear of the edge of the page', () => {
    const read = (file: string) => readFileSync(new URL(file, import.meta.url), 'utf8');
    const container = read('./preview.tsx').split('const ThemedDocsContainer = ')[1]!.split('\n};\n')[0]!;
    expect(container).toContain('useEffect(() => holdAnchor(), []);');
    expect(read('../src/styles/app.css')).toMatch(
      /#storybook-docs :is\(h1, [^)]*\)\[id\] \{\s*scroll-margin-top: \d+px;/,
    );
  });

  it.each(['wheel', 'touchstart', 'pointerdown', 'keydown'])('lets the reader go: %s', (name) => {
    const { view, part, listeners, grow } = pageAt('#webhook-relay');
    holdAnchor(view);
    listeners.get(name)!();
    grow();
    expect(part.scrollIntoView).toHaveBeenCalledTimes(1);
    expect(listeners.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('ends by itself after a while, and when the page is left', () => {
    const waited = pageAt('#webhook-relay');
    holdAnchor(waited.view);
    vi.advanceTimersByTime(HOLD_MS);
    waited.grow();
    expect(waited.part.scrollIntoView).toHaveBeenCalledTimes(1);
    expect(waited.listeners.size).toBe(0);

    const left = pageAt('#webhook-relay');
    holdAnchor(left.view)();
    left.grow();
    expect(left.part.scrollIntoView).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('reads an anchor with other letters than Latin ones', () => {
    const { view, part } = pageAt(`#${encodeURIComponent('🚀-usage')}`);
    holdAnchor(view);
    expect(part.scrollIntoView).toHaveBeenCalledTimes(1);
  });

  it.each<[string, string | (() => never)]>([
    ['without an anchor', ''],
    ['with one the page does not have', '#nothing-like-this'],
    ['with one that is no valid text', '#%E0%A4%A'],
    [
      'that the page may not read',
      () => {
        throw new Error('Blocked a frame from accessing a cross-origin frame');
      },
    ],
  ])('changes nothing %s', (_name, hash) => {
    const { view, part, observers, listeners } = pageAt(hash);
    expect(() => holdAnchor(view)()).not.toThrow();
    expect(part.scrollIntoView).not.toHaveBeenCalled();
    expect(observers).toHaveLength(0);
    expect(listeners.size).toBe(0);
  });
});
