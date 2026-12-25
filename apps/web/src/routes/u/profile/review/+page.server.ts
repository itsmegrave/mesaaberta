import { error, redirect } from '@sveltejs/kit';
import { requireUser } from '#lib/server/auth/guard.js';
import { currentReviewYear } from '@mesaaberta/core/profile/year-review';
import { routes } from '@mesaaberta/core/routes';
import type { PageServerLoad } from './$types';

// "Sua Retrospectiva": the signed-in person's own, of this year, or of the last one through
// January (the changelog and the year-end popup link here).
export const load: PageServerLoad = async ({ locals, url }) => {
  await requireUser(locals, url);
  const profile = await locals.getProfile();
  if (!profile?.username) error(404, 'Not found');
  redirect(303, `${routes.profile(profile.username)}/review/${currentReviewYear(new Date())}`);
};
