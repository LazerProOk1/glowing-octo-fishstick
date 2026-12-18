import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const base = readFileSync(new URL('../../src/ui/styles.css', import.meta.url), 'utf8');
const ink = readFileSync(new URL('../../src/ui/atlasStyle.css', import.meta.url), 'utf8');

function token(css: string, key: string): number[] {
  const match = new RegExp('--' + key + ': (#[0-9a-f]{6});').exec(css);
  if (!match?.[1]) throw Error('Missing solid colour: ' + key);
  return [1, 3, 5].map(i => parseInt(match[1]!.slice(i, i + 2), 16) / 255);
}

function luminance(c: readonly number[]): number {
  const weights = [0.2126, 0.7152, 0.0722];
  return c.reduce((v, x, i) => v + weights[i]! * (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4), 0);
}

describe('atlas UI labels', () => {
  const bronze = ink.slice(ink.indexOf('[data-atlas-era="bronze"]'));
  const iron = ink.slice(ink.indexOf('[data-atlas-era="iron"]'));
  for (const [name, panel, tokens] of [['classic', base, base], ['stone', ink, ink], ['bronze', bronze, ink], ['iron', iron, ink]] as const) {
    it('keeps faint labels readable even on the lightest map under ' + name + ' panels', () => {
      const blend = /--panel: rgba\(([^)]+)\)/.exec(panel)?.[1]?.split(',').map(Number);
      if (!blend || blend.length !== 4) throw Error('Missing translucent panel colour: ' + name);
      const opacity = blend[3]!;
      const worst = blend.slice(0, 3).map(channel => channel / 255 * opacity + 1 - opacity);
      const ratio = (luminance(token(tokens, 'text-faint')) + 0.05) / (luminance(worst) + 0.05);
      expect(ratio).toBeGreaterThanOrEqual(4.5);
    });
  }
});
