import type { CountName } from '@mesaaberta/core/badges/rule';
import { m } from '#lib/paraglide/messages.js';

type Choice = { count: CountName; label: () => string };

/** "Por quantidade": what the person does, then what is counted about it. */
export const BY_AMOUNT: { slug: string; label: () => string; counts: Choice[] }[] = [
  {
    slug: 'play',
    label: m.admin_badge_rule_play,
    counts: [
      { count: 'sessions_played', label: m.admin_badge_rule_sessions },
      { count: 'tables_played', label: m.admin_badge_rule_tables },
      { count: 'systems_played', label: m.admin_badge_rule_systems },
    ],
  },
  {
    slug: 'run',
    label: m.admin_badge_rule_run,
    counts: [
      { count: 'sessions_run', label: m.admin_badge_rule_sessions },
      { count: 'tables_run', label: m.admin_badge_rule_tables },
      { count: 'systems_run', label: m.admin_badge_rule_systems },
      { count: 'full_tables_run', label: m.admin_badge_rule_full },
      { count: 'players_welcomed', label: m.admin_badge_rule_people },
    ],
  },
  {
    slug: 'join',
    label: m.admin_badge_rule_join,
    counts: [{ count: 'sessions_joined', label: m.admin_badge_rule_sessions }],
  },
];

/** "Por acontecimento": something that happens to the person, once or several times. */
export const BY_EVENT: Choice[] = [
  { count: 'ratings_given', label: m.admin_badge_rule_event_rating },
  { count: 'partners_approved', label: m.admin_badge_rule_event_partner },
  { count: 'reports_upheld', label: m.admin_badge_rule_event_report },
  { count: 'campaigns_added', label: m.admin_badge_rule_event_campaign },
  { count: 'catalog_approved', label: m.admin_badge_rule_event_catalog },
];

export const actionOf = (count: string) =>
  BY_AMOUNT.find((action) => action.counts.some((choice) => choice.count === count));
