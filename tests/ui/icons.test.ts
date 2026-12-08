import { afterEach, describe, expect, it, vi } from 'vitest';
import { ICON_URLS, icon, type IconName } from '../../src/ui/icons';

const ALL_ICONS: IconName[] = [
  'population', 'food', 'wood', 'stone',
  'farm', 'sawmill', 'quarry', 'housing', 'granary',
  'winter', 'spring', 'summer', 'autumn',
  'famine', 'disease', 'built', 'town', 'journal', 'scout', 'explore', 'settlers', 'authority', 'way-fields', 'way-herds', 'way-forage', 'way-fish', 'find-copper', 'find-flint', 'find-salt', 'find-amber', 'find-obsidian', 'goals', 'choice', 'users-three', 'sword',
];

describe('icons', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('registers static URLs for all 35 icons', () => {
    expect(Object.keys(ICON_URLS).sort()).toEqual([...ALL_ICONS].sort());
    for (const name of ALL_ICONS) {
      expect(ICON_URLS[name]).toContain(`${name}.svg`);
    }
  });

  it('creates an aria-hidden span with icon classes and --icon CSS variable', () => {
    const attrs = new Map<string, string>();
    const vars = new Map<string, string>();
    const node = {
      className: '',
      setAttribute: (k: string, v: string) => attrs.set(k, v),
      style: { setProperty: (k: string, v: string) => vars.set(k, v) },
    };
    vi.stubGlobal('document', { createElement: () => node });

    const el = icon('winter', 'topbar__season-icon');
    expect(el).toBe(node);
    expect(node.className).toBe('icon topbar__season-icon');
    expect(attrs.get('aria-hidden')).toBe('true');
    expect(vars.get('--icon')).toBe(`url("${ICON_URLS.winter}")`);

    icon('food');
    expect(node.className).toBe('icon');
  });
});
