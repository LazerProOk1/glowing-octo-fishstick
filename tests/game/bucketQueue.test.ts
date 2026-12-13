import { describe, expect, it } from 'vitest';
import { BucketQueue } from '../../src/game/bucketQueue';
import { createRng } from '../../src/sim/rng';
import { MinHeap } from '../../src/sim/world/minHeap';

describe('BucketQueue', () => {
  it('pops in the same (key, id) order as MinHeap under Dijkstra-like pushes', () => {
    const rng = createRng('bucket-queue');
    const buckets = new BucketQueue();
    const heap = new MinHeap(4);
    for (let round = 0; round < 20; round++) {
      buckets.clear();
      heap.size = 0;
      const start = rng.int(0, 50);
      buckets.push(0, start);
      heap.push(0, start);
      for (let step = 0; step < 400 && heap.size > 0; step++) {
        const id = heap.pop();
        expect(buckets.pop()).toBe(id);
        expect(buckets.lastKey).toBe(heap.lastKey);
        expect(buckets.size).toBe(heap.size);
        // Every new key is above the popped one, as with positive whole-day steps.
        for (let k = rng.int(0, 4); k > 0; k--) {
          const key = heap.lastKey + rng.int(1, 11);
          const next = rng.int(0, 200);
          heap.push(key, next);
          buckets.push(key, next);
        }
      }
    }
  });

  it('rejects a key below the bucket already drained', () => {
    const queue = new BucketQueue();
    queue.push(5, 1);
    queue.pop();
    expect(() => queue.push(3, 2)).toThrow(RangeError);
  });
});
