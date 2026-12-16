import * as Sentry from '@sentry/sveltekit';
import { PUBLIC_SENTRY_DSN, PUBLIC_SENTRY_ORIGIN } from '$app/env/public';
import { sentryOptionsFor } from '#lib/observability/privacy.js';
import { clientFamilyOf } from '#lib/observability/client-family.js';

const options = sentryOptionsFor(
  { PUBLIC_SENTRY_DSN, PUBLIC_SENTRY_ORIGIN },
  location.origin,
  import.meta.env.PROD,
);
Sentry.init({
  ...options,
  // A browser older than the build target (Vite's baseline, Chrome 111 / Safari 16.4) cannot run
  // the app: SvelteKit's data decoder needs `Object.hasOwn` and the dates need `shortOffset`. Its
  // errors (old crawlers, mostly) are noise, so it reports nothing. `Object.hasOwn` is the probe.
  enabled: options.enabled && typeof Object.hasOwn === 'function',
  // The tag the deploy built (vite.config.ts), as the server's events name it.
  release: __SENTRY_RELEASE__ || undefined,
});
// Browser and OS families only, so Web Vitals can be split by device; the user agent stays here.
const family = clientFamilyOf(navigator.userAgent);
Sentry.setContext('browser', { name: family.browser });
Sentry.setContext('os', { name: family.os });
export const handleError = Sentry.handleErrorWithSentry();
