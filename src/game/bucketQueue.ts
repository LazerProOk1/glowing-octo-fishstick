/**
 * Monotone bucket queue for Dijkstra with positive integer step costs. Pops follow ascending (key, id),
 * exactly like `MinHeap`, provided every key pushed after a pop is greater than the last popped key.
 */
export class BucketQueue {
  size = 0;
  /** Key of the element returned by the last `pop()`. */
  lastKey = 0;
  private buckets: number[][] = [];
  /** Highest key pushed since `clear()`. */
  private top = 0;
  /** Next bucket to load; every lower bucket is already drained. */
  private next = 0;
  /** Sorted ids of the bucket being drained. */
  private ready = new Int32Array(64);
  private readyLen = 0;
  private readyPos = 0;

  clear(): void {
    for (let k = this.next; k <= this.top; k++) {
      const bucket = this.buckets[k];
      if (bucket) bucket.length = 0;
    }
    this.size = 0;
    this.lastKey = 0;
    this.top = 0;
    this.next = 0;
    this.readyLen = 0;
    this.readyPos = 0;
  }

  push(key: number, id: number): void {
    if (key < this.next) throw new RangeError(`bucket queue key ${key} is below ${this.next}`);
    let bucket = this.buckets[key];
    if (!bucket) {
      bucket = [];
      this.buckets[key] = bucket;
    }
    bucket.push(id);
    if (key > this.top) this.top = key;
    this.size++;
  }

  /** Pops the minimum and returns its id; its key is available via `lastKey`. */
  pop(): number {
    while (this.readyPos === this.readyLen) {
      let key = this.next;
      let bucket = this.buckets[key];
      while (!bucket || bucket.length === 0) bucket = this.buckets[++key];
      const n = bucket.length;
      if (this.ready.length < n) this.ready = new Int32Array(Math.max(n, this.ready.length * 2));
      for (let i = 0; i < n; i++) this.ready[i] = bucket[i]!;
      bucket.length = 0;
      this.ready.subarray(0, n).sort();
      this.readyLen = n;
      this.readyPos = 0;
      this.lastKey = key;
      this.next = key + 1;
    }
    this.size--;
    return this.ready[this.readyPos++]!;
  }
}
