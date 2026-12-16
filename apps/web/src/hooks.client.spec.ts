import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const init = vi.fn();
vi.mock('@sentry/sveltekit', () => ({
  init,
  setContext: vi.fn(),
  handleErrorWithSentry: vi.fn(),
}));
vi.mock('$app/env/public', () => ({ PUBLIC_SENTRY_DSN: 'dsn', PUBLIC_SENTRY_ORIGIN: '' }));
vi.mock('#lib/observability/privacy.js', () => ({
  sentryOptionsFor: () => ({ enabled: true, dsn: 'dsn' }),
}));

const hasOwn = Object.hasOwn;

describe('browser Sentry', () => {
  beforeEach(() => {
    vi.resetModules();
    init.mockClear();
    vi.stubGlobal('location', { origin: 'https://app.example.test' });
  });
  afterEach(() => {
    Object.hasOwn = hasOwn;
    vi.unstubAllGlobals();
  });

  it('reports from a browser at the build target', async () => {
    await import('./hooks.client');
    expect(init).toHaveBeenCalledWith(expect.objectContaining({ enabled: true }));
  });

  it('stays off in a browser older than the build target (no Object.hasOwn)', async () => {
    // @ts-expect-error: removing it is the old browser this spec stands for.
    delete Object.hasOwn;
    await import('./hooks.client');
    Object.hasOwn = hasOwn; // the matcher below needs it
    expect(init).toHaveBeenCalledWith(expect.objectContaining({ enabled: false }));
  });
});
