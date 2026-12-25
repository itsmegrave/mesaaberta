import type { BadgeRule } from '@mesaaberta/core/badges/rule';
import { lookWithRule } from './rule-texts';
import { presentationOf, type BadgePresentation } from './presentation';

export type HeldBadge = {
  badgeId: string;
  awardedAt: Date | string;
  hidden: boolean;
  backfilled: boolean;
  /** The rule an admin had saved when it was earned. */
  rule?: BadgeRule;
};

export type ShownBadge = HeldBadge & { look: BadgePresentation };

/** The held badges that have artwork yet, whatever the owner chose to hide. */
export const withLook = (badges: readonly HeldBadge[]): ShownBadge[] =>
  badges.flatMap((badge) => {
    const look = presentationOf(badge.badgeId);
    return look ? [{ ...badge, look: lookWithRule(look, badge.rule) }] : [];
  });

/** Only the highest rung held of each ladder. */
const topRungs = (shown: ShownBadge[]) =>
  shown.filter(
    (badge) =>
      !badge.look.ladder ||
      !shown.some(
        (other) => other.look.ladder === badge.look.ladder && other.look.tier > badge.look.tier,
      ),
  );

/** What a visitor sees: not what the owner hid, and only the highest rung held of a ladder. */
export const publicBadges = (badges: readonly HeldBadge[]): ShownBadge[] =>
  topRungs(withLook(badges).filter((badge) => !badge.hidden));

/**
 * What the owner sees in the same row: the visitor's badges plus the ones they hid, each ladder
 * still at its highest rung among the shown and among the hidden.
 */
export const ownerBadges = (badges: readonly HeldBadge[]): ShownBadge[] => {
  const all = withLook(badges);
  const kept = new Set([
    ...topRungs(all.filter((badge) => !badge.hidden)),
    ...topRungs(all.filter((badge) => badge.hidden)),
  ]);
  return all.filter((badge) => kept.has(badge));
};
