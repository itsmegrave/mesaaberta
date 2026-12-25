import type { EventType } from '@mesaaberta/contracts';
import type { BadgeRule, CountName } from '@mesaaberta/core/badges/rule';
import type { BadgeKind } from '@mesaaberta/core/server/badges/admin';
import { m } from '#lib/paraglide/messages.js';

type Words = { counts: () => string; excludes?: () => string };

const played: Words = {
  counts: m.admin_badge_counts_played,
  excludes: m.admin_badge_excludes_played,
};
const run: Words = { counts: m.admin_badge_counts_run, excludes: m.admin_badge_excludes_run };

const WORDS: Record<CountName, Words> = {
  sessions_played: played,
  tables_played: { ...played, counts: m.admin_badge_counts_tables_played },
  systems_played: { ...played, counts: m.admin_badge_counts_systems_played },
  sessions_run: run,
  tables_run: { ...run, counts: m.admin_badge_counts_tables_run },
  systems_run: { ...run, counts: m.admin_badge_counts_systems_run },
  full_tables_run: { ...run, counts: m.admin_badge_counts_full },
  players_welcomed: { counts: m.admin_badge_counts_welcomed },
  sessions_joined: { counts: m.admin_badge_counts_joined_sessions },
  ratings_given: { counts: m.admin_badge_counts_ratings_given },
  partners_approved: { counts: m.admin_badge_counts_partner },
  reports_upheld: {
    counts: m.admin_badge_counts_reports,
    excludes: m.admin_badge_excludes_reports,
  },
  campaigns_added: { counts: m.admin_badge_counts_campaigns },
  catalog_approved: { counts: m.admin_badge_counts_catalog },
  reliable_sessions: { ...played, excludes: m.admin_badge_excludes_reliable },
  tables_kept: { counts: m.admin_badge_counts_kept, excludes: m.admin_badge_excludes_kept },
  beloved_ratings: { counts: m.admin_badge_counts_score },
};

/** What a badge's rule counts, in words for the admin. Null for one no rule of ours awards. */
export function ruleWords(badgeId: string, rule: BadgeRule | null): Words | null {
  if (rule) return WORDS[rule.count];
  return badgeId === 'first-100' ? { counts: m.admin_badge_counts_joined } : null;
}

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
