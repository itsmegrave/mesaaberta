import { z } from 'zod';
import type { EventType } from '@mesaaberta/contracts';
import { BADGE_REASON_MAX } from './grants';

const SESSION: readonly EventType[] = ['TableConcluded', 'TableSessionHeld'];

type Count = {
  /** The events that move it: the badge is checked after them. */
  triggers: readonly EventType[];
  /** Whether it can be narrowed to a kind of table and a modality. */
  filters?: true;
  /** Only this badge asks it, and it asks nothing else: just the number changes. */
  only?: string;
  /** The lowest number it can ask for; 1 when left out. */
  min?: number;
};

/**
 * What a badge's rule can count. The names are stored in `badge_rules` and `user_badges`: adding one
 * is safe at any time, renaming or removing one is not. `statsFor` measures them
 * (`server/badges/catalog.ts`) and the web app has their words (`lib/badges/rule-texts.ts`).
 */
export const COUNTS = {
  sessions_played: { triggers: SESSION, filters: true },
  tables_played: { triggers: SESSION, filters: true },
  systems_played: { triggers: SESSION, filters: true },
  sessions_run: { triggers: SESSION, filters: true },
  tables_run: { triggers: SESSION, filters: true },
  systems_run: { triggers: SESSION, filters: true },
  full_tables_run: { triggers: SESSION, filters: true },
  players_welcomed: { triggers: SESSION, filters: true },
  sessions_joined: { triggers: SESSION, filters: true },
  ratings_given: { triggers: ['RatingSubmitted'] },
  partners_approved: { triggers: ['PartnerApproved'] },
  // Never the first report: the badge and its date would tell the reported person who reported them.
  reports_upheld: { triggers: ['ReportResolved'], min: 3 },
  campaigns_added: { triggers: ['CrowdfundingAdded'] },
  catalog_approved: { triggers: ['CatalogEntryApproved'] },
  reliable_sessions: { triggers: SESSION, only: 'reliable-player' },
  tables_kept: { triggers: SESSION, only: 'word-kept' },
  beloved_ratings: { triggers: ['RatingSubmitted'], only: 'beloved-gm' },
} as const satisfies Record<string, Count>;

export type CountName = keyof typeof COUNTS;
export const COUNT_NAMES = Object.keys(COUNTS) as [CountName, ...CountName[]];
export const countOf = (name: CountName): Count => COUNTS[name];

export const goalMin = (name: CountName) => countOf(name).min ?? 1;

export const RULE_KINDS = ['campaign', 'one_shot', 'adventure', 'open'] as const;
export const RULE_MODALITIES = ['online', 'in_person'] as const;
export const RULE_GOAL_MAX = 1000;

export type RuleFilters = {
  kind?: (typeof RULE_KINDS)[number];
  modality?: (typeof RULE_MODALITIES)[number];
};
/** One condition: what is counted, at which tables, and how many it takes. */
export type BadgeRule = { count: CountName; goal: number } & RuleFilters;

/** What an admin saved for a badge. A null rule is the one in code. */
export type SavedBadgeRule = { rule: BadgeRule | null; paused: boolean };

const optional = <T extends readonly [string, ...string[]]>(values: T) =>
  z
    .union([z.literal(''), z.enum(values)])
    .optional()
    .transform((value) => value || undefined);

const badgeId = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);
const reason = z.string().trim().min(1).max(BADGE_REASON_MAX);
const ruleFields = {
  badgeId,
  count: z.enum(COUNT_NAMES),
  kind: optional(RULE_KINDS),
  modality: optional(RULE_MODALITIES),
  goal: z.coerce.number().int().min(1).max(RULE_GOAL_MAX),
};

/** A count and a filter that do not go together, or a count that is another badge's own. */
const fits = (
  rule: { badgeId: string; count: CountName; goal: number; kind?: string; modality?: string },
  ctx: z.RefinementCtx,
) => {
  const count = countOf(rule.count);
  if (count.only && count.only !== rule.badgeId)
    ctx.addIssue({ code: 'custom', path: ['count'], message: 'not_allowed' });
  if (rule.goal < goalMin(rule.count))
    ctx.addIssue({ code: 'custom', path: ['goal'], message: 'too_small' });
  for (const filter of ['kind', 'modality'] as const)
    if (rule[filter] && !count.filters)
      ctx.addIssue({ code: 'custom', path: [filter], message: 'not_allowed' });
};

/** A rule as the builder at `/admin/badges/[id]/rule` sends it, without the reason (the preview). */
export const badgeRuleSchema = z.object(ruleFields).superRefine(fits);
/** The same, to save it: the reason goes to the audit log. */
export const saveBadgeRuleSchema = z.object({ ...ruleFields, reason }).superRefine(fits);
export type BadgeRuleInput = BadgeRule & { badgeId: string };

/** Pausing a badge, resuming it, or going back to the rule in code. */
export const badgeRuleActionSchema = z.object({ badgeId, reason });

/** The rule alone, with no empty filter, as it is stored. */
export const ruleOf = ({ count, goal, kind, modality }: BadgeRule): BadgeRule => ({
  count,
  goal,
  ...(kind && { kind }),
  ...(modality && { modality }),
});
