import { createMiddleware } from 'hono/factory';
import { routePath } from 'hono/route';

type Span = unknown;

const UNTRACED = new Set(['/healthz', '/metrics']);

/** The calls of `@sentry/node` this needs (the Worker gets the same from `withSentry`). */
export type RequestSpanSdk = {
  continueTrace<T>(trace: { sentryTrace?: string; baggage?: string }, run: () => T): T;
  startSpan<T>(
    options: { op: string; name: string; forceTransaction: boolean },
    run: (span: Span) => T,
  ): T;
  updateSpanName(span: Span, name: string): void;
  setHttpStatus(span: Span, status: number): void;
};

/**
 * One `http.server` transaction per request on Bun, as `withSentry` records on Workers: it
 * continues the web app's trace (its `sentry-trace` and `baggage` headers) and is named by the
 * route template once routing is done, never by the raw path. The `db` spans hang under it.
 */
export const requestSpans = (sdk: RequestSpanSdk) =>
  createMiddleware((c, next) =>
    // The container health check and the metrics scrape run every few seconds: not worth a trace.
    UNTRACED.has(c.req.path)
      ? next()
      : sdk.continueTrace(
          {
            sentryTrace: c.req.header('sentry-trace') ?? undefined,
            baggage: c.req.header('baggage') ?? undefined,
          },
          () =>
            sdk.startSpan(
              { op: 'http.server', name: c.req.method, forceTransaction: true },
              async (span) => {
                await next();
                // -1 is the matched route; without it this is the middleware's own `/*`.
                const route = routePath(c, -1) === '/*' ? '/unmatched' : routePath(c, -1);
                sdk.updateSpanName(span, `${c.req.method} ${route}`);
                sdk.setHttpStatus(span, c.res.status);
              },
            ),
        ),
  );
