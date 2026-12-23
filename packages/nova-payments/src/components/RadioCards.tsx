import { cn } from '@tuwaio/nova-core';
import { Fragment, type KeyboardEvent, type ReactNode, useRef } from 'react';

import { focusRing } from './classes';

/** Props of {@link RadioCards}. @internal */
export interface RadioCardsProps<T> {
  /** Accessible name of the group. */
  label: string;
  /** The options. */
  items: T[];
  /** Key of the selected option. */
  value: string | null;
  /** Key of an option. */
  getKey: (item: T) => string;
  /** Selects an option. */
  onChange: (key: string) => void;
  /** Content of an option. */
  children: (item: T, selected: boolean) => ReactNode;
  /** Classes of the group (its layout). */
  className?: string;
  /** Classes of an option, from whether it is selected and the option. */
  itemClassName?: (selected: boolean, item: T) => string;
  /** Whether an option is only shown: nothing selects it, and its content says why. */
  isDisabled?: (item: T) => boolean;
  /** What stands under an option, outside of it. */
  note?: (item: T) => ReactNode;
}

/**
 * A group of options shown as cards, with the keyboard of radio buttons: the group is one tab stop, the arrow keys
 * (and Home, End) move and select, past the options that are off (WCAG 2.1.1, 4.1.2).
 *
 * @internal
 */
export function RadioCards<T>({
  label,
  items,
  value,
  getKey,
  onChange,
  children,
  className,
  itemClassName,
  isDisabled,
  note,
}: RadioCardsProps<T>) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  // The options the keyboard goes through
  const open = items.flatMap((item, index) => (isDisabled?.(item) ? [] : [index]));
  const selectedIndex = items.findIndex((item) => getKey(item) === value);
  const tabStop = selectedIndex < 0 ? open[0] : selectedIndex;
  const move = (event: KeyboardEvent, index: number) => {
    const at = open.indexOf(index);
    const next = {
      ArrowRight: at + 1,
      ArrowDown: at + 1,
      ArrowLeft: at - 1,
      ArrowUp: at - 1,
      Home: 0,
      End: open.length - 1,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    const target = open[(next + open.length) % open.length];
    onChange(getKey(items[target]));
    refs.current[target]?.focus();
  };
  return (
    <div role="radiogroup" aria-label={label} className={className}>
      {items.map((item, index) => {
        const key = getKey(item);
        const selected = key === value;
        const off = isDisabled?.(item) ?? false;
        return (
          <Fragment key={key}>
            <button
              ref={(node) => {
                refs.current[index] = node;
              }}
              type="button"
              role="radio"
              aria-checked={selected}
              aria-disabled={off || undefined}
              tabIndex={index === tabStop ? 0 : -1}
              onClick={off ? undefined : () => onChange(key)}
              onKeyDown={(event) => move(event, index)}
              className={cn(
                'novapay:rounded-[var(--tuwa-rounded-corners)] novapay:text-left novapay:text-[var(--tuwa-text-primary)] novapay:transition-colors',
                // One border width in both states, the selection adds a ring: choosing does not move the layout
                'novapay:border',
                off
                  ? 'novapay:cursor-not-allowed novapay:border-dashed novapay:border-[var(--tuwa-border-primary)]'
                  : 'novapay:cursor-pointer',
                selected
                  ? 'novapay:border-[var(--tuwa-text-accent)] novapay:bg-[var(--tuwa-bg-primary)] novapay:ring-1 novapay:ring-[var(--tuwa-text-accent)]'
                  : !off &&
                      'novapay:border-[var(--tuwa-border-primary)] novapay:bg-[var(--tuwa-bg-secondary)] novapay:hover:border-[var(--tuwa-border-strong)]',
                focusRing,
                itemClassName?.(selected, item),
              )}
            >
              {children(item, selected)}
            </button>
            {note?.(item)}
          </Fragment>
        );
      })}
    </div>
  );
}
