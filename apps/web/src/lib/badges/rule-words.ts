import type { EventType } from '@mesaaberta/contracts';
import type { BadgeKind } from '@mesaaberta/core/server/badges/admin';
import { m } from '#lib/paraglide/messages.js';

type Words = { counts: () => string; excludes?: () => string };

const played: Words = {
  counts: m.admin_badge_counts_played,
  excludes: m.admin_badge_excludes_played,
};
const run: Words = { counts: m.admin_badge_counts_run, excludes: m.admin_badge_excludes_run };

/**
 * What each badge's rule counts, in words for the admin. The rule itself is code
 * (`@mesaaberta/core/server/badges/catalog`): change both together.
 */
export const RULE_WORDS: Record<string, Words> = {
  'first-table': played,
  'regular-player-1': played,
  'regular-player-2': played,
  'regular-player-3': played,
  'system-explorer': { ...played, counts: m.admin_badge_counts_systems_played },
  'in-person-table': { counts: m.admin_badge_counts_in_person },
  'thoughtful-critic': { counts: m.admin_badge_counts_ratings_given },
  'gm-first': run,
  'gm-master-1': run,
  'gm-master-2': run,
  'gm-master-3': run,
  'first-100': { counts: m.admin_badge_counts_joined },
  partner: { counts: m.admin_badge_counts_partner },
  'one-shot-adventurer': { ...played, counts: m.admin_badge_counts_one_shots },
  'beloved-gm': { counts: m.admin_badge_counts_score },
  'full-table': { ...run, counts: m.admin_badge_counts_full },
  'wandering-gm': { ...run, counts: m.admin_badge_counts_systems_run },
  'open-door': { counts: m.admin_badge_counts_welcomed },
  'word-kept': { counts: m.admin_badge_counts_kept, excludes: m.admin_badge_excludes_kept },
  'table-guardian': {
    counts: m.admin_badge_counts_reports,
    excludes: m.admin_badge_excludes_reports,
  },
  promoter: { counts: m.admin_badge_counts_campaigns },
  'reliable-player': { ...played, excludes: m.admin_badge_excludes_reliable },
  curator: { counts: m.admin_badge_counts_catalog },
};

const CHECKED: Partial<Record<EventType, () => string>> = {
  TableConcluded: m.admin_badge_checked_attendance,
  TableSessionHeld: m.admin_badge_checked_attendance,
  RatingSubmitted: m.admin_badge_checked_rating,
  ProfileUpdated: m.admin_badge_checked_profile,
  PartnerApproved: m.admin_badge_checked_partner,
  ReportResolved: m.admin_badge_checked_report,
  CrowdfundingAdded: m.admin_badge_checked_crowdfunding,
  CatalogEntryApproved: m.admin_badge_checked_catalog,
};

/** When the badge is checked, from the events that trigger its rule. */
export function checkedWhen(kind: BadgeKind, triggers: readonly EventType[]): string {
  if (kind === 'manual') return m.admin_badge_checked_manual();
  if (kind === 'backfill') return m.admin_badge_checked_backfill();
  return [...new Set(triggers.flatMap((type) => CHECKED[type]?.() ?? []))].join(' ');
}
