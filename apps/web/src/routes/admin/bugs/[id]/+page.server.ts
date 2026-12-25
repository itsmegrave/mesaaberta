import { error, redirect } from '@sveltejs/kit';
import { bugActions, reportActions } from '#lib/server/moderation/admin-actions.js';
import { load as loadReport } from '../../reports/[id]/+page.server.js';
import type { Actions, PageServerLoad } from './$types';

// The same report and the same checks as `/admin/reports/[id]`, for the site's own bugs only.
export const load: PageServerLoad = async (event) => {
  const { report } = (await loadReport(event as never)) as Exclude<
    Awaited<ReturnType<typeof loadReport>>,
    void
  >;
  if (report.report.targetType !== 'bug') error(404, 'Not found');
  // One report of a group (the bell links to it) opens the bug it was grouped under.
  if (report.report.duplicateOf) redirect(303, `/admin/bugs/${report.report.duplicateOf}`);
  return { report };
};

const { review, accept, dismiss } = reportActions;
export const actions: Actions = { review, accept, dismiss, ungroup: bugActions.ungroup };
