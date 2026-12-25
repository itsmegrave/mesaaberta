import { error } from '@sveltejs/kit';
import { loadRead } from '#lib/server/reads/load.js';
import { bugReportSchema } from '@mesaaberta/core/moderation/reports';
import { bugReportsEnabled } from '#lib/server/bug-reports.js';
import { followAction } from '#lib/server/follows/action.js';
import { moderationAction } from '#lib/server/moderation/form-action.js';
import { signedInHomeEnabled } from '#lib/server/profile/signed-in-home.js';
import type { Actions, PageServerLoad } from './$types';

// Visitors, and members without `use_signed_in_home`, get the landing page; the others their Início.
// A member whose profile the api could not read gets the error page (503, with "try again"), not
// the visitors' landing: that would look like being signed out.
export const load: PageServerLoad = async (event) => {
  const profile = await event.locals.getProfile().catch(async (cause) => {
    if (!(await event.locals.getUser())) return null;
    event.locals.log.error('home.profile_load_failed', { error: cause });
    error(503, 'Service unavailable');
  });
  if (profile && (await signedInHomeEnabled(event.locals, profile))) return loadRead(event, 'home');
  return loadRead(event, 'preview');
};

export const actions: Actions = {
  // Seguir next to the people "Você já jogou com" suggests.
  follow: followAction,
  // "Relatar bug", posted here from every page.
  reportBug: moderationAction(bugReportSchema, ['details', 'page'], {
    path: '/v1/reports/bug',
    body: (data, { request }) => ({ ...data, browser: request.headers.get('user-agent') ?? '' }),
    allow: async ({ locals }) => bugReportsEnabled(locals, await locals.getProfile()),
  }),
};
