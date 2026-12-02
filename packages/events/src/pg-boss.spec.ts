import { describe, expect, it, vi } from 'vitest';
import { createQueueConsumer, queueTransport } from './cloudflare-queues';
import { PGBOSS_QUEUE, pgBossBinding, pgBossWorkHandler } from './pg-boss';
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
