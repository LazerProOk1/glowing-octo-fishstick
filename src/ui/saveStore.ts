const PREFIX = 'fishstick.save.';

/** localStorage access that never throws (private mode, quota). */
export function writeSave(worldKey: string, text: string): void {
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
  try {
    localStorage.removeItem(PREFIX + worldKey);
  } catch (err) {
    console.warn('Could not clear the save', err);
  }
}
