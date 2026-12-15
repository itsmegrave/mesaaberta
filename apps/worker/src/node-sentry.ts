import { setTelemetrySink } from '@mesaaberta/core/server/logger';
import { createWorker } from './index';
import { checkInMonitor, type CheckInClient } from './sentry-monitor';
import { sentrySinkFor, type SinkSdk } from './sentry-sink';

/** The part of `@sentry/node` the Bun entry wires; started by the caller (entry/bun.ts). */
export type NodeSentry = SinkSdk &
  CheckInClient & { withIsolationScope: <T>(callback: () => T) => T };

/**
 * The worker on Bun with the error reporting entry.ts gives it on Cloudflare: the telemetry sink,
 * cron check-ins (when `SENTRY_CRON_MONITORS` is on), and each run or batch in its own isolation
 * scope, as `withSentry` does there, so a flag one run read never lands on another run's issue.
 */
export const reportingWorker = (sdk: NodeSentry, run?: Parameters<typeof createWorker>[0]) => {
  setTelemetrySink(sentrySinkFor(sdk));
  const worker = createWorker(run, undefined, checkInMonitor(sdk));
  return {
    scheduled: (...args: Parameters<typeof worker.scheduled>) =>
      sdk.withIsolationScope(() => worker.scheduled(...args)),
    queue: (...args: Parameters<typeof worker.queue>) =>
      sdk.withIsolationScope(() => worker.queue(...args)),
  };
};
