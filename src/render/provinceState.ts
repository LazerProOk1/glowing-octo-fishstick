// Province game state for the shader: a second RGBA8 texture, one texel per province (by id), in the
// same layout as ProvinceData. R — fog visibility 0..255 (0 unknown, 255 seen), G — 255 on own
// provinces, B settler-mode mark (0 none, 128 dimmed, 255 valid target), A owner index (0 none,
// 1 player, 2..255 tribe; colours in MapView.setOwnerColours). No Pixi here — only the CPU copy; MapView uploads it to the GPU.
import { provinceDataLayout } from './provinceData';

/** Channel offsets inside a texel. */
const FOG = 0;
const OWN = 1;
const MARK = 2;
const OWNER = 3;

/** Owner index of the player in channel A. */
export const OWNER_PLAYER = 1;

/** Settler-mode marks for setMark. */
export const MARK_NONE = 0, MARK_DIM = 128, MARK_VALID = 255;
/** Lands mode uses otherwise unused values below the settler thresholds. */
export const MARK_LAND_HIGH = 16, MARK_LAND_MEDIUM = 32, MARK_LAND_LOW = 48, MARK_LAND_DISCONNECTED = 8;
/** Construction marks share the administrative paint channel but use disjoint values. */
export const MARK_BUILD_READY = 1, MARK_BUILD_WAIT = 2, MARK_BUILD_BLOCKED = 3, MARK_BUILD_SELECTED = 4;

/** CPU copy of the province state texture and the dirty texel range for partial upload. */
export class ProvinceState {
  readonly width: number;
  readonly height: number;
  readonly count: number;
  /** RGBA8 by id, length width·height·4 (the tail of the last row is unused). */
  readonly data: Uint8Array;
  private dirtyStart = Infinity;
  private dirtyEnd = -Infinity;

  constructor(count: number, maxSize: number) {
    const { width, height } = provinceDataLayout(count, maxSize);
    this.width = width;
    this.height = height;
    this.count = count;
    this.data = new Uint8Array(width * height * 4);
  }

  /** Fog visibility of a province, an integer 0..255 (255 — fully seen); else RangeError. */
  setFog(id: number, level: number): void {
    if (!Number.isInteger(level) || level < 0 || level > 255) throw new RangeError(`fog level out of 0..255: ${level}`);
    this.write(id, FOG, level);
  }

  /** Marks a province as the player's own (owner 1) or not (clears the owner only if it was the player). */
  setOwn(id: number, own: boolean): void {
    if (own) this.setOwner(id, OWNER_PLAYER);
    else if (this.ownerOf(id) === OWNER_PLAYER) this.setOwner(id, 0);
    else this.write(id, OWN, 0);
  }

  /** Owner index of a province: 0 none, 1 player, 2..255 tribe; else RangeError. G follows (255 for the player). */
  setOwner(id: number, owner: number): void {
    if (!Number.isInteger(owner) || owner < 0 || owner > 255) throw new RangeError(`owner out of 0..255: ${owner}`);
    this.write(id, OWNER, owner);
    this.write(id, OWN, owner === OWNER_PLAYER ? 255 : 0);
  }

  /** Owner index written by setOwner / setOwn. */
  ownerOf(id: number): number {
    return this.data[id * 4 + OWNER] ?? 0;
  }

  /** Settler-mode mark of a province: MARK_NONE, MARK_DIM or MARK_VALID. */
  setMark(id: number, mark: number): void {
    this.write(id, MARK, mark);
  }

  /** Texel range [start, end) changed since the last call; null — nothing changed. */
  takeDirty(): { start: number; end: number } | null {
    if (this.dirtyEnd <= this.dirtyStart) return null;
    const range = { start: this.dirtyStart, end: this.dirtyEnd };
    this.dirtyStart = Infinity;
    this.dirtyEnd = -Infinity;
    return range;
  }

  private write(id: number, channel: number, value: number): void {
    if (!Number.isInteger(id) || id < 0 || id >= this.count) throw new Error(`bad province id ${id}`);
    const o = id * 4 + channel;
    if (this.data[o] === value) return;
    this.data[o] = value;
    if (id < this.dirtyStart) this.dirtyStart = id;
    if (id + 1 > this.dirtyEnd) this.dirtyEnd = id + 1;
  }
}
