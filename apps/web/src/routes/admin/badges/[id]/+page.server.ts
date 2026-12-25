import { error } from '@sveltejs/kit';
import type { badgeAdmin } from '@mesaaberta/core/server/badges/admin';
import { readFromApi, revivedDates } from '#lib/server/api-read.js';
import { requireAdmin } from '#lib/server/admin-access.js';
import { badgesEnabled } from '#lib/server/badges/enabled.js';
import { requireUser } from '#lib/server/auth/guard.js';
import type { PageServerLoad } from './$types';

// One badge's rule and who holds it. An unknown badge and a page past the last are the api's 404.
export const load: PageServerLoad = async ({ locals, url, params, setHeaders }) => {
  await requireUser(locals, url);
  await requireAdmin(locals);
  setHeaders({ 'cache-control': 'private, no-store' });
  const profile = (await locals.getProfile())!;
  if (!(await badgesEnabled(locals, profile))) error(404, 'Not found');
  const page = url.searchParams.get('page');
  return {
    badge: revivedDates(
      await readFromApi<NonNullable<Awaited<ReturnType<typeof badgeAdmin>>>>(
        locals,
        profile.id,
        `/v1/admin-reads/badges/${encodeURIComponent(params.id)}${page ? `?${new URLSearchParams({ page })}` : ''}`,
      ),
    ),
  };
};
