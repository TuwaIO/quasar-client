import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import { storybookLabels } from '../i18n/labels';
import {
  computeTooltipPosition,
  createStorybookThemeController,
  INITIAL_TOOLTIP_STATE,
  isTooltipVisible,
  nextBadgePhase,
  nextThemeValue,
  readStoredThemePreference,
  reduceTooltipState,
  resolveTheme,
  SET_THEME_EVENT,
  SYSTEM_BADGE_PIXELS,
  SYSTEM_BADGE_ROWS,
  THEME_STORAGE_KEY,
  themeSwitchLabel,
  writeStoredThemePreference,
} from './theme';
import { ThemeSwitcher } from './ThemeSwitcher';

const storybookDir = path.dirname(fileURLToPath(import.meta.url));

function createMemoryStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: vi.fn((key: string) => (map.has(key) ? map.get(key)! : null)),
    setItem: vi.fn((key: string, value: string) => {
      map.set(key, String(value));
    }),
    removeItem: vi.fn((key: string) => {
      map.delete(key);
    }),
    snapshot: () => Object.fromEntries(map),
  };
}

function createFakeMediaQuery(initialMatches: boolean) {
  let matches = initialMatches;
  const listeners = new Set<(event: { matches: boolean }) => void>();
  const mql = {
    get matches() {
      return matches;
    },
    addEventListener: vi.fn((_type: string, listener: (event: { matches: boolean }) => void) => {
      listeners.add(listener);
    }),
    removeEventListener: vi.fn((_type: string, listener: (event: { matches: boolean }) => void) => {
      listeners.delete(listener);
    }),
  };
  return {
    matchMedia: vi.fn(() => mql) as unknown as Window['matchMedia'],
    trigger(nextMatches: boolean) {
      matches = nextMatches;
      listeners.forEach((listener) => listener({ matches: nextMatches }));
    },
  };
}

describe('Storybook theme switch state transitions and OS sync', () => {
  it('follows the @tuwaio/docs-ui nextThemeValue cycle across OS themes', () => {
    // OS is dark: system (dark) -> manual light -> system (dark)
    expect(nextThemeValue('dark', 'dark')).toBe('light');
    expect(nextThemeValue('light', 'dark')).toBe('system');

    // OS is light: system (light) -> manual dark -> system (light)
    expect(nextThemeValue('light', 'light')).toBe('dark');
    expect(nextThemeValue('dark', 'light')).toBe('system');

    // Without OS info, flips between light and dark
    expect(nextThemeValue('dark')).toBe('light');
    expect(nextThemeValue('light')).toBe('dark');
  });

  it('defaults to system when storage is empty and handles legacy light/dark values gracefully', () => {
    const empty = createMemoryStorage();
    expect(readStoredThemePreference(empty)).toBe('system');

    const legacyDark = createMemoryStorage({ [THEME_STORAGE_KEY]: 'dark' });
    expect(readStoredThemePreference(legacyDark)).toBe('dark');

    const legacyLight = createMemoryStorage({ [THEME_STORAGE_KEY]: 'light' });
    expect(readStoredThemePreference(legacyLight)).toBe('light');

    const storedSystem = createMemoryStorage({ [THEME_STORAGE_KEY]: 'system' });
    expect(readStoredThemePreference(storedSystem)).toBe('system');

    const invalid = createMemoryStorage({ [THEME_STORAGE_KEY]: 'sepia' });
    expect(readStoredThemePreference(invalid)).toBe('system');

    const throwingStorage = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
      removeItem: () => {
        throw new Error('blocked');
      },
    };
    expect(readStoredThemePreference(throwingStorage)).toBe('system');
    expect(() => writeStoredThemePreference('dark', throwingStorage)).not.toThrow();
    expect(() => writeStoredThemePreference('system', throwingStorage)).not.toThrow();
  });

  it('persists manual preferences and clears the key when returning to system mode', () => {
    const storage = createMemoryStorage();
    writeStoredThemePreference('dark', storage);
    expect(storage.snapshot()).toEqual({ [THEME_STORAGE_KEY]: 'dark' });

    writeStoredThemePreference('light', storage);
    expect(storage.snapshot()).toEqual({ [THEME_STORAGE_KEY]: 'light' });

    writeStoredThemePreference('system', storage);
    expect(storage.snapshot()).toEqual({});
  });

  it('resolves system preference to the active OS theme and preserves manual overrides', () => {
    expect(resolveTheme('system', 'dark')).toBe('dark');
    expect(resolveTheme('system', 'light')).toBe('light');
    expect(resolveTheme('light', 'dark')).toBe('light');
    expect(resolveTheme('dark', 'light')).toBe('dark');
  });

  it('dynamically tracks OS prefers-color-scheme changes in system mode without touching storage', () => {
    const storage = createMemoryStorage();
    const media = createFakeMediaQuery(true);
    const onThemeChange = vi.fn();
    const controller = createStorybookThemeController({
      storage,
      matchMedia: media.matchMedia,
      onThemeChange,
    });

    const listener = vi.fn();
    const unsubscribe = controller.subscribe(listener);

    expect(controller.getSnapshot()).toEqual({
      preference: 'system',
      systemTheme: 'dark',
      resolvedTheme: 'dark',
      isSystem: true,
    });
    expect(storage.setItem).not.toHaveBeenCalled();

    // OS switches from dark to light while following system
    media.trigger(false);
    expect(controller.getSnapshot()).toEqual({
      preference: 'system',
      systemTheme: 'light',
      resolvedTheme: 'light',
      isSystem: true,
    });
    expect(onThemeChange).toHaveBeenCalledWith('light', 'system');
    expect(storage.setItem).not.toHaveBeenCalled();
    expect(listener).toHaveBeenCalledTimes(1);

    // Clicking away from OS light pins manual dark
    controller.toggle();
    expect(controller.getSnapshot()).toEqual({
      preference: 'dark',
      systemTheme: 'light',
      resolvedTheme: 'dark',
      isSystem: false,
    });
    expect(storage.snapshot()).toEqual({ [THEME_STORAGE_KEY]: 'dark' });
    expect(onThemeChange).toHaveBeenLastCalledWith('dark', 'dark');

    // OS changes while pinned to manual dark must NOT override the active theme
    onThemeChange.mockClear();
    media.trigger(true);
    expect(controller.getSnapshot()).toEqual({
      preference: 'dark',
      systemTheme: 'dark',
      resolvedTheme: 'dark',
      isSystem: false,
    });
    expect(onThemeChange).not.toHaveBeenCalled();
    expect(storage.snapshot()).toEqual({ [THEME_STORAGE_KEY]: 'dark' });

    // Next clicks from manual dark (while OS is now dark): -> manual light -> system (dark)
    controller.toggle();
    expect(controller.getSnapshot()).toEqual({
      preference: 'light',
      systemTheme: 'dark',
      resolvedTheme: 'light',
      isSystem: false,
    });
    expect(storage.snapshot()).toEqual({ [THEME_STORAGE_KEY]: 'light' });

    controller.toggle();
    expect(controller.getSnapshot()).toEqual({
      preference: 'system',
      systemTheme: 'dark',
      resolvedTheme: 'dark',
      isSystem: true,
    });
    expect(storage.snapshot()).toEqual({});
    expect(onThemeChange).toHaveBeenLastCalledWith('dark', 'system');

    unsubscribe();
    controller.destroy();
  });
});

describe('7x6 SVG monitor badge, paper-and-ink tooltip, and localized labels', () => {
  it('defines the exact 7x6 monitor bitmap with 22 lit pixels', () => {
    expect(SYSTEM_BADGE_ROWS).toEqual(['#######', '#.....#', '#.....#', '#######', '...#...', '..###..']);
    expect(SYSTEM_BADGE_PIXELS).toHaveLength(22);
    for (const [x, y] of SYSTEM_BADGE_PIXELS) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(7);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(y).toBeLessThan(6);
    }
  });

  it('ships exact localized themeState copy in en, uk, and zh-CN matching @tuwaio/docs-ui', () => {
    expect(storybookLabels.en.themeState).toEqual({
      systemDark: 'Theme: follows system (dark)',
      systemLight: 'Theme: follows system (light)',
      dark: 'Theme: dark',
      light: 'Theme: light',
    });
    expect(storybookLabels.uk.themeState).toEqual({
      systemDark: 'Тема: підхоплюється з системи (зараз темна)',
      systemLight: 'Тема: підхоплюється з системи (зараз світла)',
      dark: 'Тема: темна',
      light: 'Тема: світла',
    });
    expect(storybookLabels['zh-CN'].themeState).toEqual({
      systemDark: '主题：跟随系统设置（深色）',
      systemLight: '主题：跟随系统设置（浅色）',
      dark: '主题：深色',
      light: '主题：浅色',
    });

    for (const locale of ['en', 'uk', 'zh-CN'] as const) {
      const stateLabels = storybookLabels[locale].themeState;
      expect(themeSwitchLabel('dark', true, stateLabels)).toBe(stateLabels.systemDark);
      expect(themeSwitchLabel('light', true, stateLabels)).toBe(stateLabels.systemLight);
      expect(themeSwitchLabel('dark', false, stateLabels)).toBe(stateLabels.dark);
      expect(themeSwitchLabel('light', false, stateLabels)).toBe(stateLabels.light);
    }
  });

  it.each(['en', 'uk', 'zh-CN'] as const)(
    'renders the 22-rect SVG monitor badge and accessible tooltip without native title in %s',
    (locale) => {
      const labels = storybookLabels[locale].themeState;
      const html = renderToStaticMarkup(
        React.createElement(ThemeSwitcher, {
          theme: 'dark',
          system: true,
          onToggle: () => {},
          labels,
        }),
      );

      expect(html).toContain('role="switch"');
      expect(html).toContain('aria-checked="true"');
      expect(html).toContain(`aria-label="${labels.systemDark}"`);
      expect(html).not.toMatch(/<button[^>]*\btitle=/);

      const describedBy = html.match(/aria-describedby="([^"]+)"/)?.[1];
      expect(describedBy).toBeTruthy();
      expect(html).toContain(`id="${describedBy}" role="tooltip"`);
      expect(html).toContain('class="tuwa-theme-switch__tooltip-dot"');
      expect(html).toContain(labels.systemDark);

      expect(html).toContain('viewBox="0 0 7 6"');
      expect(html).toContain('class="tuwa-theme-switch__system-svg"');
      const rects = html.match(/<rect\b[^>]*class="tuwa-theme-switch__system-pixel"/g) ?? [];
      expect(rects).toHaveLength(22);
    },
  );

  it('omits the monitor badge and tooltip dot when pinned to a manual theme', () => {
    const html = renderToStaticMarkup(
      React.createElement(ThemeSwitcher, {
        theme: 'light',
        system: false,
        onToggle: () => {},
        labels: storybookLabels.en.themeState,
      }),
    );

    expect(html).toContain('aria-checked="false"');
    expect(html).toContain(`aria-label="${storybookLabels.en.themeState.light}"`);
    expect(html).not.toContain('tuwa-theme-switch__system-svg');
    expect(html).not.toContain('tuwa-theme-switch__system-pixel');
    expect(html).not.toContain('tuwa-theme-switch__tooltip-dot');
    expect(html).toContain('role="tooltip"');
    expect(html).toContain(storybookLabels.en.themeState.light);
  });

  it('keeps the tooltip visible when hovering button or tooltip and dismisses it on Escape (WCAG 1.4.13)', () => {
    let state = INITIAL_TOOLTIP_STATE;
    expect(isTooltipVisible(state)).toBe(false);

    // Hover button -> visible
    state = reduceTooltipState(state, { type: 'buttonEnter' });
    expect(isTooltipVisible(state)).toBe(true);

    // Move pointer onto tooltip (hoverable) -> remains visible
    state = reduceTooltipState(state, { type: 'tooltipEnter' });
    state = reduceTooltipState(state, { type: 'buttonLeave' });
    expect(isTooltipVisible(state)).toBe(true);

    // Press Escape while hovered -> immediately dismissed
    state = reduceTooltipState(state, { type: 'escape' });
    expect(state.dismissed).toBe(true);
    expect(isTooltipVisible(state)).toBe(false);

    // Leaving tooltip resets dismissed so next hover shows it again
    state = reduceTooltipState(state, { type: 'tooltipLeave' });
    expect(state.dismissed).toBe(false);
    state = reduceTooltipState(state, { type: 'buttonEnter' });
    expect(isTooltipVisible(state)).toBe(true);

    // Keyboard focus-visible -> visible; Escape dismisses; blur clears dismissed
    state = reduceTooltipState(INITIAL_TOOLTIP_STATE, { type: 'focusVisible' });
    expect(isTooltipVisible(state)).toBe(true);
    state = reduceTooltipState(state, { type: 'escape' });
    expect(isTooltipVisible(state)).toBe(false);
    state = reduceTooltipState(state, { type: 'blur' });
    expect(state.dismissed).toBe(false);
    expect(isTooltipVisible(state)).toBe(false);
  });

  it('clamps portal tooltip coordinates inside the viewport on left, right, and narrow screens', () => {
    // Left side of toolbar
    expect(computeTooltipPosition({ left: 120, right: 184, bottom: 36 }, 220, 1280)).toEqual({
      top: 44,
      left: 120,
    });
    // Near right edge of viewport -> right-aligned with switch without overflowing right margin
    expect(computeTooltipPosition({ left: 1200, right: 1264, bottom: 36 }, 240, 1280)).toEqual({
      top: 44,
      left: 1024,
    });
    // Past right margin -> clamped to viewportWidth - tooltipWidth - margin
    expect(computeTooltipPosition({ left: 1230, right: 1294, bottom: 36 }, 240, 1280)).toEqual({
      top: 44,
      left: 1032,
    });
    // Near left edge -> never negative
    expect(computeTooltipPosition({ left: 2, right: 66, bottom: 36 }, 220, 375)).toEqual({
      top: 44,
      left: 8,
    });
  });

  it('skips the fade-out phase when prefers-reduced-motion is active', () => {
    expect(nextBadgePhase(false, true, false)).toBe('entering');
    expect(nextBadgePhase(false, true, true)).toBe('entering');
    expect(nextBadgePhase(true, false, false)).toBe('leaving');
    expect(nextBadgePhase(true, false, true)).toBe('idle');
    expect(nextBadgePhase(true, true, false)).toBeNull();
  });

  it('includes system badge, portal tooltip, tokens, and reduced-motion rules in manager-head.html and wires preview sync', () => {
    const head = readFileSync(path.join(storybookDir, 'manager-head.html'), 'utf8');
    for (const token of [
      '--tuwa-text-primary',
      '--tuwa-border-strong',
      '--tuwa-docs-raised',
      '--tuwa-docs-lit',
      '--tuwa-font-mono',
      '.tuwa-theme-switch-wrap',
      '.tuwa-theme-switch__system',
      '.tuwa-theme-switch__system-svg',
      '.tuwa-theme-switch__system-pixel',
      '.tuwa-theme-switch__system--enter',
      '.tuwa-theme-switch__system--leave',
      '@keyframes tuwa-system-pixel-in',
      '@keyframes tuwa-system-fade-out',
      '.tuwa-theme-switch__tooltip',
      '.tuwa-theme-switch__tooltip::before',
      '.tuwa-theme-switch__tooltip-dot',
      '.tuwa-theme-switch__tooltip--visible',
    ]) {
      expect(head, `manager-head.html missing ${token}`).toContain(token);
    }

    const preview = readFileSync(path.join(storybookDir, 'preview.tsx'), 'utf8');
    expect(preview).toContain('SET_THEME_EVENT');
    expect(preview).toContain('matchMedia');
    expect(SET_THEME_EVENT).toBe('tuwa/set-theme');
  });
});
