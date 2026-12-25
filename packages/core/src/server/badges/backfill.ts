import { and, asc, eq, gt, isNotNull, notExists, sql } from 'drizzle-orm';
import type { AnyDb } from '../db/client';
import { profiles, userBadges } from '../db/schema';
import type { BadgeRule } from '../../badges/rule';
import { meets, PIONEER_BADGE, statsFor } from './catalog';
import type { BadgeDefinition } from './catalog';
import { awardable, currentRules } from './rules';

export { PIONEER_BADGE };

export type BackfillSummary = {
  /** Members looked at: active accounts that finished onboarding. */
  members: number;
  /** How many members got each badge in this run (a dry run: would get it). */
  awarded: Record<string, number>;
};

const BATCH = 200;
/** Members worked out at the same time. */
const AT_ONCE = 10;

/**
 * Gives existing members the badges their history already earned. It records no `BadgeEarned`
 * event, so nobody is notified. A held or revoked badge is left as it is, so it is safe to run
 * again. `apply: false` only counts. `pioneerBefore` also gives the Pioneiro to who joined before
 * that time; leave it out to give none. `only` looks at one badge, and `rules` replaces the current
 * ones (the preview of a rule nobody saved yet). `sourceEventId` is the rule change that asked for the
 * run; without it the badges read as given before badges existed.
 *
 * shortcut: one pass over every member, a few queries each; past some thousands, count them all in
 * one query per rule instead.
 */
export async function backfillBadges(
  db: AnyDb,
  {
    apply,
    pioneerBefore,
    now = new Date(),
    only,
    rules: given,
    sourceEventId,
  }: {
    apply: boolean;
    pioneerBefore?: Date;
    now?: Date;
    only?: string;
    rules?: readonly BadgeDefinition[];
    sourceEventId?: string;
  },
): Promise<BackfillSummary> {
  const summary: BackfillSummary = { members: 0, awarded: {} };
  const count = (badgeId: string) =>
    (summary.awarded[badgeId] = (summary.awarded[badgeId] ?? 0) + 1);
  let after: string | null = null;
  const rules = awardable(given ?? (await currentRules(db))).filter(
    (rule) => !only || rule.id === only,
  );
  if (rules.length === 0 && !pioneerBefore) return summary;

  for (;;) {
    const batch: { id: string; createdAt: Date }[] = await db
      .select({ id: profiles.id, createdAt: profiles.createdAt })
      .from(profiles)
      .where(
        and(
          eq(profiles.status, 'active'),
          isNotNull(profiles.username),
          after ? gt(profiles.id, after) : undefined,
          only
            ? notExists(
                db
                  .select({ one: sql`1` })
                  .from(userBadges)
                  .where(and(eq(userBadges.profileId, profiles.id), eq(userBadges.badgeId, only))),
              )
            : undefined,
        ),
      )
      .orderBy(asc(profiles.id))
      .limit(BATCH);
    if (batch.length === 0) break;
    after = batch[batch.length - 1].id;

    const look = async (member: (typeof batch)[number]) => {
      summary.members += 1;
      const held = new Set(
        (
          await db
            .select({ id: userBadges.badgeId })
            .from(userBadges)
            .where(eq(userBadges.profileId, member.id))
        ).map((row) => row.id),
      );
      const stats = statsFor(db, member.id);
      const due: { badgeId: string; earnedBy?: BadgeRule | null }[] = [];
      for (const rule of rules)
        if (!held.has(rule.id) && (await meets(rule, stats)))
          due.push({ badgeId: rule.id, earnedBy: rule.saved?.rule });
      if (pioneerBefore && member.createdAt < pioneerBefore && !held.has(PIONEER_BADGE))
        due.push({ badgeId: PIONEER_BADGE });

      for (const { badgeId, earnedBy } of due) {
        if (apply) {
          const inserted = await db
            .insert(userBadges)
            .values({ profileId: member.id, badgeId, awardedAt: now, earnedBy, sourceEventId })
            .onConflictDoNothing()
            .returning({ id: userBadges.badgeId });
          if (inserted.length === 0) continue;
        }
        count(badgeId);
      }
    };
    for (let i = 0; i < batch.length; i += AT_ONCE)
      await Promise.all(batch.slice(i, i + AT_ONCE).map(look));
  }
  return summary;
}
