import { and, asc, desc, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { BadgeDecision } from '../../badges/grants';
import { pageNumber } from '../../admin/catalog';
import { pageSizeOf } from '../../admin/list';
import { authorize, type Actor } from '../auth/policy';
import type { AnyDb } from '../db/client';
import { profiles, userBadges } from '../db/schema';
import { Invalid, NotFound } from '../errors';
import { recordEvent } from '../events/outbox';
import { BELOVED_SCORE, MANUAL_BADGES, PIONEER_BADGE, RELIABLE_MS, statsFor } from './catalog';
import type { BadgeRule } from '../../badges/rule';
import { currentRules, ruleBadges } from './rules';

/** How a badge is given: by a rule after an event, only by the backfill, or only by an admin. */
export type BadgeKind = 'rule' | 'backfill' | 'manual';

/** Every badge id there is, in the catalog's order (the extensions' after), with how it is given. */
export const knownBadges = (
  rules = ruleBadges(),
): readonly { badgeId: string; kind: BadgeKind }[] => [
  // An extension's badge that no event triggers is given by its own admin action.
  ...rules.map((rule) => ({
    badgeId: rule.id,
    kind: rule.triggers.length > 0 ? ('rule' as const) : ('manual' as const),
  })),
  { badgeId: PIONEER_BADGE, kind: 'backfill' },
  ...MANUAL_BADGES.map((badgeId) => ({ badgeId, kind: 'manual' as const })),
];

const isKnown = (badgeId: string) => knownBadges().some((badge) => badge.badgeId === badgeId);

/**
 * `/admin/badges`: every badge with how many people hold it now and how many had it taken away.
 * An id in `user_badges` that the catalog no longer has is left out.
 */
export async function badgeCatalogAdmin(db: AnyDb, actor: Actor | null) {
  authorize(actor, 'moderation:manage');
  const counted = await db
    .select({
      badgeId: userBadges.badgeId,
      holders: sql<number>`count(*) filter (where ${userBadges.revokedAt} is null)`.mapWith(Number),
      revoked: sql<number>`count(*) filter (where ${userBadges.revokedAt} is not null)`.mapWith(
        Number,
      ),
    })
    .from(userBadges)
    .groupBy(userBadges.badgeId);
  const counts = new Map(counted.map((row) => [row.badgeId, row]));
  const saved = new Map((await currentRules(db)).map((rule) => [rule.id, rule.saved]));
  return knownBadges().map((badge) => ({
    ...badge,
    holders: counts.get(badge.badgeId)?.holders ?? 0,
    revoked: counts.get(badge.badgeId)?.revoked ?? 0,
    paused: saved.get(badge.badgeId)?.paused ?? false,
  }));
}

/** A grant names the admin; a rule names its event; the backfill names neither. */
const sourceOf = (row: { grantedById: string | null; sourceEventId: string | null }) =>
  row.grantedById
    ? ('grant' as const)
    : row.sourceEventId
      ? ('rule' as const)
      : ('backfill' as const);

/**
 * `/admin/badges/[id]`: one badge's goal, the ladder it is on, and a page of who holds it, the
 * latest first. Null for an id there is not and for a page past the last.
 */
export async function badgeAdmin(
  db: AnyDb,
  actor: Actor | null,
  badgeId: string,
  params: URLSearchParams,
) {
  const catalog = await badgeCatalogAdmin(db, actor);
  const badge = catalog.find((entry) => entry.badgeId === badgeId);
  if (!badge) return null;
  const page = pageNumber(params.get('page'));
  const pageSize = pageSizeOf(params);
  if (page > Math.max(1, Math.ceil(badge.holders / pageSize))) return null;

  const rules = await currentRules(db);
  const rule = rules.find((entry) => entry.id === badgeId);
  const rows = await db
    .select({
      id: profiles.id,
      username: profiles.username,
      awardedAt: userBadges.awardedAt,
      sourceEventId: userBadges.sourceEventId,
      grantedById: userBadges.grantedBy,
    })
    .from(userBadges)
    .innerJoin(profiles, eq(profiles.id, userBadges.profileId))
    .where(and(eq(userBadges.badgeId, badgeId), isNull(userBadges.revokedAt)))
    .orderBy(desc(userBadges.awardedAt), asc(profiles.id))
    .limit(pageSize)
    .offset((page - 1) * pageSize);
  return {
    badgeId,
    kind: badge.kind,
    goal: rule?.goal ?? null,
    // What an admin can edit, for the badges with one condition; `saved` says it is not the code's.
    rule: rule?.rule ?? null,
    saved: !!rule?.saved?.rule,
    paused: badge.paused,
    triggers: rule?.triggers ?? [],
    ladder: rule?.ladder
      ? rules
          .filter((entry) => entry.ladder === rule.ladder)
          .map((entry) => ({
            badgeId: entry.id,
            goal: entry.goal,
            holders: catalog.find((row) => row.badgeId === entry.id)!.holders,
          }))
      : [],
    total: badge.holders,
    revoked: badge.revoked,
    page,
    pageSize,
    holders: rows.map(({ sourceEventId, grantedById, ...row }) => ({
      ...row,
      source: sourceOf({ sourceEventId, grantedById }),
    })),
  };
}

export type BadgeBlocker =
  { reason: 'revoked'; at: Date } | { reason: 'no_show' | 'removed'; at: Date; until: Date };

export type AdminBadgeProgress = {
  badgeId: string;
  /** What the rule counted, past the goal too when something else keeps the badge away. */
  current: number;
  goal: number;
  /** The rule an admin saved, for its words; left out for the one in code. */
  rule?: BadgeRule;
  paused?: boolean;
  blocker: BadgeBlocker | null;
  /** The GM's score, for the badge that asks for one besides the count. */
  rating?: { score: number | null; needs: number };
};

/**
 * What the rules count for one person toward each badge they do not hold: the next rung of each
 * ladder, every single badge, and the ones taken away. "100!" is out: it depends only on the signup.
 */
async function progressFor(
  db: AnyDb,
  profileId: string,
  rows: readonly { badgeId: string; revokedAt: Date | null }[],
): Promise<AdminBadgeProgress[]> {
  const had = new Map(rows.map((row) => [row.badgeId, row.revokedAt]));
  const stats = statsFor(db, profileId);
  const rules = await currentRules(db);
  const missing = rules.filter((rule) => {
    if (rule.triggers.length === 0) return false;
    if (rule.unlisted && rule.id !== 'beloved-gm') return false;
    if (had.has(rule.id)) return had.get(rule.id) !== null;
    return !rules.some(
      (other) =>
        rule.ladder !== undefined &&
        other.ladder === rule.ladder &&
        (other.tier ?? 0) < (rule.tier ?? 0) &&
        !had.has(other.id),
    );
  });
  return Promise.all(
    missing.map(async (rule) => {
      const revokedAt = had.get(rule.id);
      const own = { rule: rule.saved?.rule ?? undefined, paused: rule.saved?.paused };
      const revoked = revokedAt ? { reason: 'revoked' as const, at: revokedAt } : null;
      if (rule.id === 'beloved-gm') {
        const { score, count: total } = await stats.gmRating();
        return {
          badgeId: rule.id,
          ...own,
          current: total,
          goal: rule.goal,
          blocker: revoked,
          rating: { score, needs: BELOVED_SCORE },
        };
      }
      if (rule.id === 'reliable-player') {
        const against = await stats.unreliableSince();
        return {
          badgeId: rule.id,
          ...own,
          current: await stats.sessionsPlayed(),
          goal: rule.goal,
          blocker:
            revoked ??
            (against && { ...against, until: new Date(against.at.getTime() + RELIABLE_MS) }),
        };
      }
      return {
        badgeId: rule.id,
        ...own,
        current: await rule.measure(stats),
        goal: rule.goal,
        blocker: revoked,
      };
    }),
  );
}

/**
 * The badges on the user's admin page: every one the person has or had, revoked ones included, with
 * who granted it; the manual badges an admin can still give them; and how far the rules have
 * counted toward the ones they do not hold.
 */
export async function adminBadgesOf(db: AnyDb, actor: Actor | null, profileId: string) {
  authorize(actor, 'moderation:manage');
  const granter = alias(profiles, 'granter');
  const rows = await db
    .select({
      badgeId: userBadges.badgeId,
      awardedAt: userBadges.awardedAt,
      sourceEventId: userBadges.sourceEventId,
      grantedBy: granter.username,
      grantedById: userBadges.grantedBy,
      revokedAt: userBadges.revokedAt,
      revokeReason: userBadges.revokeReason,
      hidden: userBadges.hidden,
    })
    .from(userBadges)
    .leftJoin(granter, eq(granter.id, userBadges.grantedBy))
    .where(eq(userBadges.profileId, profileId))
    .orderBy(desc(userBadges.awardedAt), asc(userBadges.badgeId));
  const had = new Set(rows.map((row) => row.badgeId));
  return {
    held: rows.map(({ sourceEventId, grantedById, ...row }) => ({
      ...row,
      source: sourceOf({ sourceEventId, grantedById }),
    })),
    grantable: MANUAL_BADGES.filter((badgeId) => !had.has(badgeId)),
    progress: await progressFor(db, profileId, rows),
  };
}

/** The person a badge goes to: an account that is there and finished signing up. */
async function lockHolder(db: AnyDb, profileId: string) {
  const [person] = await db
    .select({ id: profiles.id })
    .from(profiles)
    .where(and(eq(profiles.id, profileId), isNotNull(profiles.username)))
    .for('update');
  if (!person) throw new NotFound('no such profile');
}

/**
 * An admin gives a badge: a manual one the person does not have, or one taken away earlier, given
 * back. It records `BadgeGranted`, which puts the badge's notice in their bell.
 */
export async function grantBadge(
  db: AnyDb,
  actor: Actor | null,
  { profileId, badgeId, reason }: BadgeDecision,
  now = new Date(),
): Promise<string[]> {
  authorize(actor, 'moderation:manage');
  if (!isKnown(badgeId)) throw new Invalid('badgeId', 'not_found');
  return db.transaction(async (tx) => {
    const t = tx as unknown as AnyDb;
    await lockHolder(t, profileId);
    const [row] = await t
      .select({ revokedAt: userBadges.revokedAt })
      .from(userBadges)
      .where(and(eq(userBadges.profileId, profileId), eq(userBadges.badgeId, badgeId)));
    if (row && !row.revokedAt) throw new Invalid('badgeId', 'closed');
    if (row) {
      await t
        .update(userBadges)
        .set({ revokedAt: null, revokeReason: null, grantedBy: actor!.id, awardedAt: now })
        .where(and(eq(userBadges.profileId, profileId), eq(userBadges.badgeId, badgeId)));
    } else {
      // Only a manual badge is given from nothing: the others come from their rule.
      if (!MANUAL_BADGES.includes(badgeId)) throw new Invalid('badgeId', 'not_found');
      await t
        .insert(userBadges)
        .values({ profileId, badgeId, awardedAt: now, grantedBy: actor!.id });
    }
    return [
      await recordEvent(t, {
        type: 'BadgeGranted',
        actorId: actor!.id,
        payload: { profileId, badgeId, reason },
      }),
    ];
  });
}

/**
 * An admin takes a badge away. The row stays, revoked with the reason, so no rule gives it again;
 * only a grant does. The person is not told.
 */
export async function revokeBadge(
  db: AnyDb,
  actor: Actor | null,
  { profileId, badgeId, reason }: BadgeDecision,
  now = new Date(),
): Promise<string[]> {
  authorize(actor, 'moderation:manage');
  return db.transaction(async (tx) => {
    const t = tx as unknown as AnyDb;
    await lockHolder(t, profileId);
    const revoked = await t
      .update(userBadges)
      .set({ revokedAt: now, revokeReason: reason })
      .where(
        and(
          eq(userBadges.profileId, profileId),
          eq(userBadges.badgeId, badgeId),
          isNull(userBadges.revokedAt),
        ),
      )
      .returning({ id: userBadges.badgeId });
    if (revoked.length === 0) throw new Invalid('badgeId', 'not_found');
    return [
      await recordEvent(t, {
        type: 'BadgeRevoked',
        actorId: actor!.id,
        payload: { profileId, badgeId, reason },
      }),
    ];
  });
}
