/**
 * @file A minimal renderer of a component for tests: the package has no DOM testing library. Mock `react` with
 * `hooks` (keeping the other exports), then call `render` several times and `unmount`. Hooks keep their state between
 * renders in call order, effects compare their dependencies, and `useEffectEvent` returns a stable function that calls
 * the callback of the latest render. This module must not import `react`.
 */

type Slot = { deps?: readonly unknown[]; value?: unknown; cleanup?: unknown; latest?: (...args: unknown[]) => unknown };

// The slots of the component that is mounted, which a test may also fill by calling a hook without `render`, and of any other
// a test mounts beside it under a name of its own
let slots: Slot[] = [];
const mounted = new Map<string, Slot[]>([['only', slots]]);
let index = 0;
let stateSets = 0;
const pendingEffects: Array<() => void> = [];

const depsChanged = (prev: readonly unknown[] | undefined, next: readonly unknown[] | undefined) =>
  !prev || !next || prev.length !== next.length || prev.some((dep, i) => !Object.is(dep, next[i]));

const nextSlot = (): Slot => {
  slots[index] ??= {};
  return slots[index++];
};

/** Hook implementations for the `react` mock. */
export const hooks = {
  useState(initial: unknown) {
    const slot = nextSlot();
    if (!('value' in slot)) slot.value = typeof initial === 'function' ? (initial as () => unknown)() : initial;
    // A function is an updater of the current value, as in React
    return [
      slot.value,
      (next: unknown) => {
        stateSets += 1;
        slot.value = typeof next === 'function' ? (next as (value: unknown) => unknown)(slot.value) : next;
      },
    ];
  },
  useRef(initial: unknown) {
    const slot = nextSlot();
    if (!('value' in slot)) slot.value = { current: initial };
    return slot.value;
  },
  useMemo(factory: () => unknown, deps: readonly unknown[]) {
    const slot = nextSlot();
    if (depsChanged(slot.deps, deps)) {
      slot.value = factory();
      slot.deps = deps;
    }
    return slot.value;
  },
  useCallback(callback: unknown, deps: readonly unknown[]) {
    return hooks.useMemo(() => callback, deps);
  },
  useEffect(effect: () => unknown, deps?: readonly unknown[]) {
    const slot = nextSlot();
    if (depsChanged(slot.deps, deps)) {
      slot.deps = deps;
      pendingEffects.push(() => {
        if (typeof slot.cleanup === 'function') slot.cleanup();
        slot.cleanup = effect();
      });
    }
  },
  // Runs with the other effects after the render: the harness has no paint to come before
  useLayoutEffect(effect: () => unknown, deps?: readonly unknown[]) {
    hooks.useEffect(effect, deps);
  },
  useEffectEvent(callback: (...args: unknown[]) => unknown) {
    const slot = nextSlot();
    slot.latest = callback;
    if (!('value' in slot)) slot.value = (...args: unknown[]) => slot.latest!(...args);
    return slot.value;
  },
  useId() {
    const slot = nextSlot();
    if (!('value' in slot)) slot.value = `id-${index}`;
    return slot.value;
  },
};

/** How often a state was set so far, which makes React render again: the harness renders only when a test does. */
export const timesStateSet = (): number => stateSets;

/**
 * Renders the component (a function component, or the `render` function of a `forwardRef` component) and runs the
 * effects whose dependencies changed.
 *
 * @param component - The component.
 * @param props - Its props.
 * @param name - Tells two components that are mounted at once apart.
 * @returns The rendered element tree.
 */
export function render<P>(component: (props: P, ref?: null) => unknown, props: P, name = 'only'): unknown {
  slots = mounted.get(name) ?? [];
  mounted.set(name, slots);
  index = 0;
  const output = component(props, null);
  while (pendingEffects.length) pendingEffects.shift()!();
  return output;
}

/**
 * Runs the effect cleanups of one component and forgets its state, while the others stay.
 *
 * @param name - The name it was rendered with.
 */
export function unmountOne(name: string): void {
  const its = mounted.get(name) ?? [];
  for (const slot of its) if (typeof slot?.cleanup === 'function') slot.cleanup();
  its.length = 0;
}

/** Runs the effect cleanups and forgets the state. */
export function unmount(): void {
  for (const name of mounted.keys()) unmountOne(name);
  index = 0;
  pendingEffects.length = 0;
}
