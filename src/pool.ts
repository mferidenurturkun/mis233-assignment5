// MÜBECCEL FERİDE NUR TÜRKÜN, 2024502063

/** Bonus 6 (Option B): Generic async resource/connection pool. */
export class Pool<T> {
  #idle: T[];
  #waiting: ((item: T) => void)[] = [];

  constructor(items: T[]) {
    this.#idle = [...items];
  }

  get size(): number {
    return this.#idle.length;
  }

  acquire(): Promise<T> {
    const item = this.#idle.pop();
    if (item !== undefined) return Promise.resolve(item);
    return new Promise((resolve) => this.#waiting.push(resolve));
  }

  release(item: T): void {
    const next = this.#waiting.shift();
    if (next) next(item);
    else this.#idle.push(item);
  }

  async use<R>(fn: (item: T) => Promise<R>): Promise<R> {
    const item = await this.acquire();
    try {
      return await fn(item);
    } finally {
      this.release(item);
    }
  }
}
