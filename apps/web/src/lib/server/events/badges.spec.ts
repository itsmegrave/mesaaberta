import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import {
  crowdfundings,
  events,
  gameTables,
  notifications,
  partners,
  profiles,
  ratings,
  registrations,
  reports,
  systems,
  tableSessionAttendance,
  tableSessions,
  tableSessionSignups,
  tags,
  userBadges,
} from '@mesaaberta/core/server/db/schema';
import { createTestDb } from '../db/test-db';
import { badgeHandler, badgeNoticeHandler } from '@mesaaberta/core/server/badges/handlers';
import { BADGES, statsFor } from '@mesaaberta/core/server/badges/catalog';
import type { DomainEvent, StoredEvent } from '@mesaaberta/core/server/events/types';

let test: Awaited<ReturnType<typeof createTestDb>>;
const id = (n: number) => `00000000-0000-4000-8000-0000000040${String(n).padStart(2, '0')}`;
const gm = id(1);
const [p1, p2] = [id(2), id(3)];
let sequence = 0;
let counter = 0;
let systemIds: string[] = [];

beforeAll(async () => {
  test = await createTestDb();
  await test.db.insert(profiles).values([
    { id: gm, username: 'mestra' },
    { id: p1, username: 'jogadora' },
    { id: p2, username: 'ausente' },
  ]);
  systemIds = (await test.db.select({ id: systems.id }).from(systems).limit(6)).map((s) => s.id);
});
afterAll(() => test.close());
beforeEach(async () => {
  await test.db.delete(userBadges);
  await test.db.delete(notifications);
  await test.db.delete(events);
  await test.db.delete(ratings);
  await test.db.delete(registrations);
  await test.db.delete(gameTables);
  await test.db.delete(partners);
});

const stored = (event: DomainEvent): StoredEvent => ({
  ...event,
  id: `00000000-0000-4000-8000-${String(++sequence).padStart(12, '0')}`,
  actorId: null,
  createdAt: new Date('2026-10-01T12:00:00Z'),
  attempts: 0,
});

/** Before sessions were tracked, when a concluded table counts as one. */
const untracked = { createdAt: new Date('2026-08-01T00:00:00Z') };

/** A concluded table with its players; `absent` are marked as not having shown up. */
async function concluded(
  players: string[],
  absent: string[] = [],
  system = systemIds[0],
  inPerson = false,
) {
  const slug = `badge-${++counter}`;
  const [table] = await test.db
    .insert(gameTables)
    .values({
      slug,
      title: slug,
      kind: 'one_shot',
      capacity: 5,
      startsAt: new Date('2026-09-01T08:00:00Z'),
      durationMinutes: 180,
      timezone: 'America/Sao_Paulo',
      gmId: gm,
      systemId: system,
      status: 'concluded',
      ...untracked,
      ...(inPerson ? { modality: 'in_person' as const, locationArea: 'Centro' } : {}),
    })
    .returning();
  if (players.length)
    await test.db.insert(registrations).values(
      players.map((playerId) => ({
        tableId: table.id,
        playerId,
        status: 'confirmed' as const,
        attended: absent.includes(playerId) ? false : null,
      })),
    );
  return stored({
    type: 'TableConcluded',
    payload: { tableId: table.id, slug, title: slug, absentPlayerIds: absent },
  });
}

const held = async (profileId: string) =>
  (await test.db.select().from(userBadges).where(eq(userBadges.profileId, profileId)))
    .map((row) => row.badgeId)
    .sort();
const earnedEvents = async () =>
  (await test.db.select().from(events)).filter((event) => event.type === 'BadgeEarned');

describe('badges-v1', () => {
  it('awards the first table to a player and to the GM', async () => {
    await badgeHandler.handle(await concluded([p1]), test.db);

    expect(await held(p1)).toEqual(['first-table']);
    expect(await held(gm)).toEqual(['gm-first']);
    expect(await earnedEvents()).toHaveLength(2);
  });

  it('does not count a session the player was marked absent from', async () => {
    await badgeHandler.handle(await concluded([p1, p2], [p2]), test.db);

    expect(await held(p1)).toEqual(['first-table']);
    expect(await held(p2)).toEqual([]);
  });

  it('awards nothing twice when the event is retried', async () => {
    const event = await concluded([p1]);
    await badgeHandler.handle(event, test.db);
    await badgeHandler.handle(event, test.db);

    expect(await held(p1)).toEqual(['first-table']);
    expect(await earnedEvents()).toHaveLength(2);
  });

  it('does not give back a revoked badge', async () => {
    const event = await concluded([p1]);
    await badgeHandler.handle(event, test.db);
    await test.db
      .update(userBadges)
      .set({ revokedAt: new Date(), revokeReason: 'abuse' })
      .where(and(eq(userBadges.profileId, p1), eq(userBadges.badgeId, 'first-table')));
    await test.db.delete(events);

    await badgeHandler.handle(event, test.db);

    expect(
      (await test.db.select().from(userBadges)).find((b) => b.profileId === p1)?.revokedAt,
    ).not.toBeNull();
    expect(await earnedEvents()).toEqual([]);
  });

  it('climbs the ladder at five sessions and counts five different systems', async () => {
    let last!: StoredEvent;
    for (let n = 0; n < 5; n += 1) {
      last = await concluded([p1], [], systemIds[n]);
      if (n < 4) await badgeHandler.handle(last, test.db);
    }
    expect(await held(p1)).toEqual(['first-table']);

    await badgeHandler.handle(last, test.db);

    expect(await held(p1)).toEqual(['first-table', 'regular-player-1', 'system-explorer']);
    // Five tables of five systems: the GM ran three or more.
    expect(await held(gm)).toEqual(['gm-first', 'gm-master-1', 'wandering-gm']);
  });

  it('awards the in-person badge to the GM and the players present, not to the absent', async () => {
    await badgeHandler.handle(await concluded([p1, p2], [p2], systemIds[0], true), test.db);

    expect(await held(p1)).toContain('in-person-table');
    expect(await held(gm)).toContain('in-person-table');
    expect(await held(p2)).toEqual([]);
  });

  it('gives no in-person badge for an online table', async () => {
    await badgeHandler.handle(await concluded([p1]), test.db);

    expect(await held(p1)).not.toContain('in-person-table');
  });

  it('awards the critic on the tenth rating', async () => {
    for (let n = 0; n < 10; n += 1) {
      const event = await concluded([p1]);
      const tableId = (event.payload as { tableId: string }).tableId;
      await test.db.insert(ratings).values({ tableId, playerId: p1, gmScore: 5 } as never);
    }
    const trigger = stored({
      type: 'RatingSubmitted',
      payload: { tableId: id(90), slug: 'x', playerId: p1 },
    });

    await badgeHandler.handle(trigger, test.db);

    expect(await held(p1)).toEqual(['thoughtful-critic']);
  });

  it('awards the partner badge once a partner of the submitter is approved', async () => {
    await test.db.insert(partners).values({
      submitterId: p1,
      name: 'Loja',
      logoPath: `partners/${p1}/logo.png`,
      approvedAt: new Date(),
    } as never);

    await badgeHandler.handle(
      stored({
        type: 'PartnerApproved',
        payload: { submitterId: p1 } as never,
      }),
      test.db,
    );

    expect(await held(p1)).toEqual(['partner']);
  });

  it('gives the first 100 to who signed up among the first hundred, and not to the 101st', async () => {
    const people = Array.from({ length: 101 }, (_, i) => ({
      id: `00000000-0000-4000-8000-000000050${String(i).padStart(3, '0')}`,
      username: `cedo${i}`,
      createdAt: new Date(Date.UTC(2026, 0, 1, 0, i)),
    }));
    // The three profiles of the other tests joined later than all of them.
    await test.db.update(profiles).set({ createdAt: new Date('2026-06-01T00:00:00Z') });
    await test.db.insert(profiles).values(people);
    const update = (profileId: string) =>
      badgeHandler.handle(
        stored({ type: 'ProfileUpdated', payload: { profileId, changes: {} } }),
        test.db,
      );

    await update(people[99].id);
    await update(people[100].id);

    const held = async (profileId: string) =>
      (await test.db.select().from(userBadges).where(eq(userBadges.profileId, profileId))).map(
        (row) => row.badgeId,
      );
    expect(await held(people[99].id)).toEqual(['first-100']);
    expect(await held(people[100].id)).toEqual([]);
    await test.db.delete(profiles).where(eq(profiles.username, 'cedo0'));
  });

  it('keeps the catalog ids valid and unique', () => {
    const ids = BADGES.map((badge) => badge.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const badgeId of ids) expect(badgeId).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  });
});

describe('badges-v1, phase 2', () => {
  /** A table run by the GM, with the given confirmed players, concluded unless `status` says. */
  async function table(
    players: string[],
    {
      kind = 'one_shot' as 'one_shot' | 'adventure',
      capacity = 5,
      system = systemIds[0],
      status = 'concluded' as 'concluded' | 'not_held' | 'disabled',
      startsAt = new Date(Date.UTC(2026, 8, 1 + counter)),
    } = {},
  ) {
    const slug = `phase-${++counter}`;
    const [row] = await test.db
      .insert(gameTables)
      .values({
        slug,
        title: slug,
        kind,
        capacity,
        startsAt,
        durationMinutes: 180,
        timezone: 'America/Sao_Paulo',
        gmId: gm,
        systemId: system,
        status,
        ...untracked,
      })
      .returning();
    if (players.length)
      await test.db
        .insert(registrations)
        .values(
          players.map((playerId) => ({ tableId: row.id, playerId, status: 'confirmed' as const })),
        );
    return stored({
      type: 'TableConcluded',
      payload: { tableId: row.id, slug, title: slug, absentPlayerIds: [] },
    });
  }

  it('awards the one-shot adventurer on the tenth one-shot, not counting adventures', async () => {
    let last!: StoredEvent;
    for (let n = 0; n < 9; n += 1) last = await table([p1]);
    await table([p1], { kind: 'adventure' });
    await badgeHandler.handle(last, test.db);
    expect(await held(p1)).not.toContain('one-shot-adventurer');

    await badgeHandler.handle(await table([p1]), test.db);
    expect(await held(p1)).toContain('one-shot-adventurer');
  });

  it('keeps the reliable player away while a no-show or a removal is recent', async () => {
    let last!: StoredEvent;
    for (let n = 0; n < 10; n += 1) last = await table([p1, p2]);
    const tableId = (last.payload as { tableId: string }).tableId;
    await test.db.insert(reports).values({
      reporterId: gm,
      targetType: 'player',
      targetId: p1,
      tableId,
      reason: 'no_show',
      status: 'resolved',
    } as never);
    await test.db.insert(events).values({
      type: 'PlayerLeft',
      payload: { tableId, slug: 'x', playerId: p2, reason: 'left' },
      processedAt: new Date(),
    });
    await badgeHandler.handle(last, test.db);
    expect(await held(p1)).not.toContain('reliable-player');
    expect(await held(p2)).toContain('reliable-player');

    await test.db.delete(reports);
    await test.db.delete(userBadges);
    await test.db.insert(events).values({
      type: 'PlayerLeft',
      payload: { tableId, slug: 'x', playerId: p1, reason: 'removed' },
      processedAt: new Date(),
    });
    await badgeHandler.handle({ ...last, id: id(93) }, test.db);
    expect(await held(p1)).not.toContain('reliable-player');
  });

  it('awards the full table to a GM with five tables that filled every seat', async () => {
    let last!: StoredEvent;
    for (let n = 0; n < 4; n += 1) last = await table([p1, p2], { capacity: 2 });
    await table([p1], { capacity: 2 });
    await badgeHandler.handle(last, test.db);
    expect(await held(gm)).not.toContain('full-table');

    await badgeHandler.handle(await table([p1, p2], { capacity: 2 }), test.db);
    expect(await held(gm)).toContain('full-table');
  });

  it('awards the open door at 25 different players, counted once each', async () => {
    const guests = Array.from({ length: 25 }, (_, n) => ({
      id: `00000000-0000-4000-8000-000000060${String(n).padStart(3, '0')}`,
      username: `convidada${n}`,
    }));
    await test.db.insert(profiles).values(guests);
    await table(guests.slice(0, 12).map((guest) => guest.id));
    const repeat = await table(guests.slice(0, 12).map((guest) => guest.id));
    await badgeHandler.handle(repeat, test.db);
    expect(await held(gm)).not.toContain('open-door');

    await badgeHandler.handle(await table(guests.slice(12).map((guest) => guest.id)), test.db);
    expect(await held(gm)).toContain('open-door');
    await test.db.delete(registrations);
    for (const guest of guests) await test.db.delete(profiles).where(eq(profiles.id, guest.id));
  });

  it('awards the word kept after ten tables in a row, a cancelled one restarting the count', async () => {
    for (let n = 0; n < 5; n += 1) await table([]);
    await table([], { status: 'disabled' });
    let last!: StoredEvent;
    for (let n = 0; n < 9; n += 1) last = await table([]);
    await badgeHandler.handle(last, test.db);
    expect(await held(gm)).not.toContain('word-kept');

    await badgeHandler.handle(await table([]), test.db);
    expect(await held(gm)).toContain('word-kept');
  });

  it('awards the beloved GM from the rating, to the GM it is about', async () => {
    const players = Array.from({ length: 10 }, (_, n) => ({
      id: `00000000-0000-4000-8000-000000061${String(n).padStart(3, '0')}`,
      username: `avaliadora${n}`,
    }));
    await test.db.insert(profiles).values(players);
    let trigger!: StoredEvent;
    for (const player of players) {
      const event = await table([player.id]);
      const tableId = (event.payload as { tableId: string }).tableId;
      await test.db.insert(ratings).values({ tableId, playerId: player.id, gmScore: 5 } as never);
      trigger = stored({
        type: 'RatingSubmitted',
        payload: { tableId, slug: 'x', playerId: player.id },
      });
    }

    await badgeHandler.handle(trigger, test.db);

    expect(await held(gm)).toContain('beloved-gm');
    await test.db.delete(ratings);
    await test.db.delete(registrations);
    for (const player of players) await test.db.delete(profiles).where(eq(profiles.id, player.id));
  });

  it('awards the guardian on the third report an admin accepted', async () => {
    const tableId = (
      (await table([p1])).payload as {
        tableId: string;
      }
    ).tableId;
    const file = (status: 'resolved' | 'dismissed') =>
      test.db
        .insert(reports)
        .values({
          reporterId: p1,
          targetType: 'table',
          targetId: tableId,
          tableId,
          reason: 'other',
          status,
        } as never)
        .returning({ id: reports.id });
    await file('resolved');
    await file('resolved');
    // A site bug that got fixed is not guarding the tables.
    await test.db.insert(reports).values({
      reporterId: p1,
      targetType: 'bug',
      targetId: id(95),
      reason: 'other',
      status: 'resolved',
    });
    const [dismissed] = await file('dismissed');
    const resolved = (reportId: string) =>
      stored({ type: 'ReportResolved', payload: { reportId, reporterId: p1 } });
    await badgeHandler.handle(resolved(dismissed.id), test.db);
    expect(await held(p1)).not.toContain('table-guardian');

    const [third] = await file('resolved');
    await badgeHandler.handle(resolved(third.id), test.db);
    expect(await held(p1)).toContain('table-guardian');
    await test.db.delete(reports);
  });

  it('awards the promoter to the member who added three campaigns still up', async () => {
    const add = (n: number, removed = false) =>
      test.db.insert(crowdfundings).values({
        submitterId: p1,
        url: `https://www.catarse.me/campanha-${n}`,
        platform: 'catarse',
        name: `Campanha ${n}`,
        owner: 'Editora',
        startsOn: '2026-10-01',
        endsOn: '2026-11-01',
        ...(removed ? { removedAt: new Date() } : {}),
      } as never);
    const added = {
      ...stored({ type: 'CrowdfundingAdded', payload: { crowdfundingId: id(91), name: 'x' } }),
      actorId: p1,
    };
    await add(1);
    await add(2);
    await add(3, true);
    await badgeHandler.handle(added, test.db);
    expect(await held(p1)).not.toContain('promoter');

    await add(4);
    await badgeHandler.handle({ ...added, id: id(92) }, test.db);
    expect(await held(p1)).toContain('promoter');
    await test.db.delete(crowdfundings);
  });

  it('awards the curator to whoever suggested the entry an admin approved', async () => {
    const [tag] = await test.db
      .insert(tags)
      .values({
        name: 'Horror cósmico',
        slug: 'horror-cosmico-badge',
        status: 'approved',
        suggestedBy: p1,
      })
      .returning({ id: tags.id });

    await badgeHandler.handle(
      stored({
        type: 'CatalogEntryApproved',
        payload: { kind: 'tag', entryId: tag.id, name: 'Horror cósmico' },
      }),
      test.db,
    );

    expect(await held(p1)).toContain('curator');
    await test.db.delete(tags).where(eq(tags.id, tag.id));
  });
});

describe('counting by session', () => {
  const day = (n: number) => new Date(Date.UTC(2026, 10, n, 20));

  /** A table still going, with players who got their seat on the given day (the 1st by default). */
  async function campaign(
    players: Record<string, Partial<typeof registrations.$inferInsert>>,
    values: Partial<typeof gameTables.$inferInsert> = {},
  ) {
    const slug = `session-${++counter}`;
    const [table] = await test.db
      .insert(gameTables)
      .values({
        slug,
        title: slug,
        kind: 'campaign',
        capacity: 5,
        startsAt: day(28),
        durationMinutes: 180,
        timezone: 'America/Sao_Paulo',
        gmId: gm,
        systemId: systemIds[0],
        status: 'active',
        // Only a campaign repeats (a check on the table says so).
        recurrence: (values.kind ?? 'campaign') === 'campaign' ? 'weekly' : null,
        ...values,
      })
      .returning();
    const seats = Object.entries(players).map(([playerId, seat]) => ({
      tableId: table.id,
      playerId,
      status: 'confirmed' as const,
      createdAt: day(1),
      ...seat,
    }));
    if (seats.length) await test.db.insert(registrations).values(seats);
    return table;
  }

  async function session(
    table: { id: string },
    n: number,
    attendance: Record<string, boolean> = {},
    status: 'held' | 'not_held' | 'scheduled' = 'held',
  ) {
    const [row] = await test.db
      .insert(tableSessions)
      .values({ tableId: table.id, startsAt: day(n), durationMinutes: 180, status })
      .returning();
    const rows = Object.entries(attendance).map(([playerId, attended]) => ({
      sessionId: row.id,
      playerId,
      attended,
    }));
    if (rows.length) await test.db.insert(tableSessionAttendance).values(rows);
    return row;
  }

  const played = (who: string) => statsFor(test.db, who).sessionsPlayed();
  const run = () => statsFor(test.db, gm).sessionsRun();

  it('awards the players and the GM of a campaign still going when a session is held', async () => {
    const table = await campaign({ [p1]: {} });
    for (let n = 2; n <= 6; n += 1) await session(table, n, { [p1]: true });
    const event = stored({
      type: 'TableSessionHeld',
      payload: {
        tableId: table.id,
        slug: table.slug,
        title: table.title,
        nextStartsAt: day(28).toISOString(),
      },
    });

    expect(badgeHandler.types).toContain('TableSessionHeld');
    await badgeHandler.handle(event, test.db);
    expect(await held(p1)).toEqual(expect.arrayContaining(['first-table', 'regular-player-1']));
    expect(await held(gm)).toEqual(expect.arrayContaining(['gm-first', 'gm-master-1']));
  });

  it('counts only held sessions, and one per session once the table is concluded', async () => {
    const table = await campaign({ [p1]: {} }, { status: 'concluded' });
    await session(table, 2);
    await session(table, 3);
    await session(table, 4, {}, 'not_held');
    await session(table, 5, {}, 'scheduled');

    expect(await played(p1)).toBe(2);
    expect(await run()).toBe(2);
  });

  it('leaves out the sessions a player missed or that came before their seat', async () => {
    const table = await campaign({ [p1]: { attended: false }, [p2]: { createdAt: day(3) } });
    await session(table, 2, { [p1]: false });
    // Closed before attendance was recorded: a past absence says nothing about this session.
    await session(table, 4);

    expect(await played(p1)).toBe(1);
    expect(await played(p2)).toBe(1);
  });

  it('keeps the sessions of someone who left the table after playing', async () => {
    const table = await campaign({});
    await session(table, 2, { [p1]: true });

    expect(await played(p1)).toBe(1);
    expect(await run()).toBe(1);
    expect(await statsFor(test.db, gm).playersWelcomed()).toBe(1);
  });

  it('counts a Campanha aberta session for who was going, or the roster when nobody signed up', async () => {
    const table = await campaign({ [p1]: {}, [p2]: {} }, { kind: 'open', sessionSize: 3 });
    const { id: sessionId } = await session(table, 2);
    await test.db.insert(tableSessionSignups).values([
      { sessionId, tableId: table.id, playerId: p1, status: 'going' },
      { sessionId, tableId: table.id, playerId: p2, status: 'waiting' },
    ]);
    expect(await played(p1)).toBe(1);
    expect(await played(p2)).toBe(0);

    await session(table, 3);
    expect(await played(p2)).toBe(1);
  });

  it('gives the GM nothing for a session nobody played', async () => {
    const empty = await campaign({});
    await session(empty, 2);
    const missed = await campaign({ [p1]: {} });
    await session(missed, 2, { [p1]: false });

    expect(await run()).toBe(0);
  });

  it('counts systems, in-person sessions, people and full tables from the first held session', async () => {
    const table = await campaign(
      { [p1]: {}, [p2]: {} },
      { capacity: 2, modality: 'in_person', locationArea: 'Centro' },
    );
    await session(table, 2);
    await session(table, 3);
    const stats = statsFor(test.db, gm);

    expect(await stats.systemsRun()).toBe(1);
    expect(await statsFor(test.db, gm).sessionsRun({ modality: 'in_person' })).toBe(2);
    expect(await stats.playersWelcomed()).toBe(2);
    expect(await stats.fullTablesRun()).toBe(1);
    expect(await statsFor(test.db, p1).systemsPlayed()).toBe(1);
  });

  it('counts nothing for a campaign finished with no session held', async () => {
    const table = await campaign({ [p1]: {} }, { status: 'concluded' });
    await session(table, 2, {}, 'not_held');

    expect(await played(p1)).toBe(0);
    expect(await run()).toBe(0);
  });

  it('counts a one-shot once, for a seat given after it began too', async () => {
    const table = await campaign(
      { [p1]: { createdAt: day(3) }, [p2]: { attended: false } },
      { kind: 'one_shot', status: 'concluded', startsAt: day(2) },
    );
    await session(table, 2);

    expect(await played(p1)).toBe(1);
    expect(await statsFor(test.db, p1).sessionsPlayed({ kind: 'one_shot' })).toBe(1);
    expect(await played(p2)).toBe(0);
  });

  it.each(['disabled', 'cancelled', 'removed'] as const)(
    'starts the word kept over at a table %s',
    async (status) => {
      for (let n = 1; n <= 3; n += 1) await campaign({}, { status: 'concluded', startsAt: day(n) });
      await campaign({}, { status, startsAt: day(4) });
      await campaign({}, { status: 'concluded', startsAt: day(5) });

      expect(await statsFor(test.db, gm).tablesKeptInARow(10)).toBe(1);
    },
  );
});

describe('badge-notice-v1', () => {
  it('writes one notice for a BadgeEarned event, even when retried', async () => {
    const event = stored({
      type: 'BadgeEarned',
      payload: { profileId: p1, badgeId: 'first-table' },
    });

    await badgeNoticeHandler.handle(event, test.db);
    await badgeNoticeHandler.handle(event, test.db);

    const rows = await test.db.select().from(notifications);
    expect(rows).toEqual([
      expect.objectContaining({
        recipientId: p1,
        type: 'badge_earned',
        category: 'achievements',
        link: '/u/jogadora#conquistas',
        metadata: { badgeId: 'first-table' },
      }),
    ]);
  });
});
