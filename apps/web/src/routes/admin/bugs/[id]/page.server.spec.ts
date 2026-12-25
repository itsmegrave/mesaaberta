import { beforeEach, describe, expect, it, vi } from 'vitest';
import { load as loadReport } from '../../reports/[id]/+page.server';
import { load } from './+page.server';

const { readFromApi } = vi.hoisted(() => ({ readFromApi: vi.fn() }));
vi.mock('#lib/server/api-read.js', () => ({
  readFromApi,
  revivedDates: (value: unknown) => value,
}));
vi.mock('#lib/server/auth/guard.js', () => ({ requireUser: async () => ({ id: 'ana' }) }));
vi.mock('#lib/server/admin-access.js', () => ({ requireAdmin: async () => undefined }));

const id = '00000000-0000-4000-8000-000000000001';
const main = '00000000-0000-4000-8000-000000000002';
const event = (area: string) =>
  ({
    locals: {},
    params: { id },
    url: new URL(`https://x.test/admin/${area}/${id}`),
    setHeaders: () => undefined,
  }) as never;
const answer = (report: object) =>
  readFromApi.mockResolvedValue({ report: { id, duplicateOf: null, ...report }, bugReports: [] });

describe('a bug in the admin', () => {
  beforeEach(() => vi.clearAllMocks());

  it('opens on its own page, also from the reports address', async () => {
    answer({ targetType: 'bug' });
    await expect(load(event('bugs'))).resolves.toMatchObject({ report: { report: { id } } });
    await expect(loadReport(event('reports'))).rejects.toMatchObject({
      status: 303,
      location: `/admin/bugs/${id}`,
    });
  });

  it('opens the bug it was grouped under', async () => {
    answer({ targetType: 'bug', duplicateOf: main });
    await expect(load(event('bugs'))).rejects.toMatchObject({ location: `/admin/bugs/${main}` });
  });

  it('is not found when the report is about something else', async () => {
    answer({ targetType: 'table' });
    await expect(load(event('bugs'))).rejects.toMatchObject({ status: 404 });
  });
});
