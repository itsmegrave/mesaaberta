import { PgBoss } from 'pg-boss';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createQueueConsumer, queueTransport } from './cloudflare-queues';
import { pgBossBinding, pgBossWorkHandler } from './pg-boss';
import type { JobOutcome, JobRef } from './transport';

// pg-boss on the runtime that runs it in production (Bun), against a real Postgres. Its own schema,
// dropped afterwards, so it never touches the app's tables.
const schema = 'pgboss_spec';
const connectionString = process.env.DATABASE_URL ?? '';
// A short backoff so the retry lands inside the test; production uses PGBOSS_QUEUE_OPTIONS.
const queueOptions = { retryLimit: 3, retryDelay: 1, retryBackoff: false };
const fast = { pollingIntervalSeconds: 0.5, batchSize: 1 };

const bosses: PgBoss[] = [];
const boss = async () => {
  const b = new PgBoss({ connectionString, schema, max: 2 });
  b.on('error', (error) => console.error('pg-boss', error));
  await b.start();
  bosses.push(b);
  return b;
};
const until = async (done: () => boolean, ms = 20_000) => {
  const end = Date.now() + ms;
  while (!done()) {
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 100));
  }
};
const ref = (eventId: string): JobRef => ({ eventId, type: 'invite.created', version: 1 });

describe.skipIf(!connectionString)('pg-boss on Bun', () => {
  let producer: PgBoss;
  beforeAll(async () => {
    producer = await boss();
  });
  afterAll(async () => {
    for (const b of bosses) await b.stop({ graceful: false, wait: true });
    const cleanup = new PgBoss({ connectionString, schema, max: 1 });
    await cleanup.start();
    await cleanup.getDb().executeSql(`drop schema if exists ${schema} cascade`);
    await cleanup.stop({ graceful: false, wait: true });
  });

  it('delivers a sent reference to the executor', async () => {
    expect(process.versions.bun).toBeTruthy();
    await producer.createQueue('spec-send', queueOptions);
    const seen: JobRef[] = [];
    const consume = createQueueConsumer({
      executor: async (r) => (seen.push(r), { status: 'done' }),
    });
    await producer.work('spec-send', fast, pgBossWorkHandler(consume, 'spec-send'));
    await queueTransport(pgBossBinding(producer, 'spec-send')).enqueue(ref('e-send'));
    await until(() => seen.length === 1);
    expect(seen).toEqual([ref('e-send')]);
  });

  it('retries a job the executor asked to retry, counting the attempt', async () => {
    await producer.createQueue('spec-retry', queueOptions);
    const attempts: number[] = [];
    let calls = 0;
    const consume = createQueueConsumer({
      executor: async (): Promise<JobOutcome> =>
        ++calls === 1 ? { status: 'retry', afterSeconds: 1, reason: 'busy' } : { status: 'done' },
    });
    await producer.work('spec-retry', fast, async (jobs) => {
      attempts.push(jobs[0].retryCount + 1);
      await pgBossWorkHandler(consume, 'spec-retry')(jobs);
    });
    await producer.send('spec-retry', ref('e-retry'));
    await until(() => calls === 2);
    expect(attempts).toEqual([1, 2]);
  });

  it('hands each job to one of two competing workers, once', async () => {
    await producer.createQueue('spec-compete', queueOptions);
    const a = await boss();
    const b = await boss();
    const seen: string[] = [];
    for (const worker of [a, b]) {
      const consume = createQueueConsumer({
        executor: async (r) => (seen.push(r.eventId), { status: 'done' }),
      });
      await worker.work('spec-compete', fast, pgBossWorkHandler(consume, 'spec-compete'));
    }
    const ids = Array.from({ length: 10 }, (_, i) => `e-${i}`);
    for (const id of ids) await producer.send('spec-compete', ref(id));
    await until(() => seen.length >= ids.length);
    await new Promise((r) => setTimeout(r, 1_500));
    expect([...seen].sort()).toEqual([...ids].sort());
  });

  it('runs a schedule once when two instances declare it', async () => {
    const a = await boss();
    const b = await boss();
    let runs = 0;
    for (const worker of [a, b]) {
      await worker.createQueue('spec-cron');
      await worker.schedule('spec-cron', '* * * * *');
      await worker.work('spec-cron', fast, async () => {
        runs += 1;
      });
    }
    // The next minute boundary, plus pg-boss's cron monitor interval.
    await until(() => runs > 0, 100_000);
    await new Promise((r) => setTimeout(r, 5_000));
    expect(runs).toBe(1);
  }, 120_000);
});
