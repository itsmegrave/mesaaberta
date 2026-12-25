import { extensions } from '../extensions/index';
import type { Extension } from '../extensions/contract';
import { badgeRuleSchema, ruleOf, type BadgeRule, type SavedBadgeRule } from '../../badges/rule';
import type { AnyDb } from '../db/client';
import { badgeRules } from '../db/schema';
import { BADGES, MANUAL_BADGES, PIONEER_BADGE, withRule, type BadgeDefinition } from './catalog';

/**
 * Every badge a rule awards: the catalog's, then the extensions' (`Extension.badges`), such as a
 * supporter badge from the private package. An id the app already uses is refused, so an extension
 * cannot take over a public badge or the people who hold it.
 */
export function ruleBadges(list: readonly Extension[] = extensions): readonly BadgeDefinition[] {
  const own = list.flatMap((extension) => extension.badges ?? []);
  if (own.length === 0) return BADGES;
  const taken = new Set<string>([
    ...BADGES.map((rule) => rule.id),
    PIONEER_BADGE,
    ...MANUAL_BADGES,
  ]);
  for (const rule of own) {
    if (taken.has(rule.id)) throw new Error(`Extension badge "${rule.id}" is already taken`);
    taken.add(rule.id);
  }
  return [...BADGES, ...own];
}

/**
 * A stored rule read back, or null when this version does not know what it counts (one saved by a
 * later version, after a rollback).
 */
export function storedRule(badgeId: string, stored: unknown): BadgeRule | null {
  const parsed = badgeRuleSchema.safeParse({ ...(stored as object | null), badgeId });
  return parsed.success ? ruleOf(parsed.data) : null;
}

/**
 * `ruleBadges` with what the admins saved over them (`badge_rules`). A paused badge is in the list,
 * with `saved.paused`: `awardable` leaves it out.
 */
export async function currentRules(db: AnyDb): Promise<readonly BadgeDefinition[]> {
  const rows = await db
    .select({ badgeId: badgeRules.badgeId, rule: badgeRules.rule, paused: badgeRules.paused })
    .from(badgeRules);
  const saved = new Map<string, SavedBadgeRule>(
    rows.map(({ badgeId, rule, paused }) => [badgeId, { rule: storedRule(badgeId, rule), paused }]),
  );
  return ruleBadges().map((badge) => {
    const over = badge.rule && saved.get(badge.id);
    if (!over) return badge;
    return { ...(over.rule ? withRule(badge, over.rule) : badge), saved: over };
  });
}

/** The badges someone can get now. */
export const awardable = (rules: readonly BadgeDefinition[]) =>
  rules.filter((badge) => !badge.saved?.paused);
