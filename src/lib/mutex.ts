/**
 * Per-key async lock. Everything that changes which channels occupy a group's slots (approve, start
 * from the queue, expire, stop) runs under the group's key, so two admins pressing «✅» at the same
 * moment can never connect more channels than the group has slots. One process (polling) → in-memory is enough.
 */
export class KeyedMutex {
  private tails = new Map<string, Promise<unknown>>();

  async run<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.tails.get(key) ?? Promise.resolve();
    let release!: () => void;
    const mine = new Promise<void>((r) => (release = r));
    const tail = prev.catch(() => undefined).then(() => mine);
    this.tails.set(key, tail);
    await prev.catch(() => undefined);
    try {
      return await fn();
    } finally {
      release();
      if (this.tails.get(key) === tail) this.tails.delete(key);
    }
  }
}
