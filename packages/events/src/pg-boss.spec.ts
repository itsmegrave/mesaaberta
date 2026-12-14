import { describe, expect, it, vi } from 'vitest';
import { createQueueConsumer, queueTransport } from './cloudflare-queues';
import { PGBOSS_QUEUE, pgBossBinding, pgBossConnection, pgBossWorkHandler } from './pg-boss';
import type { JobRef } from './transport';

const ref: JobRef = { eventId: 'e1', type: 'invite.created', version: 1 };

describe('pgBossBinding', () => {
  it('sends only the reference, delayed when asked', async () => {
    const send = vi.fn().mockResolvedValue('job-id');
    const transport = queueTransport(pgBossBinding({ send }));
    await transport.enqueue({ ...ref, payload: { email: 'ana@example.com' } } as JobRef);
    await transport.enqueue(ref, { delaySeconds: 90 });
    expect(send.mock.calls[0]).toEqual([PGBOSS_QUEUE, ref, undefined]);
    expect(send.mock.calls[1]).toEqual([PGBOSS_QUEUE, ref, { startAfter: 90 }]);
  });
});

describe('pgBossWorkHandler', () => {
  it('runs the executor with the attempt pg-boss counted', async () => {
    const executor = vi.fn().mockResolvedValue({ status: 'done' });
    const handle = pgBossWorkHandler(createQueueConsumer({ executor }));
    await handle([{ data: ref, retryCount: 2 }]);
    expect(executor).toHaveBeenCalledWith(ref);
  });

  it('throws so pg-boss retries when the executor asks for a retry', async () => {
    const executor = vi.fn().mockResolvedValue({ status: 'retry', afterSeconds: 30, reason: 'x' });
    const handle = pgBossWorkHandler(createQueueConsumer({ executor }));
    await expect(handle([{ data: ref, retryCount: 0 }])).rejects.toThrow('retry');
  });

  it('completes a retry on the last attempt, which settle turns into a failure', async () => {
    const executor = vi.fn().mockResolvedValue({ status: 'retry', afterSeconds: 30, reason: 'x' });
    const onFailed = vi.fn();
    const handle = pgBossWorkHandler(createQueueConsumer({ executor, onFailed }));
    await expect(handle([{ data: ref, retryCount: 7 }])).resolves.toBeUndefined();
    expect(onFailed).toHaveBeenCalledWith(ref, expect.any(String));
  });

  it('completes a malformed job without running anything', async () => {
    const executor = vi.fn();
    const handle = pgBossWorkHandler(createQueueConsumer({ executor }));
    await expect(handle([{ data: { nope: true }, retryCount: 0 }])).resolves.toBeUndefined();
    expect(executor).not.toHaveBeenCalled();
  });
});

describe('pgBossConnection', () => {
  const url =
    'postgresql://u:p@pooler.example.com:5432/postgres?sslmode=require&application_name=w';

  it('leaves the URL alone without a CA', () => {
    expect(pgBossConnection(url)).toEqual({ connectionString: url });
    expect(pgBossConnection(url, '')).toEqual({ connectionString: url });
  });

  it('verifies against the CA, dropping the URL ssl settings that would override it', () => {
    const ca = '-----BEGIN CERTIFICATE-----\nx\n-----END CERTIFICATE-----';
    expect(pgBossConnection(url, ca)).toEqual({
      connectionString: 'postgresql://u:p@pooler.example.com:5432/postgres?application_name=w',
      ssl: { ca, rejectUnauthorized: true },
    });
  });

  it('accepts a one-line PEM with escaped line breaks', () => {
    const ca = '-----BEGIN CERTIFICATE-----\nx\n-----END CERTIFICATE-----';
    const oneLine = ca.replaceAll('\n', '\\n');
    expect(pgBossConnection(url, oneLine).ssl?.ca).toBe(ca);
  });

  it('keeps percent-encoded credentials intact', () => {
    const encoded = 'postgresql://us%20er:p%40ss%2Fw%3Ard@h.example.com:5432/db?sslmode=require';
    const { connectionString } = pgBossConnection(encoded, 'ca');
    const url = new URL(connectionString);
    expect([url.username, url.password, url.search]).toEqual(['us%20er', 'p%40ss%2Fw%3Ard', '']);
  });

  it('refuses a malformed URL without quoting it', () => {
    expect(() => pgBossConnection('postgres://u:secret@', 'ca')).toThrow(
      /^DATABASE_URL is not a valid URL\.$/,
    );
    try {
      pgBossConnection('not a url secret', 'ca');
    } catch (error) {
      expect(String(error)).not.toContain('secret');
    }
  });
});
