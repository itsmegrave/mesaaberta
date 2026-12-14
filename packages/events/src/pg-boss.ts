import type { QueueBatch, QueueBinding } from './cloudflare-queues';
import { SUPABASE_ROOT_CA } from './supabase-ca';

/**
 * The pg-boss adapter of the transport contract (ADR 0003), for a deployment without Cloudflare
 * Queues: the jobs live in the same Postgres as the outbox. It only maps pg-boss onto the two
 * shapes the Queues adapter already has (`QueueBinding` for the producer, `QueueBatch` for the
 * consumer), so flag routing, the executor and fencing stay as they are. It takes the boss object
 * instead of importing pg-boss, so it stays runtime-neutral and is tested without a database.
 */
export const PGBOSS_QUEUE = 'domain-events';

/**
 * pg-boss retries a job whose handler throws. These mirror `createQueueConsumer`'s defaults
 * (8 attempts, 30 s doubling, at most 12 h), so `settle` gives up on the same attempt.
 */
export const PGBOSS_QUEUE_OPTIONS = {
  retryLimit: 7,
  retryDelay: 30,
  retryBackoff: true,
  retryDelayMax: 12 * 60 * 60,
};

type BossProducer = {
  send(name: string, data: object, options?: { startAfter?: number }): Promise<unknown>;
};

/** What `boss.work()` hands the handler; only these two fields are read. */
export type BossJob = { data: unknown; retryCount: number };

/** The producer: what `env.DOMAIN_EVENTS` is on Bun. `queueTransport` already strips the body. */
export function pgBossBinding(boss: BossProducer, queue = PGBOSS_QUEUE): QueueBinding {
  return {
    async send(message, options) {
      const delay = options?.delaySeconds ?? 0;
      await boss.send(queue, message, delay > 0 ? { startAfter: delay } : undefined);
    },
  };
}

/**
 * The consumer: wraps the Queues batch handler for `boss.work(queue, { batchSize: 1 }, handler)`.
 * A message the consumer asks to retry makes the handler throw, which is how pg-boss retries.
 * shortcut: pg-boss applies the queue's backoff, not the executor's `afterSeconds`; send a delayed
 * copy instead if a handler ever needs its own delay.
 */
export function pgBossWorkHandler(
  consume: (batch: QueueBatch) => Promise<unknown>,
  queue = PGBOSS_QUEUE,
) {
  return async (jobs: readonly BossJob[]): Promise<void> => {
    let retry = false;
    await consume({
      queue,
      messages: jobs.map((job) => ({
        body: job.data,
        attempts: job.retryCount + 1,
        ack: () => {},
        retry: () => {
          retry = true;
        },
      })),
    });
    if (retry) throw new Error('retry requested by the consumer');
  };
}

/**
 * pg-boss's connection settings. pg-boss talks to Postgres through node-postgres, which treats
 * `sslmode=require` as `verify-full` and so refuses Supabase's certificate (signed by Supabase's own
 * root, not a public CA). For a Supabase host the SSL settings leave the URL, where node-postgres
 * would let them override `ssl`, and the server is verified against that root instead. Any other
 * URL (the Docker Postgres, a self-hosted one) passes through as it is.
 */
export function pgBossConnection(connectionString: string): {
  connectionString: string;
  ssl?: { ca: string; rejectUnauthorized: true };
} {
  let url: URL;
  try {
    url = new URL(connectionString);
  } catch {
    return { connectionString };
  }
  if (!/(^|\.)supabase\.(co|com)$/.test(url.hostname)) return { connectionString };
  for (const key of [...url.searchParams.keys()])
    if (key.startsWith('ssl') || key === 'uselibpqcompat') url.searchParams.delete(key);
  return {
    connectionString: url.toString(),
    ssl: { ca: SUPABASE_ROOT_CA, rejectUnauthorized: true },
  };
}
