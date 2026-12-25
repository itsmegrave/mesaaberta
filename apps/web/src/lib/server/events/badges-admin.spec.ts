import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { eq, inArray } from 'drizzle-orm';
import { events, notifications, profiles, userBadges } from '@mesaaberta/core/server/db/schema';
import { createTestDb } from '../db/test-db';
import {
  adminBadgesOf,
  badgeAdmin,
  badgeCatalogAdmin,
  grantBadge,
  knownBadges,
  revokeBadge,
} from '@mesaaberta/core/server/badges/admin';
import { badgeHandler, badgeNoticeHandler } from '@mesaaberta/core/server/badges/handlers';
import { heldBadges } from '@mesaaberta/core/server/badges/reads';
import { moderationDecisions } from '@mesaaberta/core/server/moderation/decisions';
import { Forbidden, Invalid, NotFound } from '@mesaaberta/core/server/errors';
import type { StoredEvent } from '@mesaaberta/core/server/events/types';

let test: Awaited<ReturnType<typeof createTestDb>>;
const [ana, bia, admin] = [
  '00000000-0000-4000-8000-000000007001',
  '00000000-0000-4000-8000-000000007002',
  '00000000-0000-4000-8000-000000007003',
];
const staff = { id: admin, role: 'admin' as const, status: 'active' as const };
const member = { id: bia, role: 'member' as const, status: 'active' as const };
const now = new Date('2026-10-26T12:00:00Z');

beforeAll(async () => {
  test = await createTestDb();
  await test.db.insert(profiles).values([
    { id: ana, username: 'ana' },
    { id: bia, username: 'bia' },
    { id: admin, username: 'adm', role: 'admin' },
  ]);
});
afterAll(() => test.close());
beforeEach(async () => {
  await test.db.delete(notifications);
  await test.db.delete(events);
  await test.db.delete(userBadges);
  await test.db.insert(userBadges).values([
    {
      profileId: ana,
      badgeId: 'first-table',
      awardedAt: new Date('2026-10-02T00:00:00Z'),
      sourceEventId: ana,
    },
    { profileId: ana, badgeId: 'pioneer', awardedAt: new Date('2026-10-03T00:00:00Z') },
    { profileId: bia, badgeId: 'first-table', revokedAt: new Date('2026-10-04T00:00:00Z') },
  ]);
});

const eventOf = async (id: string) => {
  const [row] = await test.db.select().from(events).where(eq(events.id, id));
  return row;
};

describe('grantBadge', () => {
  it('gives a manual badge, names the admin and tells the person', async () => {
    const [id] = await grantBadge(
      test.db,
      staff,
      { profileId: ana, badgeId: 'community-helper', reason: 'Ajudou no Discord' },
      now,
    );
    const event = await eventOf(id);
    expect(event).toMatchObject({
      type: 'BadgeGranted',
      actorId: admin,
      payload: { profileId: ana, badgeId: 'community-helper', reason: 'Ajudou no Discord' },
    });
    expect((await heldBadges(test.db, ana)).map((badge) => badge.badgeId)).toContain(
      'community-helper',
    );

    await badgeNoticeHandler.handle(event as unknown as StoredEvent, test.db);
    const [notice] = await test.db
      .select()
      .from(notifications)
      .where(eq(notifications.recipientId, ana));
    expect(notice).toMatchObject({
      type: 'badge_earned',
      metadata: { badgeId: 'community-helper' },
    });
  });

  it('gives back a revoked badge, which a rule never does', async () => {
    await grantBadge(
      test.db,
      staff,
      { profileId: bia, badgeId: 'first-table', reason: 'Engano' },
      now,
    );
    const [row] = await test.db.select().from(userBadges).where(eq(userBadges.profileId, bia));
    expect(row).toMatchObject({
      revokedAt: null,
      revokeReason: null,
      grantedBy: admin,
      awardedAt: now,
    });
  });

  it('refuses a badge held already, a rule badge never held, and an unknown id', async () => {
    const give = (profileId: string, badgeId: string) =>
      grantBadge(test.db, staff, { profileId, badgeId, reason: 'x' }, now);
    await expect(give(ana, 'first-table')).rejects.toEqual(new Invalid('badgeId', 'closed'));
    await expect(give(ana, 'gm-first')).rejects.toEqual(new Invalid('badgeId', 'not_found'));
    await expect(give(ana, 'no-such-badge')).rejects.toEqual(new Invalid('badgeId', 'not_found'));
    expect(await test.db.select().from(events)).toEqual([]);
  });

  it('is for admins only, and only for an account that exists', async () => {
    await expect(
      grantBadge(test.db, member, { profileId: ana, badgeId: 'community-helper', reason: 'x' }),
    ).rejects.toBeInstanceOf(Forbidden);
    await expect(
      grantBadge(test.db, staff, {
        profileId: '00000000-0000-4000-8000-000000007999',
        badgeId: 'community-helper',
        reason: 'x',
      }),
    ).rejects.toBeInstanceOf(NotFound);
  });
});

describe('revokeBadge', () => {
  it('takes it off the profile with the reason, records it and tells nobody', async () => {
    const [id] = await revokeBadge(
      test.db,
      staff,
      { profileId: ana, badgeId: 'first-table', reason: 'Mesa falsa' },
      now,
    );
    expect(await eventOf(id)).toMatchObject({
      type: 'BadgeRevoked',
      actorId: admin,
      payload: { profileId: ana, badgeId: 'first-table', reason: 'Mesa falsa' },
    });
    expect((await heldBadges(test.db, ana)).map((badge) => badge.badgeId)).toEqual(['pioneer']);
    expect(badgeNoticeHandler.types).not.toContain('BadgeRevoked');
    expect(badgeHandler.types).not.toContain('BadgeRevoked');

    const { held } = await adminBadgesOf(test.db, staff, ana);
    expect(held.find((badge) => badge.badgeId === 'first-table')).toMatchObject({
      revokedAt: now,
      revokeReason: 'Mesa falsa',
    });
  });

  it('refuses a badge the person does not hold', async () => {
    await expect(
      revokeBadge(test.db, staff, { profileId: bia, badgeId: 'first-table', reason: 'x' }),
    ).rejects.toEqual(new Invalid('badgeId', 'not_found'));
  });
});

describe('the admin reads', () => {
  it('says an extension badge that no event triggers is given by the team', () => {
    const badge = { id: 'by-hand', triggers: [], goal: 1, measure: async () => 0 };
    expect(knownBadges([badge])[0]).toEqual({ badgeId: 'by-hand', kind: 'manual' });
  });

  it("counts each badge's holders and revocations, every known badge listed", async () => {
    const catalog = await badgeCatalogAdmin(test.db, staff);
    expect(catalog.map((badge) => badge.badgeId)).toEqual(knownBadges().map((b) => b.badgeId));
    expect(catalog.find((badge) => badge.badgeId === 'first-table')).toEqual({
      badgeId: 'first-table',
      kind: 'rule',
      paused: false,
      holders: 1,
      revoked: 1,
    });
    expect(catalog.find((badge) => badge.badgeId === 'pioneer')).toMatchObject({
      kind: 'backfill',
      holders: 1,
    });
    expect(catalog.find((badge) => badge.badgeId === 'community-helper')).toMatchObject({
      kind: 'manual',
      holders: 0,
    });
    await expect(badgeCatalogAdmin(test.db, member)).rejects.toBeInstanceOf(Forbidden);
  });

  it("lists a person's badges with where each came from, and what can still be given", async () => {
    await grantBadge(
      test.db,
      staff,
      { profileId: ana, badgeId: 'community-helper', reason: 'x' },
      now,
    );
    const { held, grantable } = await adminBadgesOf(test.db, staff, ana);
    expect(held.map(({ badgeId, source, grantedBy }) => ({ badgeId, source, grantedBy }))).toEqual([
      { badgeId: 'community-helper', source: 'grant', grantedBy: 'adm' },
      { badgeId: 'pioneer', source: 'backfill', grantedBy: null },
      { badgeId: 'first-table', source: 'rule', grantedBy: null },
    ]);
    expect(grantable).toEqual([]);
    expect((await adminBadgesOf(test.db, staff, bia)).grantable).toEqual(['community-helper']);
  });
});

describe('the decisions', () => {
  it('checks the reason and runs the same services for the web and the api', async () => {
    const { schema, apply } = moderationDecisions['badge.grant'];
    expect(
      schema.safeParse({ profileId: ana, badgeId: 'community-helper', reason: '  ' }).success,
    ).toBe(false);
    const data = schema.parse({ profileId: ana, badgeId: 'community-helper', reason: ' Ajudou ' });
    const ids = await apply(test.db, staff, data);
    expect((await eventOf((ids as string[])[0])).payload).toMatchObject({ reason: 'Ajudou' });
    await moderationDecisions['badge.revoke'].apply(test.db, staff, data);
    expect((await heldBadges(test.db, ana)).map((badge) => badge.badgeId)).not.toContain(
      'community-helper',
    );
  });
});

describe('badgeAdmin', () => {
  const page = (badgeId: string, query = '') =>
    badgeAdmin(test.db, staff, badgeId, new URLSearchParams(query));

  it('says the goal, the ladder and who holds it now, how each one got it', async () => {
    expect(await page('first-table')).toMatchObject({
      badgeId: 'first-table',
      kind: 'rule',
      goal: 1,
      ladder: [],
      total: 1,
      revoked: 1,
      holders: [{ id: ana, username: 'ana', source: 'rule' }],
    });
    expect((await page('regular-player-2'))!.ladder).toEqual([
      { badgeId: 'regular-player-1', goal: 5, holders: 0 },
      { badgeId: 'regular-player-2', goal: 25, holders: 0 },
      { badgeId: 'regular-player-3', goal: 100, holders: 0 },
    ]);
    expect(await page('pioneer')).toMatchObject({
      kind: 'backfill',
      goal: null,
      holders: [{ source: 'backfill' }],
    });
  });

  it('answers the size that "Mostrar mais" asks for', async () => {
    const people = Array.from({ length: 24 }, (_, i) => ({
      id: `00000000-0000-4000-8000-0000000071${String(i).padStart(2, '0')}`,
      username: `holder${i}`,
    }));
    await test.db.insert(profiles).values(people);
    await test.db
      .insert(userBadges)
      .values(people.map(({ id }) => ({ profileId: id, badgeId: 'first-table' })));
    expect((await page('first-table'))!.holders).toHaveLength(20);
    expect((await page('first-table', 'size=50'))!.holders).toHaveLength(25);
    await test.db.delete(profiles).where(
      inArray(
        profiles.id,
        people.map(({ id }) => id),
      ),
    );
  });

  it('is null for an unknown badge or a page past the last, and for admins only', async () => {
    expect(await page('no-such-badge')).toBeNull();
    expect(await page('first-table', 'page=2')).toBeNull();
    await expect(
      badgeAdmin(test.db, member, 'first-table', new URLSearchParams()),
    ).rejects.toBeInstanceOf(Forbidden);
  });
});

describe("a person's progress", () => {
  const progressOf = async (profileId: string) =>
    new Map(
      (await adminBadgesOf(test.db, staff, profileId)).progress.map((row) => [row.badgeId, row]),
    );

  it('counts toward the next rung and the single badges, not what the person holds', async () => {
    const progress = await progressOf(ana);
    expect(progress.has('first-table')).toBe(false);
    expect(progress.get('regular-player-1')).toEqual({
      badgeId: 'regular-player-1',
      current: 0,
      goal: 5,
      blocker: null,
    });
    expect(progress.has('regular-player-2')).toBe(false);
    expect(progress.has('first-100')).toBe(false);
  });

  it('says a revoked badge is kept away by the revocation', async () => {
    expect((await progressOf(bia)).get('first-table')).toMatchObject({
      blocker: { reason: 'revoked', at: new Date('2026-10-04T00:00:00Z') },
    });
  });

  it('says what keeps the reliable badge away and until when', async () => {
    const at = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
    await test.db.insert(events).values({
      type: 'PlayerLeft',
      payload: { playerId: ana, reason: 'removed' },
      createdAt: at,
    });
    expect((await progressOf(ana)).get('reliable-player')).toMatchObject({
      current: 0,
      goal: 10,
      blocker: { reason: 'removed', at, until: new Date(at.getTime() + 180 * 24 * 3600 * 1000) },
    });
  });

  it('shows the score beside the ratings for the beloved badge', async () => {
    expect((await progressOf(ana)).get('beloved-gm')).toMatchObject({
      current: 0,
      goal: 10,
      rating: { score: null, needs: 4.5 },
    });
  });
});
