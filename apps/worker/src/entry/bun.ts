import * as Sentry from '@sentry/node';
import { createWorker, type WorkerEnv } from '../index';
import { checkInMonitor } from '../sentry-monitor';
import { sentrySinkFor } from '../sentry-sink';
import {
  sentryOptionsForApp,
  sentryReleaseFor,
} from '@mesaaberta/core/observability/sentry-options';
import { querySpans } from '@mesaaberta/core/observability/query-spans';
import { observeQueries } from '@mesaaberta/core/server/db/client';
import { connectionStringFrom, createDb } from '@mesaaberta/core/server/db/client';
import { outboxDepth } from '@mesaaberta/core/server/events/outbox-depth';
import {
  DAILY_IMPORT_CRON,
  LOGO_SEARCH_CRON,
  SWEEPER_CRON,
} from '@mesaaberta/core/server/events/scheduled';
import { setHandlerObserver } from '@mesaaberta/core/server/events/handler-runs';
import { logInstalled } from '@mesaaberta/core/server/extensions/observe';
import { enforceLocalOnly } from '@mesaaberta/core/server/local-only';
import { setAppName, setTelemetrySink } from '@mesaaberta/core/server/logger';
import { createJobMetrics } from '@mesaaberta/core/server/metrics';
import {
  PGBOSS_QUEUE,
  PGBOSS_QUEUE_OPTIONS,
  pgBossConnection,
  pgBossWorkHandler,
} from '@mesaaberta/events';
import { PgBoss } from 'pg-boss';
import { createScheduler } from '../scheduler';

// The background worker on Bun, for a self-hosted deployment (Docker): the same handler the Cloudflare
// Worker runs from its Cron Triggers, called by a small in-process scheduler (see scheduler.ts). It
// has no public surface. Without a queue, events are swept from the Postgres outbox (set
// `EVENT_POLLER=true` to sweep through the poller contract, ADR 0003). With `PGBOSS_ENABLED=true`
// pg-boss, in the same database, replaces both the scheduler and Cloudflare Queues.
setAppName('worker');
logInstalled();
enforceLocalOnly(process.env);
const env = process.env as unknown as WorkerEnv;
// Error reporting as the Cloudflare entry has it (entry.ts): same privacy policy, the same sink,
// and cron check-ins when SENTRY_CRON_MONITORS is on. Without SENTRY_DSN the SDK stays off.
Sentry.init({
  ...sentryOptionsForApp('worker'),
  dsn: env.SENTRY_DSN,
  environment: 'production',
  ...sentryReleaseFor('worker', process.env),
  integrations: [Sentry.featureFlagsIntegration()],
});
setTelemetrySink(sentrySinkFor(Sentry));
observeQueries(querySpans(Sentry));
const worker = createWorker(undefined, undefined, checkInMonitor(Sentry));
const sweepEverySeconds = Math.max(30, Number(process.env.SWEEP_INTERVAL_SECONDS ?? 300));

const metrics = createJobMetrics('worker');
setHandlerObserver(metrics.observeHandler);

// The outbox is read once per sweep, not per scrape: a count over `events` is cheap, but a
// scraper's interval is not ours to decide. A failed read keeps the last numbers.
const connectionString = connectionStringFrom(env);
const readOutbox = async () => {
  if (!connectionString) return;
  const { db, close } = createDb(connectionString);
  try {
    metrics.setOutbox(await outboxDepth(db));
  } catch (error) {
    console.error('outbox read failed', error);
  } finally {
    await close().catch(() => undefined);
  }
};
const run = async (cron: string, scheduledTime: number) => {
  const started = performance.now();
  let ok = true;
  try {
    await worker.scheduled({ cron, scheduledTime }, env);
  } catch (error) {
    ok = false;
    throw error;
  } finally {
    if (cron === SWEEPER_CRON) await readOutbox();
    metrics.observe({
      job: cron,
      ok,
      seconds: (performance.now() - started) / 1000,
      at: new Date(),
    });
  }
};

// The only thing the worker listens on: its numbers, for a scraper on the Docker network.
Bun.serve({
  port: Number(process.env.METRICS_PORT ?? 9464),
  fetch: (request) =>
    new URL(request.url).pathname === '/metrics'
      ? new Response(metrics.render(), {
          headers: { 'content-type': 'text/plain; version=0.0.4; charset=utf-8' },
        })
      : new Response('Not found', { status: 404 }),
});

// pg-boss runs each schedule once across workers; like Cron Triggers, a failed run is not retried
// and a run never overlaps itself (`singleton`). Times are UTC.
const SCHEDULES = [
  { name: 'cron-sweeper', cron: SWEEPER_CRON },
  { name: 'cron-logo-search', cron: LOGO_SEARCH_CRON },
  { name: 'cron-daily-import', cron: DAILY_IMPORT_CRON },
];

let stop = async () => {};
if (process.env.PGBOSS_ENABLED === 'true') {
  if (!connectionString) {
    console.error('PGBOSS_ENABLED needs DATABASE_URL.');
    process.exit(1);
  }
  const boss = new PgBoss({
    ...pgBossConnection(connectionString, process.env.DATABASE_CA_CERT),
    schema: 'pgboss',
    max: 3,
  });
  boss.on('error', (error) => console.error('pg-boss error', error));
  await boss.start();
  await boss.createQueue(PGBOSS_QUEUE, PGBOSS_QUEUE_OPTIONS);
  await boss.work(
    PGBOSS_QUEUE,
    { batchSize: 1 },
    pgBossWorkHandler((batch) => worker.queue(batch, env)),
  );
  for (const { name, cron } of SCHEDULES) {
    await boss.createQueue(name, { policy: 'stately', retryLimit: 0 });
    await boss.schedule(name, cron);
    await boss.work(name, { batchSize: 1 }, () => run(cron, Date.now()));
  }
  stop = () => boss.stop({ graceful: true, timeout: 20_000 });
  console.log('worker started: pg-boss jobs and schedules');
} else {
  const scheduler = createScheduler(run, { sweepEverySeconds });
  console.log(`worker started: sweeping every ${sweepEverySeconds}s, daily import from 04:00 UTC`);
  const loop = () =>
    scheduler.tick().catch((error) => console.error('scheduler tick failed', error));
  void loop();
  setInterval(loop, 5_000);
}

for (const signal of ['SIGINT', 'SIGTERM'] as const)
  process.on(
    signal,
    () =>
      void stop()
        .then(() => Sentry.close(2000))
        .finally(() => process.exit(0)),
  );
