export interface Rng {
  /** Float in [0, 1). */
  next(): number;
  /** Integer in [min, maxExcl). */
  int(min: number, maxExcl: number): number;
  /** Independent deterministic child generator; does not advance this one. */
  fork(label: string): Rng;
}

const CYRB_START: readonly [number, number, number, number] = [1779033703, 3144134277, 1013904242, 2773480762];

/** The loop of `cyrb128` from a saved state (same steps), for hashing a shared prefix once. */
function cyrbAbsorb(state: readonly [number, number, number, number], str: string): [number, number, number, number] {
  let [h1, h2, h3, h4] = state;
  for (let i = 0; i < str.length; i++) {
    const k = str.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  return [h1, h2, h3, h4];
}

/** cyrb128: hashes a string (by UTF-16 code units) into four 32-bit words. */
function cyrb128(str: string): [number, number, number, number] {
  let h1 = 1779033703;
  let h2 = 3144134277;
  let h3 = 1013904242;
  let h4 = 2773480762;
  for (let i = 0; i < str.length; i++) {
    const k = str.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  return cyrbFinish([h1, h2, h3, h4]);
}

function cyrbFinish([h1, h2, h3, h4]: readonly [number, number, number, number]): [number, number, number, number] {
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  return [(h1 ^ h2 ^ h3 ^ h4) >>> 0, (h2 ^ h1) >>> 0, (h3 ^ h1) >>> 0, (h4 ^ h1) >>> 0];
}

export function createRng(seed: string): Rng {
  return rngFromHash(seed, cyrb128(seed));
}

/**
 * `intWithPrefix(p)(s, min, maxExcl)` equals `createRng(p + s).int(min, maxExcl)`: the prefix is hashed once
 * and the first draw is computed without building a generator.
 */
export function intWithPrefix(prefix: string): (suffix: string, min: number, maxExcl: number) => number {
  const state = cyrbAbsorb(CYRB_START, prefix);
  return (suffix, min, maxExcl) => {
    if (!Number.isInteger(min) || !Number.isInteger(maxExcl) || maxExcl <= min) {
      throw new RangeError(`rng.int needs integers with maxExcl > min, got (${min}, ${maxExcl})`);
    }
    let [a, b, c, d] = cyrbFinish(cyrbAbsorb(state, suffix));
    let t = 0;
    // The 15 warm-up steps of `createRng` and the draw itself: the same sfc32 steps.
    for (let i = 0; i < 16; i++) {
      a >>>= 0;
      b >>>= 0;
      c >>>= 0;
      d >>>= 0;
      t = (((a + b) | 0) + d) | 0;
      d = (d + 1) | 0;
      a = b ^ (b >>> 9);
      b = (c + (c << 3)) | 0;
      c = (c << 21) | (c >>> 11);
      c = (c + t) | 0;
    }
    return min + Math.floor(((t >>> 0) / 4294967296) * (maxExcl - min));
  };
}

function rngFromHash(seed: string, hash: [number, number, number, number]): Rng {
  let [a, b, c, d] = hash;

  const next = (): number => {
    // sfc32
    a >>>= 0;
    b >>>= 0;
    c >>>= 0;
    d >>>= 0;
    const t = (((a + b) | 0) + d) | 0;
    d = (d + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    c = (c + t) | 0;
    return (t >>> 0) / 4294967296;
  };

  // Warm up to decorrelate similar seeds.
  for (let i = 0; i < 15; i++) next();

  return {
    next,
    int(min, maxExcl) {
      if (!Number.isInteger(min) || !Number.isInteger(maxExcl) || maxExcl <= min) {
        throw new RangeError(`rng.int needs integers with maxExcl > min, got (${min}, ${maxExcl})`);
      }
      return min + Math.floor(next() * (maxExcl - min));
    },
    fork(label) {
      return createRng(seed + '/' + label);
    },
  };
}
