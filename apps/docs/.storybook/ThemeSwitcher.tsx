/**
 * @file The 3-state theme switch of `@tuwaio/docs-ui@1.0.0-feat-payments-alpha.9.90813e3` ported 1-to-1 for the
 * Storybook manager toolbar (its stylesheet lives in `manager-head.html`).
 *
 * The paper-and-ink tooltip is portaled to `document.body` with fixed viewport-clamped coordinates because Storybook's
 * top toolbar (`Bar`) sets `overflow-y: hidden` at 40 px height, which would otherwise clip any absolutely positioned
 * dropdown or tooltip below the button.
 */

import React, {
  type CSSProperties,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';

import type { ThemeStateLabels } from '../i18n/labels';
import {
  type BadgePhase,
  computeTooltipPosition,
  INITIAL_TOOLTIP_STATE,
  isTooltipVisible,
  nextBadgePhase,
  reduceTooltipState,
  SYSTEM_BADGE_PIXELS,
  themeSwitchLabel,
} from './theme';

const cls = (...names: Array<string | false | null | undefined>) => names.filter(Boolean).join(' ');

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
}

function supportsHover(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return true;
  return !window.matchMedia('(hover: none)').matches;
}

type Pixel = readonly [x: number, y: number, mark?: 'twinkle' | 'tl' | 'tr' | 'bl' | 'br'];

// The pixels of a 7 × 7 grid: a crescent moon with two stars that twinkle, and a sun with a round disc and eight rays
// prettier-ignore
const MOON: Pixel[] = [
  [2, 0], [3, 0], [4, 0],
  [1, 1], [2, 1], [3, 1],
  [0, 2], [1, 2], [2, 2],
  [0, 3], [1, 3], [2, 3],
  [0, 4], [1, 4], [2, 4],
  [1, 5], [2, 5], [3, 5],
  [2, 6], [3, 6], [4, 6],
  [6, 0, 'twinkle'], [5, 3, 'twinkle'],
];

// prettier-ignore
const SUN: Pixel[] = [
  [2, 2, 'tl'], [3, 2], [4, 2, 'tr'],
  [2, 3], [3, 3], [4, 3],
  [2, 4, 'bl'], [3, 4], [4, 4, 'br'],
  [3, 0], [5, 1], [6, 3], [5, 5], [3, 6], [1, 5], [0, 3], [1, 1],
];

// In the order of their angle around the centre, so each pixel travels a short way to the other picture
const byAngle = (pixels: Pixel[]) =>
  [...pixels].sort(([ax, ay], [bx, by]) => Math.atan2(ay - 3, ax - 3) - Math.atan2(by - 3, bx - 3));
const MOON_PATH = byAngle(MOON);
const SUN_PATH = byAngle(SUN);
const PIXEL_COUNT = Math.max(MOON_PATH.length, SUN_PATH.length);

/** Props of {@link ThemeSwitcher}. */
export interface ThemeSwitcherProps {
  /** Resolved theme (`'dark'` selects the moon, `'light'` selects the sun). */
  theme: 'light' | 'dark';
  /** Whether the site follows the operating-system theme; renders the 7 × 6 pixel monitor badge on the knob. */
  system?: boolean;
  /** Called when the switch is clicked. */
  onToggle: () => void;
  /** Accessible name of the switch button; defaults to {@link themeSwitchLabel}. */
  ariaLabel?: string;
  /** Tooltip text rendered in the paper-and-ink tooltip; defaults to the computed accessible label. */
  title?: string;
  /** Localized state labels for the four theme states. */
  labels?: ThemeStateLabels;
}

/**
 * The TUWA pixel sun/moon theme switch with the 7 × 6 SVG monitor badge in system mode and a WCAG 1.4.13
 * paper-and-ink tooltip portaled out of Storybook's clipped toolbar.
 */
export function ThemeSwitcher({ theme, system = false, onToggle, ariaLabel, title, labels }: ThemeSwitcherProps) {
  const tooltipId = useId();
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const tooltipRef = useRef<HTMLSpanElement | null>(null);

  // The first render places the knob without moving it; the moves of later toggles play
  const [moved, setMoved] = useState(false);
  const [prevSystem, setPrevSystem] = useState(system);
  const [badgePhase, setBadgePhase] = useState<BadgePhase>('idle');
  const [tooltipState, dispatchTooltip] = useReducer(reduceTooltipState, INITIAL_TOOLTIP_STATE);
  const [tooltipPos, setTooltipPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });

  const transitionPhase = nextBadgePhase(prevSystem, system, prefersReducedMotion());
  if (transitionPhase !== null) {
    setPrevSystem(system);
    setBadgePhase(transitionPhase);
  }

  useEffect(() => {
    if (badgePhase !== 'leaving') return;
    // Safety cleanup if animationend does not fire (for example when reduced motion is enabled mid-fade)
    const timer = window.setTimeout(() => setBadgePhase('idle'), 220);
    return () => window.clearTimeout(timer);
  }, [badgePhase]);

  const tooltipVisible = isTooltipVisible(tooltipState);

  const updateTooltipPosition = useCallback(() => {
    const button = buttonRef.current;
    if (!button || typeof window === 'undefined') return;
    const rect = button.getBoundingClientRect();
    const tooltipWidth = tooltipRef.current?.getBoundingClientRect().width ?? 0;
    setTooltipPos(computeTooltipPosition(rect, tooltipWidth, window.innerWidth));
  }, []);

  // Re-measure whenever the tooltip opens or its localized label text changes length
  const isDark = theme === 'dark';
  const pixels = isDark ? MOON_PATH : SUN_PATH;
  const computedLabel = ariaLabel ?? themeSwitchLabel(theme, system, labels);
  const tooltipText = title ?? computedLabel;
  const showBadge = system || badgePhase === 'leaving';

  useLayoutEffect(() => {
    if (!tooltipVisible) return;
    updateTooltipPosition();
  }, [tooltipVisible, tooltipText, updateTooltipPosition]);

  // WCAG 1.4.13: Escape dismisses the tooltip even when hovered without keyboard focus on the button;
  // scroll/resize keeps fixed portal coordinates aligned with the toolbar button.
  useEffect(() => {
    if (!tooltipVisible || typeof window === 'undefined') return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        dispatchTooltip({ type: 'escape' });
      }
    };
    const onViewportChange = () => updateTooltipPosition();
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('scroll', onViewportChange, true);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onViewportChange);
      window.removeEventListener('scroll', onViewportChange, true);
    };
  }, [tooltipVisible, updateTooltipPosition]);

  const usePortal = typeof document !== 'undefined' && Boolean(document.body);

  const tooltipNode = (
    <span
      ref={tooltipRef}
      id={tooltipId}
      role="tooltip"
      className={cls('tuwa-theme-switch__tooltip', tooltipVisible && 'tuwa-theme-switch__tooltip--visible')}
      style={usePortal ? { top: tooltipPos.top, left: tooltipPos.left } : undefined}
      onMouseEnter={() => {
        if (supportsHover()) dispatchTooltip({ type: 'tooltipEnter' });
      }}
      onMouseLeave={() => dispatchTooltip({ type: 'tooltipLeave' })}
    >
      {system && <span aria-hidden="true" className="tuwa-theme-switch__tooltip-dot" />}
      {tooltipText}
    </span>
  );

  return (
    <span
      className={cls('tuwa-theme-switch-wrap', tooltipState.dismissed && 'tuwa-theme-switch-wrap--dismissed')}
      onMouseLeave={() => dispatchTooltip({ type: 'buttonLeave' })}
    >
      <button
        ref={buttonRef}
        type="button"
        role="switch"
        aria-checked={isDark}
        aria-label={computedLabel}
        aria-describedby={tooltipId}
        onMouseEnter={() => {
          if (!supportsHover()) return;
          updateTooltipPosition();
          dispatchTooltip({ type: 'buttonEnter' });
        }}
        onFocus={(event) => {
          let isFocusVisible = true;
          try {
            isFocusVisible = event.currentTarget.matches(':focus-visible');
          } catch {
            // Environments without :focus-visible selector support default to visible
          }
          if (isFocusVisible) {
            updateTooltipPosition();
            dispatchTooltip({ type: 'focusVisible' });
          }
        }}
        onBlur={() => dispatchTooltip({ type: 'blur' })}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            dispatchTooltip({ type: 'escape' });
          }
        }}
        onClick={() => {
          setMoved(true);
          onToggle();
        }}
        className={cls(
          'tuwa-theme-switch tuwa-switch-appear',
          isDark ? 'tuwa-theme-switch--dark' : 'tuwa-theme-switch--light',
        )}
      >
        <span
          aria-hidden="true"
          className={cls(
            'tuwa-theme-switch__knob',
            moved && (isDark ? 'tuwa-theme-switch__knob--to-dark' : 'tuwa-theme-switch__knob--to-light'),
          )}
        >
          <span className="tuwa-theme-switch__glow tuwa-theme-switch__glow--top" />
          <span className="tuwa-theme-switch__glow tuwa-theme-switch__glow--bottom" />
          <span className="tuwa-theme-switch__pixels">
            {Array.from({ length: PIXEL_COUNT }, (_, index) => {
              const pixel = pixels[index];
              const mark = pixel?.[2];
              return (
                <span
                  key={index}
                  className={cls(
                    'tuwa-theme-switch__pixel',
                    mark === 'twinkle' && 'tuwa-theme-switch__pixel--twinkle',
                    mark && mark !== 'twinkle' && `tuwa-theme-switch__pixel--${mark}`,
                  )}
                  style={
                    {
                      '--x': pixel ? pixel[0] : 3,
                      '--y': pixel ? pixel[1] : 3,
                      '--delay': `${index * 14}ms`,
                      '--twinkle-delay': `${(index % 4) * 600}ms`,
                      opacity: pixel ? 1 : 0,
                    } as CSSProperties
                  }
                />
              );
            })}
          </span>
          {/* A satellite around the moon, a planet around the sun, on a tilted orbit, for a moment after a change */}
          <span className="tuwa-theme-switch__orbit">
            <span className="tuwa-theme-switch__orbiter" />
          </span>
          {showBadge && (
            <span
              className={cls(
                'tuwa-theme-switch__system',
                badgePhase === 'entering' && 'tuwa-theme-switch__system--enter',
                badgePhase === 'leaving' && 'tuwa-theme-switch__system--leave',
              )}
              onAnimationEnd={badgePhase === 'leaving' ? () => setBadgePhase('idle') : undefined}
            >
              {/* Inline SVG rects avoid Blink subpixel rounding gaps on fractional pixel steps */}
              <svg viewBox="0 0 7 6" aria-hidden="true" className="tuwa-theme-switch__system-svg">
                {SYSTEM_BADGE_PIXELS.map(([x, y], index) => (
                  <rect
                    key={index}
                    className="tuwa-theme-switch__system-pixel"
                    x={x}
                    y={y}
                    width={1.04}
                    height={1.04}
                    fill="currentColor"
                    style={{ '--delay': `${index * 14}ms` } as CSSProperties}
                  />
                ))}
              </svg>
            </span>
          )}
        </span>
      </button>
      {usePortal ? createPortal(tooltipNode, document.body) : tooltipNode}
    </span>
  );
}
