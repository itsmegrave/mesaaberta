import { Hono } from 'hono';
import { describe, expect, it, vi } from 'vitest';
import { requestSpans, type RequestSpanSdk } from './request-spans';

const fakeSdk = () => {
  const span = { name: '', status: 0 };
  const sdk = {
    continueTrace: vi.fn((_trace: unknown, run: () => unknown) => run()),
    startSpan: vi.fn((options: { name: string }, run: (s: typeof span) => unknown) => {
      span.name = options.name;
      return run(span);
    }),
    updateSpanName: vi.fn((s: typeof span, name: string) => {
      s.name = name;
    }),
    setHttpStatus: vi.fn((s: typeof span, status: number) => {
      s.status = status;
    }),
  };
  return { sdk, span };
};

describe('requestSpans', () => {
  it('records each request as an http.server span named by its route, continuing the web trace', async () => {
    const { sdk, span } = fakeSdk();
    const app = new Hono();
    app.use('*', requestSpans(sdk as unknown as RequestSpanSdk));
    app.get('/v1/tables/:slug', (c) => c.json({ ok: true }, 201));

    const response = await app.request('/v1/tables/minha-mesa', {
      headers: { 'sentry-trace': 'abc-def-1', baggage: 'sentry-release=1' },
    });

    expect(response.status).toBe(201);
    expect(sdk.continueTrace).toHaveBeenCalledWith(
      { sentryTrace: 'abc-def-1', baggage: 'sentry-release=1' },
      expect.any(Function),
    );
    expect(sdk.startSpan.mock.calls[0][0]).toMatchObject({
      op: 'http.server',
      forceTransaction: true,
    });
    expect(span).toEqual({ name: 'GET /v1/tables/:slug', status: 201 });
  });

  it('leaves the health check and the metrics scrape untraced', async () => {
    const { sdk } = fakeSdk();
    const app = new Hono();
    app.use('*', requestSpans(sdk as unknown as RequestSpanSdk));
    app.get('/healthz', (c) => c.json({ status: 'ok' }));

    expect((await app.request('/healthz')).status).toBe(200);
    expect(sdk.startSpan).not.toHaveBeenCalled();
  });
});
