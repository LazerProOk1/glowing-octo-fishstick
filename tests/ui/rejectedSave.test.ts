import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearSave, protectRejectedSave, readSave, writeSave } from '../../src/ui/saveStore';

afterEach(() => vi.unstubAllGlobals());

function store() {
  const values = new Map<string, string>();
  let blockBackups = false;
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (blockBackups && key.startsWith('fishstick.recovery.')) throw Error('QuotaExceeded');
      values.set(key, value);
    },
    removeItem: (key: string) => values.delete(key),
  });
  return { values, full: () => { blockBackups = true; } };
}

describe('preserve a campaign rejected by parsing or by world restore', () => {
  it('lets a new game save but keeps every distinct rejected source byte-for-byte', () => {
    const { values } = store();
    expect(protectRejectedSave('empty')).toBeNull();
    writeSave('world', '{broken');
    expect(protectRejectedSave('world')).toEqual({ text: '{broken', backedUp: true });
    expect(protectRejectedSave('world')?.backedUp).toBe(true);
    expect([...values].filter(([key]) => key.startsWith('fishstick.recovery.'))).toHaveLength(1);
    writeSave('world', 'second rejected payload');
    expect(protectRejectedSave('world')?.backedUp).toBe(true);
    writeSave('world', 'valid new game');
    expect(readSave('world')).toBe('valid new game');
    expect([...values.values()]).toEqual(expect.arrayContaining(['{broken', 'second rejected payload']));
    clearSave('world'); // An explicit restart never erases recovery copies.
    expect(readSave('world')).toBeNull();
    expect([...values.values()]).toEqual(['{broken', 'second rejected payload']);
  });
  it('allows a new session in memory without destroying the only copy when backup storage is full', () => {
    const { full } = store();
    writeSave('full-world', 'precious bytes'); full();
    expect(protectRejectedSave('full-world')).toEqual({ text: 'precious bytes', backedUp: false });
    writeSave('full-world', 'autosave'); clearSave('full-world');
    expect(readSave('full-world')).toBe('precious bytes');
    writeSave('unrelated-world', 'ok');
    expect(readSave('unrelated-world')).toBe('ok');
  });
});
