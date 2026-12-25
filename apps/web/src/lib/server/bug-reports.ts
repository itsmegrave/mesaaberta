import { can, type Actor } from '@mesaaberta/core/server/auth/policy';

/** Whether this person can report a bug (`use_bug_reports`): signed-in people only. */
export async function bugReportsEnabled(locals: Pick<App.Locals, 'flags'>, profile: Actor | null) {
  if (!profile) return false;
  return locals.flags.isEnabled('use_bug_reports', {
    id: profile.id,
    isAdmin: can(profile, 'admin:access'),
  });
}
