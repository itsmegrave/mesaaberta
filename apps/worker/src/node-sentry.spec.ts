import { afterEach, describe, expect, it, vi } from 'vitest';
import { setTelemetrySink } from '@mesaaberta/core/server/logger';
import type { WorkerEnv } from './index';
import { reportingWorker, type NodeSentry } from './node-sentry';

const fakeSdk = () => {
  const order: string[] = [];
  const sdk = {
    captureCheckIn: vi.fn(() => 'check-in-1'),
    flush: vi.fn(async () => true),
    withIsolationScope: vi.fn(<T>(callback: () => T) => {
      order.push('scope');
      return callback();
    }),
    logger: {},
    withScope: vi.fn(),
    captureException: vi.fn(),
    getClient: vi.fn(),
  };
  return { sdk, order };
};

afterEach(() => setTelemetrySink(null));

describe('reportingWorker (the Bun entry)', () => {
  it('checks the sweep in with its monitor, inside its own isolation scope', async () => {
    const { sdk, order } = fakeSdk();
    const run = vi.fn(async () => {
      order.push('run');
    });
    const env = { SENTRY_CRON_MONITORS: 'true' } as WorkerEnv;

    await reportingWorker(sdk as unknown as NodeSentry, run).scheduled(
      { cron: '*/5 * * * *', scheduledTime: 0 },
      env,
    );

    expect(order).toEqual(['scope', 'run']);
    expect(sdk.captureCheckIn).toHaveBeenNthCalledWith(
      1,
      { monitorSlug: 'worker-event-sweep', status: 'in_progress' },
      expect.objectContaining({ schedule: { type: 'crontab', value: '*/5 * * * *' } }),
    );
    expect(sdk.captureCheckIn).toHaveBeenLastCalledWith(
      expect.objectContaining({ monitorSlug: 'worker-event-sweep', status: 'ok' }),
    );
  });

  it('sends no check-in while the monitors are off', async () => {
    const { sdk } = fakeSdk();
    await reportingWorker(
      sdk as unknown as NodeSentry,
      vi.fn(async () => {}),
    ).scheduled({ cron: '*/5 * * * *', scheduledTime: 0 }, {} as WorkerEnv);
    expect(sdk.captureCheckIn).not.toHaveBeenCalled();
  });
});
