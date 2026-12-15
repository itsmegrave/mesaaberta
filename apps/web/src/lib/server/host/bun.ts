import * as Sentry from '@sentry/sveltekit';
import type { Integration } from '@sentry/core';
import { enforceLocalOnly } from '@mesaaberta/core/server/local-only';
import type { HostBindings } from './types';

// A self-hosted stack with `LOCAL_ONLY=true` refuses to start pointed outside, and its fetches stay local.
enforceLocalOnly(process.env);

let sentryStarted = false;

/**
 * A Bun (or Node) server, for self-hosting and for the tests: the variables are the process's, the
 * process is long-lived so a promise nobody awaits still finishes (a failure is the task's own to
 * log), and there is no shared cache. The SDK is process-wide here, so it starts once, at the first
 * request whose options enable it: a health check from inside the network fails the origin guard
 * (`PUBLIC_SENTRY_ORIGIN`) and must not decide for the whole process.
 */
export const host: HostBindings = {
  name: 'bun',
  env: () => process.env as unknown as App.Locals['env'],
  waitUntil: (promise) => void promise.catch(() => undefined),
  cache: undefined,
  telemetry: (options) => {
    if (!sentryStarted && options.enabled) {
      sentryStarted = true;
      // Reports an unhandled rejection, then exits as Bun does without the SDK.
      const integrations = (options.integrations ?? []) as Integration[];
      Sentry.init({
        ...options,
        integrations: [...integrations, Sentry.onUnhandledRejectionIntegration({ mode: 'strict' })],
      });
    }
    return ({ event, resolve }) => resolve(event);
  },
};
