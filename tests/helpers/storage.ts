/**
 * A Storage that can be told to misbehave, for testing how the application
 * copes with a full or broken device.
 */
export class FlakyStorage implements Storage {
  private data = new Map<string, string>();
  /** Throw (like a full disk) when a write would push total characters above this. */
  quotaChars = Infinity;
  /** Throw on the Nth setItem from now (1 = next call). 0 = never. */
  failOnWrite = 0;
  /** Keys whose writes are silently dropped (reads return the old value). */
  dropWritesTo = new Set<string>();
  /** Throw on every read. */
  failReads = false;
  writes = 0;

  get length(): number { return this.data.size; }
  clear(): void { this.data.clear(); }
  key(index: number): string | null { return [...this.data.keys()][index] ?? null; }
  getItem(key: string): string | null {
    if (this.failReads) throw new Error('SecurityError');
    return this.data.get(key) ?? null;
  }
  removeItem(key: string): void { this.data.delete(key); }
  setItem(key: string, value: string): void {
    this.writes++;
    if (this.failOnWrite > 0 && --this.failOnWrite === 0) throw new Error('QuotaExceededError');
    let total = value.length + key.length;
    for (const [k, v] of this.data) if (k !== key) total += k.length + v.length;
    if (total > this.quotaChars) throw new Error('QuotaExceededError');
    if (this.dropWritesTo.has(key)) return;
    this.data.set(key, value);
  }
  snapshot(): Record<string, string> { return Object.fromEntries(this.data); }
}
