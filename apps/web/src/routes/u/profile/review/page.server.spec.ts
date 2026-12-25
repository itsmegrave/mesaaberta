import { afterEach, describe, expect, it, vi } from 'vitest';
import { load } from './+page.server';

vi.mock('#lib/server/auth/guard.js', () => ({ requireUser: vi.fn() }));

afterEach(() => vi.useRealTimers());

describe('/u/profile/review', () => {
  it.each([
    ['2026-12-25T12:00:00Z', 2026],
    ['2027-01-10T12:00:00Z', 2026],
  ])('at %s opens the Retrospectiva of %i', async (now, year) => {
    vi.useFakeTimers({ now: new Date(now), toFake: ['Date'] });
    const event = {
      locals: { getProfile: async () => ({ username: 'ana' }) },
      url: new URL('https://mesaaberta.app/u/profile/review'),
    } as unknown as Parameters<typeof load>[0];
    await expect(load(event)).rejects.toMatchObject({
      status: 303,
      location: `/u/ana/review/${year}`,
    });
  });
});
