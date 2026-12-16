/**
 * Message fan-out between server instances. The in-memory implementation serves a single process;
 * a Redis implementation only needs publish/subscribe on string channels with JSON payloads.
 */
export interface PubSub {
  publish(channel: string, message: unknown): Promise<void>;
  /** Returns an unsubscribe function. */
  subscribe(channel: string, handler: (message: unknown) => void): () => void;
  close(): Promise<void>;
}

export class InMemoryPubSub implements PubSub {
  private handlers = new Map<string, Set<(m: unknown) => void>>();

  async publish(channel: string, message: unknown): Promise<void> {
    const set = this.handlers.get(channel);
    if (!set) return;
    // Round-trip through JSON so behaviour matches a networked broker.
    const copy = JSON.parse(JSON.stringify(message)) as unknown;
    for (const h of [...set]) {
      try {
        h(copy);
      } catch {
        /* a failing subscriber must not break others */
      }
    }
  }

  subscribe(channel: string, handler: (m: unknown) => void): () => void {
    let set = this.handlers.get(channel);
    if (!set) this.handlers.set(channel, (set = new Set()));
    set.add(handler);
    return () => {
      set!.delete(handler);
      if (!set!.size) this.handlers.delete(channel);
    };
  }

  async close(): Promise<void> {
    this.handlers.clear();
  }
}
