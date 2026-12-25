import { AsyncLocalStorage } from 'node:async_hooks';
import * as Sentry from '@sentry/node';
import { setRequestContextStore } from '@mesaaberta/contracts';
import { Hono } from 'hono';
import { routePath } from 'hono/route';
import {
  sentryOptionsForApp,
  sentryReleaseFor,
} from '@mesaaberta/core/observability/sentry-options';
import { querySpans } from '@mesaaberta/core/observability/query-spans';
import { observeQueries, shareConnections } from '@mesaaberta/core/server/db/client';
import { logInstalled } from '@mesaaberta/core/server/extensions/observe';
import { setAppName, setTelemetrySink } from '@mesaaberta/core/server/logger';
import { enforceLocalOnly } from '@mesaaberta/core/server/local-only';
import { cameThroughCloudflare, createHttpMetrics } from '@mesaaberta/core/server/metrics';
import { pgBossBinding, pgBossConnection } from '@mesaaberta/events';
import { PgBoss } from 'pg-boss';
import { createApi } from '../app';
import { internalToken } from '../internal-token';
import { requestSpans } from '../request-spans';
import { sentrySinkFor } from '../sentry-sink';

// The api on Bun, for a self-hosted deployment (Docker). Same Hono app as the Worker. It listens on
// a private network behind the web app, never on the internet, and refuses a request without the
// shared secret (`API_INTERNAL_TOKEN`), because over HTTP the actor header is only a claim.
setAppName('api');
logInstalled();
enforceLocalOnly(process.env);
// One database pool for the process: a connect and login per request made every page slow.
shareConnections(true);
// Error reporting as the Worker entry has it (index.ts): handled errors reach Sentry through the
// logger. Without SENTRY_DSN the SDK stays off.
Sentry.init({
  ...sentryOptionsForApp('api'),
  dsn: process.env.SENTRY_DSN,
  environment: 'production',
  ...sentryReleaseFor('api', process.env),
  // Reports an unhandled rejection, then exits as Bun does without the SDK.
  integrations: [
    Sentry.featureFlagsIntegration(),
    Sentry.onUnhandledRejectionIntegration({ mode: 'strict' }),
  ],
});
setTelemetrySink(sentrySinkFor(Sentry));
// As the Worker entry (index.ts) has them: the request id on every log line, each query as a `db`
// span, and below, each request as a transaction.
setRequestContextStore(new AsyncLocalStorage());
observeQueries(querySpans(Sentry));

const token = process.env.API_INTERNAL_TOKEN ?? '';
if (!token) {
  console.error('API_INTERNAL_TOKEN is required: the api only answers requests that carry it.');
  process.exit(1);
}

const app = new Hono();
app.use('*', requestSpans(Sentry));
const metrics = createHttpMetrics('api');
// Counts every request by its route template, the refused ones included.
app.use('*', async (c, next) => {
  const started = performance.now();
  await next();
  metrics.observe({
    route: routePath(c, -1) === '/*' ? '/unmatched' : routePath(c, -1),
    method: c.req.method,
    status: c.res.status,
    seconds: (performance.now() - started) / 1000,
  });
});
// Open like the probe for a scraper on the private network (the numbers name no one), but not to a
// request Cloudflare forwarded.
app.get('/metrics', (c) =>
  cameThroughCloudflare(c.req.raw.headers)
    ? c.notFound()
    : c.text(metrics.render(), 200, { 'content-type': 'text/plain; version=0.0.4; charset=utf-8' }),
);
// The probe is open (a container health check has no secret); everything else needs the token,
// including the deep probe the web /healthz asks (`?deep=1`, the database and the background
// Worker), which the api app answers.
app.use('/healthz', async (c, next) =>
  c.req.query('deep') === '1'
    ? internalToken(token)(c, next)
    : c.json({ status: 'ok', service: 'api' }),
);
app.use('/v1/*', internalToken(token));
app.route('/', createApi());

// With pg-boss on, the routes publish live event references to it, as they do to Cloudflare
// Queues through `DOMAIN_EVENTS`. The api only sends: the worker migrates, schedules and works.
let env: Record<string, unknown> = process.env;
if (process.env.PGBOSS_ENABLED === 'true') {
  const boss = new PgBoss({
    ...pgBossConnection(process.env.DATABASE_URL, process.env.DATABASE_CA_CERT),
    schema: 'pgboss',
    max: 1,
    migrate: false,
    schedule: false,
    supervise: false,
  });
  boss.on('error', (error) => console.error('pg-boss error', error));
  // The queue is optional delivery (the outbox and the sweeper are the truth): if the worker has
  // not installed or migrated the schema yet, serve without it rather than not at all.
  try {
    await boss.start();
    env = { ...process.env, DOMAIN_EVENTS: pgBossBinding(boss) };
  } catch (error) {
    console.error('pg-boss did not start; serving without the queue', error);
  }
}

const server = Bun.serve({
  port: Number(process.env.PORT ?? 8788),
  // Hono passes this as `c.env`, where the routes read DATABASE_URL and the mail and Auth settings.
  // Each request in its own scope, as `withSentry` gives it on Workers, so flags don't mix.
  fetch: (request) => Sentry.withIsolationScope(() => app.fetch(request, env)),
});
console.log(`api listening on :${server.port}`);
