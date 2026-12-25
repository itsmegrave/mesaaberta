import { error } from '@sveltejs/kit';
import { badgeRuleSchema } from '@mesaaberta/core/badges/rule';
import { requireAdmin } from '#lib/server/admin-access.js';
import { readFromApi } from '#lib/server/api-read.js';
import type { RequestHandler } from './$types';

/**
 * How many people a badge's rule would give it to now, for the rule builder's preview. The path is
 * outside `/admin`, so the endpoint checks the admin itself, with the same 404.
 */
export const GET: RequestHandler = async ({ locals, url }) => {
  const admin = await requireAdmin(locals);
  const parsed = badgeRuleSchema.safeParse(Object.fromEntries(url.searchParams));
  if (!parsed.success) error(400, 'Invalid rule');
  const { badgeId, count, goal, kind = '', modality = '' } = parsed.data;
  const query = new URLSearchParams({ count, goal: String(goal), kind, modality });
  return Response.json(
    await readFromApi<{ gain: number }>(
      locals,
      admin.id,
      `/v1/admin-reads/badges/${encodeURIComponent(badgeId)}/preview?${query}`,
    ),
    { headers: { 'cache-control': 'private, no-store' } },
  );
};
