import { can, type Actor } from '@mesaaberta/core/server/auth/policy';

/**
 * Whether this person can report a bug (`use_bug_reports`): signed-in people with a username, since
 * the action sends anyone without one to finish their profile first.
 */
export async function bugReportsEnabled(
  locals: Pick<App.Locals, 'flags'>,
  profile: (Actor & { username: string | null }) | null,
) {
  if (!profile?.username) return false;
  return locals.flags.isEnabled('use_bug_reports', {
    id: profile.id,
    isAdmin: can(profile, 'admin:access'),
  });
}
