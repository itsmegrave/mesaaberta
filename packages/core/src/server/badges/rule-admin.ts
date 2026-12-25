import { eq, sql } from 'drizzle-orm';
import type { BadgeRuleFact } from '@mesaaberta/contracts';
import {
  ruleOf,
  type BadgeRule,
  type BadgeRuleInput,
  type SavedBadgeRule,
} from '../../badges/rule';
import { authorize, type Actor } from '../auth/policy';
import type { AnyDb } from '../db/client';
import { badgeRules } from '../db/schema';
import { Invalid, NotFound } from '../errors';
import { recordEvent } from '../events/outbox';
import { backfillBadges } from './backfill';
import { BADGES, withRule, type BadgeDefinition } from './catalog';
import { currentRules } from './rules';

const sameRule = (a: BadgeRule, b: BadgeRule) =>
  a.count === b.count && a.goal === b.goal && a.kind === b.kind && a.modality === b.modality;

/** The badge as it is in code, when it has a rule an admin can edit. */
function inCode(badgeId: string): BadgeDefinition & { rule: BadgeRule } {
  const badge = BADGES.find((entry) => entry.id === badgeId);
  if (!badge?.rule) throw new NotFound('no such badge rule');
  return { ...badge, rule: badge.rule };
}

/** Each rung of a ladder that counts the same, at whatever tables, asks more than the one below. */
function checkLadder(rules: readonly BadgeDefinition[], badge: BadgeDefinition, rule: BadgeRule) {
  const wrong = rules.some((other) => {
    if (!badge.ladder || other.ladder !== badge.ladder || other.id === badge.id) return false;
    if (!other.rule || other.rule.count !== rule.count) return false;
    return other.tier! < badge.tier! ? other.goal >= rule.goal : other.goal <= rule.goal;
  });
  if (wrong) throw new Invalid('goal', 'ladder_order');
}

/** How many people would get the badge now if this were its rule. It writes nothing. */
export async function previewBadgeRule(
  db: AnyDb,
  actor: Actor | null,
  { badgeId, ...input }: BadgeRuleInput,
): Promise<{ gain: number }> {
  authorize(actor, 'moderation:manage');
  const rule = withRule(inCode(badgeId), ruleOf(input));
  const { awarded } = await backfillBadges(db, { apply: false, only: badgeId, rules: [rule] });
  return { gain: awarded[badgeId] ?? 0 };
}

/**
 * Changes what is saved for a badge and records `BadgeRuleChanged`, whose handler gives the badge to
 * who qualifies now. A badge back at the rule in code and not paused has no row.
 */
async function change(
  db: AnyDb,
  actor: Actor | null,
  { badgeId, reason }: { badgeId: string; reason: string },
  next: (before: SavedBadgeRule) => SavedBadgeRule,
): Promise<string[]> {
  authorize(actor, 'moderation:manage');
  const badge = inCode(badgeId);
  return db.transaction(async (tx) => {
    const t = tx as unknown as AnyDb;
    // One change at a time: each looks at the badge's row and at the rest of its ladder.
    await t.execute(sql`select pg_advisory_xact_lock(hashtext('badge-rules'))`);
    const rules = await currentRules(t);
    const before = rules.find((rule) => rule.id === badgeId)?.saved ?? {
      rule: null,
      paused: false,
    };
    const wanted = next(before);
    const after = {
      ...wanted,
      rule: wanted.rule && !sameRule(wanted.rule, badge.rule) ? wanted.rule : null,
    };
    if (
      after.paused === before.paused &&
      sameRule(after.rule ?? badge.rule, before.rule ?? badge.rule)
    )
      throw new Invalid('_errors', 'unchanged');
    checkLadder(rules, badge, after.rule ?? badge.rule);

    if (after.rule || after.paused) {
      const row = { ...after, updatedAt: new Date(), updatedBy: actor!.id };
      await t
        .insert(badgeRules)
        .values({ badgeId, ...row })
        .onConflictDoUpdate({ target: badgeRules.badgeId, set: row });
    } else await t.delete(badgeRules).where(eq(badgeRules.badgeId, badgeId));

    // The audit log says the rule in words, the one in code too.
    const fact = (saved: SavedBadgeRule): BadgeRuleFact => ({
      rule: saved.rule ?? badge.rule,
      paused: saved.paused,
    });
    return [
      await recordEvent(t, {
        type: 'BadgeRuleChanged',
        actorId: actor!.id,
        payload: { badgeId, reason, before: fact(before), after: fact(after) },
      }),
    ];
  });
}

type Reasoned = { badgeId: string; reason: string };

/** An admin builds the badge's rule. A paused badge stays paused. */
export const saveBadgeRule = (
  db: AnyDb,
  actor: Actor | null,
  { badgeId, reason, ...input }: BadgeRuleInput & { reason: string },
) =>
  change(db, actor, { badgeId, reason }, (before) => ({
    paused: before.paused,
    rule: ruleOf(input),
  }));

/** Back to the rule in code. */
export const resetBadgeRule = (db: AnyDb, actor: Actor | null, data: Reasoned) =>
  change(db, actor, data, (before) => ({ paused: before.paused, rule: null }));

/** Nobody new gets the badge until it is resumed; who holds it keeps it. */
export const pauseBadge = (db: AnyDb, actor: Actor | null, data: Reasoned) =>
  change(db, actor, data, (before) => ({ ...before, paused: true }));

export const resumeBadge = (db: AnyDb, actor: Actor | null, data: Reasoned) =>
  change(db, actor, data, (before) => ({ ...before, paused: false }));
