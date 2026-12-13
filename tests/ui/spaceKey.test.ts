import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Space always toggles pause (hotkeys.ts drops button focus). Panels must not grab it: a focused
// button would swallow Space and press itself again instead of pausing (author report, twice).
const UI_DIR = join(process.cwd(), 'src', 'ui');

describe('Space key ownership', () => {
  it('only hotkeys.ts handles Space in src/ui', () => {
    const offenders = readdirSync(UI_DIR)
      .filter((f) => f.endsWith('.ts') && f !== 'hotkeys.ts')
      .filter((f) => /code === 'Space'/.test(readFileSync(join(UI_DIR, f), 'utf8')));
    expect(offenders).toEqual([]);
  });
});
