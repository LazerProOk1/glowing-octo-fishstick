const PREFIX = 'fishstick.save.';
const RECOVERY = 'fishstick.recovery.';
const locked = new Set<string>();

export interface RejectedSave { text: string; backedUp: boolean }

/** Called only when a campaign cannot be restored, never during a normal autosave.
 * Deduplicate identical backups; never overwrite another recovery slot.
 */
export function protectRejectedSave(worldKey: string): RejectedSave | null {
  const text = readSave(worldKey);
  if (text === null) return null;
  try {
    for (let slot = 0; ; slot++) {
      const key = RECOVERY + slot + ':' + worldKey;
      const previous = localStorage.getItem(key);
      if (previous !== null && previous !== text) continue;
      if (previous === null) localStorage.setItem(key, text);
      locked.delete(worldKey);
      return { text, backedUp: true };
    }
  } catch {
    // The original stays in its own slot. The player can still play and export it.
    locked.add(worldKey);
    return { text, backedUp: false };
  }
}

/** localStorage access that never throws (private mode, quota). */
export function writeSave(worldKey: string, text: string): void {
  if (locked.has(worldKey)) return;
  try {
    localStorage.setItem(PREFIX + worldKey, text);
  } catch (err) {
    console.warn('Could not write the save', err);
  }
}

export function readSave(worldKey: string): string | null {
  try {
    return localStorage.getItem(PREFIX + worldKey);
  } catch (err) {
    console.warn('Could not read the save', err);
    return null;
  }
}

export function clearSave(worldKey: string): void {
  if (locked.has(worldKey)) return;
  try {
    localStorage.removeItem(PREFIX + worldKey);
  } catch (err) {
    console.warn('Could not clear the save', err);
  }
}
