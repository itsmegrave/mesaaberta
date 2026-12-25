import { error } from '@sveltejs/kit';
import type { badgeAdmin } from '@mesaaberta/core/server/badges/admin';
import { readFromApi } from '#lib/server/api-read.js';
import { requireAdmin } from '#lib/server/admin-access.js';
import { badgesEnabled } from '#lib/server/badges/enabled.js';
import { requireUser } from '#lib/server/auth/guard.js';
import { badgeRuleActions } from '#lib/server/moderation/admin-actions.js';
import type { Actions, PageServerLoad } from './$types';

// The rule builder of one badge. A badge with no editable rule (given by the team or the backfill,
// or an extension's) has no such page.
export const load: PageServerLoad = async ({ locals, url, params, setHeaders }) => {
  await requireUser(locals, url);
  const admin = await requireAdmin(locals);
  setHeaders({ 'cache-control': 'private, no-store' });
  if (!(await badgesEnabled(locals, (await locals.getProfile())!))) error(404, 'Not found');
  const { badgeId, rule, saved, paused } = await readFromApi<
    NonNullable<Awaited<ReturnType<typeof badgeAdmin>>>
  >(locals, admin.id, `/v1/admin-reads/badges/${encodeURIComponent(params.id)}`);
  if (!rule) error(404, 'Not found');
  return { badge: { badgeId, rule, saved, paused } };
};

export const actions: Actions = badgeRuleActions;
