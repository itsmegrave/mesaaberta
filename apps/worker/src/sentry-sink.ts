import type * as CloudflareSentry from '@sentry/cloudflare';
import type { FeatureFlagsIntegration } from '@sentry/core';
import type { TelemetrySink } from '@mesaaberta/core/server/logger';

/** The part of a Sentry SDK the sink calls; `@sentry/cloudflare` and `@sentry/node` both fit. */
export type SinkSdk = Pick<
  typeof CloudflareSentry,
  'logger' | 'withScope' | 'captureException' | 'getClient'
>;

/** The worker's telemetry sink, for whichever SDK its entry runs: logs, handled errors and flags. */
export const sentrySinkFor = (sdk: SinkSdk): TelemetrySink => ({
  log: (level, msg, fields) => sdk.logger[level](msg, fields),
  capture: (error, tags) =>
    sdk.withScope((scope) => {
      scope.setTags(tags as Record<string, string | number | boolean | null | undefined>);
      sdk.captureException(error);
    }),
  flag: (name, enabled) =>
    sdk
      .getClient()
      ?.getIntegrationByName<FeatureFlagsIntegration>('FeatureFlags')
      ?.addFeatureFlag(name, enabled),
});
