import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import {
  badgeRules,
  events,
  profiles,
  ratings,
  gameTables,
  systems,
  userBadges,
} from '@mesaaberta/core/server/db/schema';
import { badgeRuleSchema, saveBadgeRuleSchema } from '@mesaaberta/core/badges/rule';
import { badgeAdmin, adminBadgesOf, badgeCatalogAdmin } from '@mesaaberta/core/server/badges/admin';
import { badgeHandler, badgeRuleHandler } from '@mesaaberta/core/server/badges/handlers';
import { heldBadges } from '@mesaaberta/core/server/badges/reads';
import { currentRules } from '@mesaaberta/core/server/badges/rules';
import {
  pauseBadge,
  previewBadgeRule,
  resetBadgeRule,
  resumeBadge,
  saveBadgeRule,
} from '@mesaaberta/core/server/badges/rule-admin';
import { auditLog } from '@mesaaberta/core/server/moderation/admin';
import { Forbidden, NotFound } from '@mesaaberta/core/server/errors';
import type { StoredEvent } from '@mesaaberta/core/server/events/types';
import { createTestDb } from '../db/test-db';

let test: Awaited<ReturnType<typeof createTestDb>>;
const [ana, bia, admin] = [1, 2, 3].map((n) => `00000000-0000-4000-8000-00000000710${n}`);
const staff = { id: admin, role: 'admin' as const, status: 'active' as const };
const member = { id: bia, role: 'member' as const, status: 'active' as const };
const badgeId = 'thoughtful-critic';
const reason = 'Meta alta demais';
const critic = (goal: number) => ({ badgeId, count: 'ratings_given' as const, goal, reason });

beforeAll(async () => {
  test = await createTestDb();
  await test.db.insert(profiles).values([
    { id: ana, username: 'ana' },
    { id: bia, username: 'bia' },
    { id: admin, username: 'adm', role: 'admin' },
  ]);
  const [system] = await test.db
    .insert(systems)
    .values({ name: 'Regra', slug: 'regra' })
    .returning();
  // Ana rated three tables and Bia one.
  for (let n = 0; n < 3; n += 1) {
    const [table] = await test.db
      .insert(gameTables)
      .values({
        slug: `regra-${n}`,

        title: 'Mesa',
        gmId: admin,
        systemId: system.id,
        capacity: 4,
        kind: 'one_shot',
        modality: 'online',
        status: 'concluded',
        startsAt: new Date('2026-12-01T00:00:00Z'),
        durationMinutes: 180,
        timezone: 'America/Sao_Paulo',
      })
      .returning();
    await test.db.insert(ratings).values(
      (n === 0 ? [ana, bia] : [ana]).map((playerId) => ({
        tableId: table.id,
        playerId,
        gmScore: 5,
      })),
    );
  }
});
afterAll(() => test.close());
beforeEach(async () => {
  await test.db.delete(events);
  await test.db.delete(userBadges);
  await test.db.delete(badgeRules);
});

const stored = async (id: string) =>
  (await test.db.select().from(events).where(eq(events.id, id)))[0] as unknown as StoredEvent;
/** Runs a change and then what the outbox would run after it. */
const settle = async (change: Promise<string[]>) => {
  const [id] = await change;
  const event = await stored(id);
  await badgeRuleHandler.handle(event, test.db);
  return event;
};
const holds = async (profileId: string) =>
  (await heldBadges(test.db, profileId)).filter((badge) => badge.badgeId === badgeId);

describe('the rule an admin builds', () => {
  it('refuses a filter the count does not take, another badge’s own count and a number out of range', () => {
    const ok = {
      badgeId: 'first-table',
      count: 'sessions_played',
      kind: '',
      modality: '',
      goal: '3',
    };
    expect(badgeRuleSchema.safeParse(ok).success).toBe(true);
    for (const wrong of [
      { badgeId, count: 'ratings_given', goal: '3', kind: 'one_shot' },
      { ...ok, count: 'tables_kept' },
      { ...ok, count: 'reports_upheld', goal: '2' },
      { ...ok, count: 'drop table' },
      { ...ok, kind: 'raid' },
      { ...ok, goal: '0' },
      { ...ok, goal: '1001' },
      { ...ok, goal: '2.5' },
      { ...ok, goal: '' },
    ])
      expect(badgeRuleSchema.safeParse(wrong).success, JSON.stringify(wrong)).toBe(false);
    expect(saveBadgeRuleSchema.safeParse({ ...ok, reason: ' ' }).success).toBe(false);
  });

  it('previews who would gain it and writes nothing', async () => {
    expect(await previewBadgeRule(test.db, staff, critic(3))).toEqual({ gain: 1 });
    expect(await previewBadgeRule(test.db, staff, critic(1))).toEqual({ gain: 2 });
    expect(await test.db.select().from(userBadges)).toEqual([]);
    expect(await test.db.select().from(badgeRules)).toEqual([]);
  });

  it('gives the badge untold to who qualifies now, and remembers the rule it was earned by', async () => {
    const event = await settle(saveBadgeRule(test.db, staff, critic(3)));

    expect(event.payload).toEqual({
      badgeId,
      reason,
      before: { rule: { count: 'ratings_given', goal: 10 }, paused: false },
      after: { rule: { count: 'ratings_given', goal: 3 }, paused: false },
    });
    expect(await holds(ana)).toMatchObject([
      { rule: { count: 'ratings_given', goal: 3 }, backfilled: false },
    ]);
    expect(await holds(bia)).toEqual([]);
    expect(await test.db.select().from(events).where(eq(events.type, 'BadgeEarned'))).toEqual([]);

    // Raising it takes from nobody, and the badge still says what the person did.
    await settle(saveBadgeRule(test.db, staff, critic(5)));
    expect(await holds(ana)).toMatchObject([{ rule: { goal: 3 } }]);
  });

  it('checks the badge after the events that move the new count', async () => {
    await saveBadgeRule(test.db, staff, { ...critic(1), count: 'sessions_run' });
    const rule = (await currentRules(test.db)).find((entry) => entry.id === badgeId)!;
    expect(rule.triggers).toContain('TableSessionHeld');
    expect(rule.triggers).not.toContain('RatingSubmitted');
    expect(badgeHandler.types).toEqual(expect.arrayContaining([...rule.triggers]));
  });

  it('gives nobody a paused badge until it is resumed', async () => {
    await settle(
      saveBadgeRule(test.db, staff, critic(3)).then(async (ids) => {
        await pauseBadge(test.db, staff, { badgeId, reason });
        return ids;
      }),
    );
    const [{ tableId }] = await test.db.select().from(ratings).where(eq(ratings.playerId, ana));
    await badgeHandler.handle(
      {
        id: ana,
        type: 'RatingSubmitted',
        createdAt: new Date(),
        actorId: ana,
        payload: { tableId, playerId: ana },
      } as unknown as StoredEvent,
      test.db,
    );
    expect(await holds(ana)).toEqual([]);

    await settle(resumeBadge(test.db, staff, { badgeId, reason }));
    expect(await holds(ana)).toHaveLength(1);
  });

  it('goes back to the rule in code', async () => {
    await saveBadgeRule(test.db, staff, critic(3));
    await resetBadgeRule(test.db, staff, { badgeId, reason });
    expect(await test.db.select().from(badgeRules)).toEqual([]);
    expect(await badgeAdmin(test.db, staff, badgeId, new URLSearchParams())).toMatchObject({
      goal: 10,
      saved: false,
      paused: false,
    });
    await expect(resetBadgeRule(test.db, staff, { badgeId, reason })).rejects.toThrow('unchanged');
  });

  it('keeps the order of a ladder whose rungs count the same thing', async () => {
    const rung = (goal: number, count: 'sessions_played' | 'tables_played' = 'sessions_played') =>
      saveBadgeRule(test.db, staff, { badgeId: 'regular-player-2', count, goal, reason });
    await expect(rung(5)).rejects.toMatchObject({ field: 'goal', message: 'ladder_order' });
    await expect(rung(100)).rejects.toMatchObject({ field: 'goal' });
    await rung(30);
    // The same count at some tables only is still the same ladder.
    await expect(
      saveBadgeRule(test.db, staff, {
        badgeId: 'regular-player-3',
        count: 'sessions_played',
        modality: 'online',
        goal: 1,
        reason,
      }),
    ).rejects.toMatchObject({ message: 'ladder_order' });
    await rung(3, 'tables_played');
  });

  it('is only for admins and for the badges with an editable rule', async () => {
    await expect(saveBadgeRule(test.db, member, critic(3))).rejects.toThrow(Forbidden);
    await expect(previewBadgeRule(test.db, member, critic(3))).rejects.toThrow(Forbidden);
    await expect(pauseBadge(test.db, null, { badgeId, reason })).rejects.toThrow(Forbidden);
    for (const id of ['first-100', 'pioneer', 'nope'])
      await expect(saveBadgeRule(test.db, staff, { ...critic(3), badgeId: id })).rejects.toThrow(
        NotFound,
      );
  });

  it('falls back to the rule in code for a stored one this version does not know', async () => {
    await test.db.insert(badgeRules).values({ badgeId, rule: { count: 'future', goal: 2 } });
    expect((await currentRules(test.db)).find((rule) => rule.id === badgeId)?.goal).toBe(10);
  });

  it('shows in the audit log, the catalog and the person’s progress', async () => {
    await saveBadgeRule(test.db, staff, critic(4));
    await pauseBadge(test.db, staff, { badgeId, reason });

    const log = await auditLog(test.db, staff, new URLSearchParams());
    expect(log?.rows[0]).toMatchObject({
      type: 'BadgeRuleChanged',
      badgeId,
      reason,
      badgeRule: { before: { paused: false }, after: { paused: true, rule: { goal: 4 } } },
    });
    expect(
      (await badgeCatalogAdmin(test.db, staff)).find((badge) => badge.badgeId === badgeId)?.paused,
    ).toBe(true);
    const { progress } = await adminBadgesOf(test.db, staff, ana);
    expect(progress.find((row) => row.badgeId === badgeId)).toMatchObject({
      current: 3,
      goal: 4,
      paused: true,
      rule: { goal: 4 },
    });
  });

  it('stays away from a badge that was taken from someone', async () => {
    await test.db.insert(userBadges).values({ profileId: ana, badgeId, revokedAt: new Date() });
    await settle(saveBadgeRule(test.db, staff, critic(1)));
    const [row] = await test.db
      .select()
      .from(userBadges)
      .where(and(eq(userBadges.profileId, ana), eq(userBadges.badgeId, badgeId)));
    expect(row.revokedAt).not.toBeNull();
    expect(await holds(bia)).toHaveLength(1);
  });
});
