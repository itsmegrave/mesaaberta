import type { BadgeRule, CountName, RuleFilters } from '@mesaaberta/core/badges/rule';
import type { BadgePresentation } from './presentation';
import { m } from '#lib/paraglide/messages.js';

type Words = {
  amount: (values: { count: number }) => string;
  goal: (values: { amount: string }) => string;
  earned: (values: { amount: string }) => string;
};

const WORDS: Record<CountName, Words> = {
  sessions_played: {
    amount: m.badge_rule_sessions_played_amount,
    goal: m.badge_rule_sessions_played_goal,
    earned: m.badge_rule_sessions_played_earned,
  },
  tables_played: {
    amount: m.badge_rule_tables_played_amount,
    goal: m.badge_rule_tables_played_goal,
    earned: m.badge_rule_tables_played_earned,
  },
  systems_played: {
    amount: m.badge_rule_systems_played_amount,
    goal: m.badge_rule_systems_played_goal,
    earned: m.badge_rule_systems_played_earned,
  },
  sessions_run: {
    amount: m.badge_rule_sessions_run_amount,
    goal: m.badge_rule_sessions_run_goal,
    earned: m.badge_rule_sessions_run_earned,
  },
  tables_run: {
    amount: m.badge_rule_tables_run_amount,
    goal: m.badge_rule_tables_run_goal,
    earned: m.badge_rule_tables_run_earned,
  },
  systems_run: {
    amount: m.badge_rule_systems_run_amount,
    goal: m.badge_rule_systems_run_goal,
    earned: m.badge_rule_systems_run_earned,
  },
  full_tables_run: {
    amount: m.badge_rule_full_tables_run_amount,
    goal: m.badge_rule_full_tables_run_goal,
    earned: m.badge_rule_full_tables_run_earned,
  },
  players_welcomed: {
    amount: m.badge_rule_players_welcomed_amount,
    goal: m.badge_rule_players_welcomed_goal,
    earned: m.badge_rule_players_welcomed_earned,
  },
  sessions_joined: {
    amount: m.badge_rule_sessions_joined_amount,
    goal: m.badge_rule_sessions_joined_goal,
    earned: m.badge_rule_sessions_joined_earned,
  },
  ratings_given: {
    amount: m.badge_rule_ratings_given_amount,
    goal: m.badge_rule_ratings_given_goal,
    earned: m.badge_rule_ratings_given_earned,
  },
  partners_approved: {
    amount: m.badge_rule_partners_approved_amount,
    goal: m.badge_rule_partners_approved_goal,
    earned: m.badge_rule_partners_approved_earned,
  },
  reports_upheld: {
    amount: m.badge_rule_reports_upheld_amount,
    goal: m.badge_rule_reports_upheld_goal,
    earned: m.badge_rule_reports_upheld_earned,
  },
  campaigns_added: {
    amount: m.badge_rule_campaigns_added_amount,
    goal: m.badge_rule_campaigns_added_goal,
    earned: m.badge_rule_campaigns_added_earned,
  },
  catalog_approved: {
    amount: m.badge_rule_catalog_approved_amount,
    goal: m.badge_rule_catalog_approved_goal,
    earned: m.badge_rule_catalog_approved_earned,
  },
  reliable_sessions: {
    amount: m.badge_rule_reliable_sessions_amount,
    goal: m.badge_rule_reliable_sessions_goal,
    earned: m.badge_rule_reliable_sessions_earned,
  },
  tables_kept: {
    amount: m.badge_rule_tables_kept_amount,
    goal: m.badge_rule_tables_kept_goal,
    earned: m.badge_rule_tables_kept_earned,
  },
  beloved_ratings: {
    amount: m.badge_rule_beloved_ratings_amount,
    goal: m.badge_rule_beloved_ratings_goal,
    earned: m.badge_rule_beloved_ratings_earned,
  },
};

const TABLES = {
  campaign: m.badge_rule_campaigns,
  one_shot: m.badge_rule_one_shots,
  adventure: m.badge_rule_adventures,
  open: m.badge_rule_open_campaigns,
};

/** "one-shots online": the tables the rule looks at. */
export function tablesOf({ kind, modality }: RuleFilters): string {
  const tables = kind ? TABLES[kind]() : m.badge_rule_any_tables();
  if (modality === 'online') return m.badge_rule_tables_online({ tables });
  if (modality === 'in_person') return m.badge_rule_tables_in_person({ tables });
  return tables;
}

/** "30 sessões em one-shots online": how many, and at which tables. */
export function amountOf(rule: BadgeRule): string {
  const amount = WORDS[rule.count].amount({ count: rule.goal });
  return rule.kind || rule.modality ? m.badge_rule_at({ amount, tables: tablesOf(rule) }) : amount;
}

/** What the rule asks: "Jogar 30 sessões." */
export const goalText = (rule: BadgeRule) => WORDS[rule.count].goal({ amount: amountOf(rule) });

/** The badge's look with the texts of a rule an admin saved, when there is one. */
export const lookWithRule = (
  look: BadgePresentation,
  rule: BadgeRule | undefined,
): BadgePresentation =>
  rule
    ? {
        ...look,
        description: () => WORDS[rule.count].earned({ amount: amountOf(rule) }),
        goal: () => goalText(rule),
        progress: ({ current }) => m.badge_rule_progress({ current, amount: amountOf(rule) }),
      }
    : look;
