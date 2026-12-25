import type { RequestEvent } from '@sveltejs/kit';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFromApi } from '#lib/server/api-read.js';
import { GET } from './+server';

vi.mock('#lib/server/api-read.js', () => ({ readFromApi: vi.fn(async () => ({ gain: 4 })) }));

const ask = async (role: string, query: string) =>
  GET({
    locals: { getProfile: async () => ({ id: 'someone', role, status: 'active' }) },
    url: new URL(`https://x.test/api/admin/badge-rule?${query}`),
  } as unknown as RequestEvent as Parameters<typeof GET>[0]);

beforeEach(() => vi.clearAllMocks());

describe('GET /api/admin/badge-rule', () => {
  it('asks the api how many would gain the badge, only with a rule it can read', async () => {
    const response = await ask('admin', 'badgeId=partner&count=sessions_run&goal=3&kind=open');
    expect(await response.json()).toEqual({ gain: 4 });
    expect(vi.mocked(readFromApi).mock.lastCall?.slice(1)).toEqual([
      'someone',
      '/v1/admin-reads/badges/partner/preview?count=sessions_run&goal=3&kind=open&modality=',
    ]);
    await expect(ask('admin', 'badgeId=../users&count=sessions_run&goal=3')).rejects.toMatchObject({
      status: 400,
    });
  });

  it('answers 404 to anyone else, without asking', async () => {
    await expect(ask('member', 'badgeId=partner&count=sessions_run&goal=3')).rejects.toMatchObject({
      status: 404,
    });
    expect(readFromApi).not.toHaveBeenCalled();
  });
});
