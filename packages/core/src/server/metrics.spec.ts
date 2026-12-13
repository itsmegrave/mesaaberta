import { describe, expect, it } from 'vitest';
import { cameThroughCloudflare, createHttpMetrics, createJobMetrics } from './metrics';

describe('createHttpMetrics', () => {
  it('counts requests by route template, method and status class', () => {
    const metrics = createHttpMetrics('web');
    metrics.observe({ route: '/tables/[slug]', method: 'GET', status: 200, seconds: 0.02 });
    metrics.observe({ route: '/tables/[slug]', method: 'GET', status: 204, seconds: 0.03 });
    metrics.observe({ route: '/tables/[slug]', method: 'POST', status: 500, seconds: 0.4 });

    const text = metrics.render();
    expect(text).toContain(
      'mesaaberta_http_requests_total{service="web",route="/tables/[slug]",method="GET",status="2xx"} 2',
    );
    expect(text).toContain('method="POST",status="5xx"} 1');
  });

  it('puts a duration in every bucket at or above it, with a total and a sum', () => {
    const metrics = createHttpMetrics('api');
    metrics.observe({ route: '/healthz', method: 'GET', status: 200, seconds: 0.03 });

    const text = metrics.render();
    expect(text).toContain('duration_seconds_bucket{service="api",route="/healthz",le="0.01"} 0');
    expect(text).toContain('le="0.05"} 1');
    expect(text).toContain('le="+Inf"} 1');
    expect(text).toContain('duration_seconds_sum{service="api",route="/healthz"} 0.03');
    expect(text).toContain('duration_seconds_count{service="api",route="/healthz"} 1');
  });

  it('folds an unknown method into OTHER, so a caller cannot grow the label set', () => {
    const metrics = createHttpMetrics('web');
    metrics.observe({ route: '/', method: 'BREW', status: 200, seconds: 0.01 });

    expect(metrics.render()).toContain('method="OTHER"');
  });

  it('renders valid, empty output before any request', () => {
    expect(createHttpMetrics('web').render()).toContain(
      '# TYPE mesaaberta_http_requests_total counter',
    );
  });
});

describe('createJobMetrics', () => {
  it('counts runs by outcome, adds up their time and remembers the last one', () => {
    const metrics = createJobMetrics('worker');
    metrics.observe({ job: '*/5 * * * *', ok: true, seconds: 1.5, at: new Date(1_000_000) });
    metrics.observe({ job: '*/5 * * * *', ok: false, seconds: 0.5, at: new Date(2_000_000) });

    const text = metrics.render();
    expect(text).toContain(
      'mesaaberta_job_runs_total{service="worker",job="*/5 * * * *",outcome="ok"} 1',
    );
    expect(text).toContain('outcome="failed"} 1');
    expect(text).toContain('mesaaberta_job_run_seconds_sum{service="worker",job="*/5 * * * *"} 2');
    expect(text).toContain(
      'mesaaberta_job_last_run_timestamp_seconds{service="worker",job="*/5 * * * *"} 2000',
    );
  });

  it('shows the outbox gauges only once a reading is set', () => {
    const metrics = createJobMetrics('worker');
    expect(metrics.render()).not.toContain('mesaaberta_outbox_events');

    metrics.setOutbox({ pending: 3, failed: 1, oldestPendingSeconds: 42 });
    const text = metrics.render();
    expect(text).toContain('mesaaberta_outbox_events{service="worker",state="pending"} 3');
    expect(text).toContain('state="failed"} 1');
    expect(text).toContain('mesaaberta_outbox_oldest_pending_seconds{service="worker"} 42');
  });

  it('counts event handler runs by handler and outcome, and adds up their time', () => {
    const metrics = createJobMetrics('worker');
    metrics.observeHandler({ handler: 'notifications-v1', ok: true, seconds: 0.25 });
    metrics.observeHandler({ handler: 'notifications-v1', ok: false, seconds: 0.5 });
    metrics.observeHandler({ handler: 'calendar-invites-v1', ok: true, seconds: 2 });

    const text = metrics.render();
    expect(text).toContain(
      'mesaaberta_event_handler_runs_total{service="worker",handler="notifications-v1",outcome="ok"} 1',
    );
    expect(text).toContain('handler="notifications-v1",outcome="failed"} 1');
    expect(text).toContain(
      'mesaaberta_event_handler_seconds_sum{service="worker",handler="calendar-invites-v1"} 2',
    );
  });
});

describe('cameThroughCloudflare', () => {
  it('is true when Cloudflare stamped the request, false for a scraper on the Docker network', () => {
    expect(cameThroughCloudflare(new Headers({ 'cf-ray': '8f0-GRU' }))).toBe(true);
    expect(cameThroughCloudflare(new Headers({ 'cf-connecting-ip': '203.0.113.9' }))).toBe(true);
    expect(cameThroughCloudflare(new Headers({ 'user-agent': 'Prometheus/3.0' }))).toBe(false);
  });
});
