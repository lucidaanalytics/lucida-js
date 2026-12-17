import { backoffDelay, isRetryable } from "@lucida-analytics/sdk-core";
import type { BackoffOptions, Transport, WireEvent } from "@lucida-analytics/sdk-core";

/**
 * Durable buffer behind the sender (a file, SQLite, Redis list...). With `outbox` set, events are written here
 * instead of the in-memory queue and sent from here, so a crash or deploy loses nothing that was pushed.
 * - `push` persists events. `drain(max)` returns up to `max` of the oldest events.
 * - With `ack`, drained events stay stored until `ack(uuids)` after a successful send (a crash re-sends them;
 *   the gateway dedupes by uuid). Without `ack`, `drain` must remove what it returns (events are lost if the send then fails).
 */
export interface Outbox {
  push(events: WireEvent[]): Promise<void> | void;
  drain(max: number): Promise<WireEvent[]> | WireEvent[];
  ack?(ids: string[]): Promise<void> | void;
}

export interface OutboxFlusherOptions {
  outbox: Outbox;
  transport: Transport;
  url: string;
  apiKey: string;
  flushAt: number;
  intervalMs: number;
  maxBatch: number;
  maxRetries: number;
  backoff?: BackoffOptions;
  /** A batch that will not be retried (non-retryable status, or the outbox itself failed). */
  onDrop: (events: WireEvent[], reason: string) => void;
}

/** Same surface as `EventQueue` for the client, backed by an `Outbox`. */
export class OutboxFlusher {
  /** Events pushed by this process and not yet acked or dropped. */
  size = 0;
  private writes: Promise<void> = Promise.resolve();
  private run: Promise<void> | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private closed = false;

  constructor(private readonly o: OutboxFlusherOptions) {
    this.arm(o.intervalMs); // events a crashed process left behind
  }

  enqueue(e: WireEvent): void {
    if (this.closed) return;
    this.size++;
    this.writes = this.writes.then(() => this.o.outbox.push([e])).catch(() => {
      this.size--;
      this.o.onDrop([e], "outbox_push_failed");
    });
    if (this.size >= this.o.flushAt) void this.flush();
    else this.arm(this.o.intervalMs);
  }

  private arm(ms: number): void {
    if (this.timer !== undefined || this.closed) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      void this.flush();
    }, ms);
    this.timer.unref?.();
  }

  clear(): void {
    this.closed = true;
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
  }

  flush(): Promise<void> {
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
    this.run ??= this.drainAll().finally(() => {
      this.run = undefined;
    });
    return this.run;
  }

  async shutdown(): Promise<void> {
    await this.flush();
    this.clear();
  }

  private async drainAll(): Promise<void> {
    await this.writes;
    for (;;) {
      const batch = await this.o.outbox.drain(this.o.maxBatch);
      if (!batch.length) return;
      const status = await this.send(batch);
      if (status >= 200 && status < 300) {
        await this.o.outbox.ack?.(batch.map((e) => e.uuid));
        this.size = Math.max(0, this.size - batch.length);
      } else if (!isRetryable(status)) {
        await this.o.outbox.ack?.(batch.map((e) => e.uuid));
        this.size = Math.max(0, this.size - batch.length);
        this.o.onDrop(batch, `status_${status}`);
      } else {
        this.arm(this.o.intervalMs); // retries exhausted: stays in the outbox, tried again later
        return;
      }
    }
  }

  private async send(batch: WireEvent[]): Promise<number> {
    const body = JSON.stringify({ api_key: this.o.apiKey, batch, sent_at: new Date().toISOString() });
    let status = 0;
    for (let n = 0; n <= this.o.maxRetries; n++) {
      const r = await this.o.transport.send(this.o.url, body).catch(() => ({ status: 0, retryAfterMs: undefined }));
      status = r.status;
      if ((status >= 200 && status < 300) || !isRetryable(status) || n === this.o.maxRetries) break;
      const wait = Math.max(backoffDelay(n, this.o.backoff), Math.min(r.retryAfterMs ?? 0, 60_000));
      await new Promise((res) => setTimeout(res, wait));
    }
    return status;
  }
}
