import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { and, asc, eq } from 'drizzle-orm';
import { readManage } from '@mesaaberta/core/server/reads/manage';
import {
  events,
  gameTables,
  profiles,
  ratings,
  registrations,
  systems,
  tableSessionAttendance,
  tableSessionSignups,
  tableSessions,
} from '@mesaaberta/core/server/db/schema';
import { createTestDb } from '../db/test-db';
import { statsFor } from '@mesaaberta/core/server/badges/catalog';
import type { Actor } from '@mesaaberta/core/server/auth/policy';
import type { TableInput } from '@mesaaberta/core/tables/schema';
import { createTable, disableTable, updateTable } from '@mesaaberta/core/server/tables/write';
import { closeTable } from '@mesaaberta/core/server/tables/end';
import {
  concludeTable,
  finishTable,
  holdSession,
  markTableNotHeld,
  postponeTable,
  reopenTable,
  skipSession,
} from '@mesaaberta/core/server/tables/lifecycle';

let test: Awaited<ReturnType<typeof createTestDb>>;
const id = (n: number) => `00000000-0000-4000-8000-0000000051${String(n).padStart(2, '0')}`;
const person = (n: number): Actor => ({ id: id(n), role: 'member', status: 'active' });
const gm = person(1);
const ana = person(2);
const bia = person(3);
const caio = person(4);
const now = new Date('2026-10-01T12:00:00Z');
let counter = 0;

beforeAll(async () => {
  test = await createTestDb();
  await test.db.insert(profiles).values([
    { id: gm.id, username: 'mestra-sessoes' },
    { id: ana.id, username: 'ana-sessoes' },
    { id: bia.id, username: 'bia-sessoes' },
    { id: caio.id, username: 'caio-sessoes' },
  ]);
});
afterAll(() => test.close());
// The GM opens many tables across the file: each test starts with a clean rate limit.
beforeEach(() => test.db.delete(events));

const sessionsOf = (tableId: string) =>
  test.db
    .select({
      id: tableSessions.id,
      startsAt: tableSessions.startsAt,
      durationMinutes: tableSessions.durationMinutes,
      status: tableSessions.status,
    })
    .from(tableSessions)
    .where(eq(tableSessions.tableId, tableId))
    .orderBy(asc(tableSessions.startsAt), asc(tableSessions.createdAt));

/**
 * A table whose session ended and waits for its GM, with its scheduled session as the migration
 * leaves it, and Ana and Bia seated.
 */
async function awaitingTable(over: Partial<typeof gameTables.$inferInsert> = {}, seed = true) {
  const [system] = await test.db.select({ id: systems.id }).from(systems).limit(1);
  const slug = `sessoes-${++counter}`;
  const [table] = await test.db
    .insert(gameTables)
    .values({
      slug,
      title: slug,
      kind: 'campaign',
      recurrence: 'FREQ=WEEKLY',
      capacity: 5,
      startsAt: new Date('2026-10-01T08:00:00Z'),
      durationMinutes: 180,
      timezone: 'America/Sao_Paulo',
      gmId: gm.id,
      systemId: system.id,
      status: 'awaiting_confirmation',
      ...over,
    })
    .returning();
  if (seed) {
    await test.db.insert(tableSessions).values({
      tableId: table.id,
      startsAt: table.startsAt,
      durationMinutes: table.durationMinutes,
    });
  }
  await test.db.insert(registrations).values([
    { tableId: table.id, playerId: ana.id, status: 'confirmed' },
    { tableId: table.id, playerId: bia.id, status: 'confirmed' },
  ]);
  return table;
}

const input = (over: Partial<TableInput> = {}): TableInput => ({
  systemSlug: 'daggerheart',
  title: 'Mesa com sessões',
  description: 'Uma noite só.',
  extraInfo: null,
  welcomeMessage: null,
  kind: 'one_shot',
  capacity: 5,
  minPlayers: null,
  plannedSessions: null,
  startsAtLocal: '2099-10-10T19:00',
  timezone: 'America/Sao_Paulo',
  durationMinutes: 240,
  recurrence: null,
  untilLocalDate: null,
  joinMode: 'auto',
  modality: 'online',
  locationArea: null,
  joinDetails: null,
  postalCode: null,
  locationNeighbourhood: null,
  locationCity: null,
  locationState: null,
  platforms: [],
  tags: [],
  removeImage: false,
  ...over,
});
const tableAt = async (slug: string) =>
  (await test.db.select().from(gameTables).where(eq(gameTables.slug, slug)))[0];

describe('table sessions follow the table', () => {
  it('schedules a new table’s session, moves it with an edit and cancels it when closed', async () => {
    const { slug } = await createTable(test.db, gm, input({ title: 'Sessão nova' }), { now });
    const table = await tableAt(slug);
    expect(await sessionsOf(table.id)).toEqual([
      expect.objectContaining({
        startsAt: table.startsAt,
        durationMinutes: 240,
        status: 'scheduled',
      }),
    ]);

    await updateTable(
      test.db,
      gm,
      slug,
      input({ title: 'Sessão nova', startsAtLocal: '2099-10-11T20:00', durationMinutes: 180 }),
    );
    const moved = await tableAt(slug);
    expect(await sessionsOf(table.id)).toEqual([
      expect.objectContaining({
        startsAt: moved.startsAt,
        durationMinutes: 180,
        status: 'scheduled',
      }),
    ]);

    await closeTable(test.db, gm, slug);
    expect((await sessionsOf(table.id)).map(({ status }) => status)).toEqual(['cancelled']);
  });

  it('schedules a draft too, and cancels it when the draft is taken down', async () => {
    const { slug } = await createTable(test.db, gm, input({ title: 'Rascunho' }), {
      now,
      draft: true,
    });
    const table = await tableAt(slug);
    expect((await sessionsOf(table.id)).map(({ status }) => status)).toEqual(['scheduled']);

    await disableTable(test.db, gm, slug);
    expect((await sessionsOf(table.id)).map(({ status }) => status)).toEqual(['cancelled']);
  });

  it('a session that happened and goes on: held with who came, and the next one scheduled', async () => {
    const table = await awaitingTable();

    await holdSession(
      test.db,
      gm,
      table.slug,
      { presentPlayerIds: [ana.id], nextStartsAtLocal: '2026-10-08T19:00' },
      now,
    );

    const [held, next] = await sessionsOf(table.id);
    expect(held).toMatchObject({ startsAt: table.startsAt, status: 'held' });
    expect(next).toMatchObject({
      startsAt: (await tableAt(table.slug)).startsAt,
      status: 'scheduled',
    });
    const attendance = await test.db
      .select({
        playerId: tableSessionAttendance.playerId,
        attended: tableSessionAttendance.attended,
      })
      .from(tableSessionAttendance)
      .where(eq(tableSessionAttendance.sessionId, held.id));
    expect(attendance).toEqual(
      expect.arrayContaining([
        { playerId: ana.id, attended: true },
        { playerId: bia.id, attended: false },
      ]),
    );
    expect(attendance).toHaveLength(2);
  });

  it('a Campanha aberta asks only about who signed up for the session, not the roster', async () => {
    const table = await awaitingTable({ kind: 'open', sessionSize: 2 });
    await test.db
      .insert(registrations)
      .values({ tableId: table.id, playerId: caio.id, status: 'confirmed' });
    const [session] = await sessionsOf(table.id);
    // Ana and Bia signed up to play; Caio is on the roster but did not.
    await test.db.insert(tableSessionSignups).values([
      { sessionId: session.id, tableId: table.id, playerId: ana.id, status: 'going' },
      { sessionId: session.id, tableId: table.id, playerId: bia.id, status: 'going' },
    ]);

    await holdSession(
      test.db,
      gm,
      table.slug,
      { presentPlayerIds: [ana.id], nextStartsAtLocal: '2026-10-08T19:00' },
      now,
    );

    const seats = await test.db
      .select({ id: registrations.playerId, attended: registrations.attended })
      .from(registrations)
      .where(eq(registrations.tableId, table.id));
    expect(Object.fromEntries(seats.map((seat) => [seat.id, seat.attended]))).toEqual({
      [ana.id]: true,
      [bia.id]: false,
      // Neither present nor absent: Caio was not playing this session.
      [caio.id]: null,
    });
    const attendance = await test.db
      .select({ playerId: tableSessionAttendance.playerId })
      .from(tableSessionAttendance)
      .where(eq(tableSessionAttendance.sessionId, session.id));
    expect(attendance.map((row) => row.playerId).sort()).toEqual([ana.id, bia.id].sort());
  });

  const next = { nextStartsAtLocal: '2026-10-08T19:00' };
  const played = (who: Actor) => statsFor(test.db, who.id).sessionsPlayed();
  const leave = (tableId: string, who: Actor) =>
    test.db
      .delete(registrations)
      .where(and(eq(registrations.tableId, tableId), eq(registrations.playerId, who.id)));

  it('a session held with no answer stays with whoever had a seat, not with who comes later', async () => {
    const before = { ana: await played(ana), caio: await played(caio) };
    const table = await awaitingTable();
    await holdSession(test.db, gm, table.slug, next, now);

    await leave(table.id, ana);
    // Asked for the seat long ago, got it only now.
    await test.db.insert(registrations).values({
      tableId: table.id,
      playerId: caio.id,
      status: 'confirmed',
      createdAt: new Date('2026-01-01T00:00:00Z'),
    });

    expect(await played(ana)).toBe(before.ana + 1);
    expect(await played(caio)).toBe(before.caio);
  });

  it('a Campanha aberta session stays with who was going, even after they leave', async () => {
    const before = { ana: await played(ana), bia: await played(bia) };
    const table = await awaitingTable({ kind: 'open', sessionSize: 2 });
    const [session] = await sessionsOf(table.id);
    await test.db
      .insert(tableSessionSignups)
      .values({ sessionId: session.id, tableId: table.id, playerId: ana.id, status: 'going' });
    await holdSession(test.db, gm, table.slug, next, now);
    await leave(table.id, ana);

    expect(await played(ana)).toBe(before.ana + 1);
    expect(await played(bia)).toBe(before.bia);
  });

  it('sign-ups left from when it was a Campanha aberta do not shrink a campaign', async () => {
    const before = await played(bia);
    const table = await awaitingTable();
    const [session] = await sessionsOf(table.id);
    await test.db
      .insert(tableSessionSignups)
      .values({ sessionId: session.id, tableId: table.id, playerId: ana.id, status: 'going' });
    await holdSession(test.db, gm, table.slug, next, now);

    expect(await played(bia)).toBe(before + 1);
  });

  it('a player who rated a table that goes on can still miss a session', async () => {
    const before = await played(ana);
    const table = await awaitingTable();
    await test.db.insert(ratings).values({ tableId: table.id, playerId: ana.id, gmScore: 5 });
    await holdSession(test.db, gm, table.slug, { presentPlayerIds: [bia.id], ...next }, now);

    expect(await played(ana)).toBe(before);
    const [seat] = await test.db
      .select({ attended: registrations.attended })
      .from(registrations)
      .where(and(eq(registrations.tableId, table.id), eq(registrations.playerId, ana.id)));
    // They did play some session, so the table's summary keeps them.
    expect(seat.attended).toBe(true);
  });

  it('a Campanha aberta that ends marks the roster who never played absent', async () => {
    const table = await awaitingTable({ kind: 'open', sessionSize: 2 });
    await test.db
      .insert(registrations)
      .values({ tableId: table.id, playerId: caio.id, status: 'confirmed' });
    const [session] = await sessionsOf(table.id);
    await test.db.insert(tableSessionSignups).values([
      { sessionId: session.id, tableId: table.id, playerId: ana.id, status: 'going' },
      { sessionId: session.id, tableId: table.id, playerId: bia.id, status: 'going' },
    ]);

    await concludeTable(test.db, gm, table.slug, [ana.id, bia.id]);

    const seats = await test.db
      .select({ id: registrations.playerId, attended: registrations.attended })
      .from(registrations)
      .where(eq(registrations.tableId, table.id));
    expect(Object.fromEntries(seats.map((seat) => [seat.id, seat.attended]))).toEqual({
      [ana.id]: true,
      [bia.id]: true,
      [caio.id]: false,
    });
  });

  it('a Campanha aberta that ends after a session held without sign-ups marks nobody absent', async () => {
    const table = await awaitingTable({
      kind: 'open',
      sessionSize: 2,
      startsAt: new Date('2026-10-08T22:00:00Z'),
    });
    await test.db
      .insert(registrations)
      .values({ tableId: table.id, playerId: caio.id, status: 'confirmed' });
    // The first session closed by itself with nobody signed up: the whole roster played it.
    await test.db.insert(tableSessions).values({
      tableId: table.id,
      startsAt: new Date('2026-10-01T22:00:00Z'),
      durationMinutes: table.durationMinutes,
      status: 'held',
    });
    const [, second] = await sessionsOf(table.id);
    await test.db
      .insert(tableSessionSignups)
      .values({ sessionId: second.id, tableId: table.id, playerId: ana.id, status: 'going' });

    await concludeTable(test.db, gm, table.slug, [ana.id]);

    const seats = await test.db
      .select({ id: registrations.playerId, attended: registrations.attended })
      .from(registrations)
      .where(eq(registrations.tableId, table.id));
    expect(Object.fromEntries(seats.map((seat) => [seat.id, seat.attended]))).toEqual({
      [ana.id]: true,
      [bia.id]: null,
      [caio.id]: null,
    });
  });

  it('a Campanha aberta the GM ends early marks the roster who never played absent', async () => {
    const table = await awaitingTable({
      kind: 'open',
      sessionSize: 2,
      status: 'active',
      startsAt: new Date('2099-01-01T22:00:00Z'),
    });
    await test.db.insert(tableSessions).values({
      tableId: table.id,
      startsAt: new Date('2026-10-01T22:00:00Z'),
      durationMinutes: table.durationMinutes,
      status: 'held',
    });
    const [held] = await sessionsOf(table.id);
    await test.db
      .insert(tableSessionSignups)
      .values({ sessionId: held.id, tableId: table.id, playerId: ana.id, status: 'going' });

    await finishTable(test.db, gm, table.slug);

    const seats = await test.db
      .select({ id: registrations.playerId, attended: registrations.attended })
      .from(registrations)
      .where(eq(registrations.tableId, table.id));
    expect(Object.fromEntries(seats.map((seat) => [seat.id, seat.attended]))).toEqual({
      [ana.id]: null,
      [bia.id]: false,
    });
  });

  it('a Campanha aberta without sign-ups asks about its whole roster, as before', async () => {
    const table = await awaitingTable({ kind: 'open', sessionSize: 2 });

    await holdSession(
      test.db,
      gm,
      table.slug,
      { presentPlayerIds: [ana.id], nextStartsAtLocal: '2026-10-08T19:00' },
      now,
    );

    const seats = await test.db
      .select({ id: registrations.playerId, attended: registrations.attended })
      .from(registrations)
      .where(eq(registrations.tableId, table.id));
    expect(Object.fromEntries(seats.map((seat) => [seat.id, seat.attended]))).toEqual({
      [ana.id]: true,
      [bia.id]: false,
    });
  });

  it('a session skipped: not held, and the next one scheduled', async () => {
    const table = await awaitingTable();

    await skipSession(test.db, gm, table.slug, { nextStartsAtLocal: '2026-10-08T19:00' }, now);

    // A weekly campaign: the next date, and the rule's three after it.
    expect((await sessionsOf(table.id)).map(({ status }) => status)).toEqual([
      'not_held',
      'scheduled',
      'scheduled',
      'scheduled',
      'scheduled',
    ]);
  });

  it('a postponement moves the same session', async () => {
    const table = await awaitingTable();

    await postponeTable(test.db, gm, table.slug, '2026-10-09T19:00', now);

    const sessions = await sessionsOf(table.id);
    expect(sessions[0]).toMatchObject({
      startsAt: (await tableAt(table.slug)).startsAt,
      status: 'scheduled',
    });
    // Nothing held or skipped: the same session, now on the new date.
    expect(sessions.every(({ status }) => status === 'scheduled')).toBe(true);
  });

  it('concluded or not held: the last session is closed and nothing stays scheduled', async () => {
    const happened = await awaitingTable({ kind: 'one_shot', recurrence: null });
    await concludeTable(test.db, gm, happened.slug, [ana.id, bia.id]);
    expect((await sessionsOf(happened.id)).map(({ status }) => status)).toEqual(['held']);

    const missed = await awaitingTable({ kind: 'one_shot', recurrence: null });
    await markTableNotHeld(test.db, gm, missed.slug);
    expect((await sessionsOf(missed.id)).map(({ status }) => status)).toEqual(['not_held']);
  });

  describe('reopening a table closed as not held', () => {
    const next = new Date('2026-10-15T08:00:00Z');
    /** Closed with the next session on `next`, and maybe one more on 17 October. */
    const closedWith = async (extra?: Partial<typeof tableSessions.$inferInsert>) => {
      const table = await awaitingTable({ kind: 'open' });
      const [session] = await test.db
        .insert(tableSessions)
        .values({ tableId: table.id, startsAt: next, durationMinutes: 180, note: 'Tragam dados' })
        .returning();
      await test.db
        .insert(tableSessionSignups)
        .values({ tableId: table.id, sessionId: session.id, playerId: ana.id, status: 'going' });
      if (extra) {
        await test.db.insert(tableSessions).values({
          tableId: table.id,
          startsAt: new Date('2026-10-17T08:00:00Z'),
          durationMinutes: 180,
          ...extra,
        });
      }
      await markTableNotHeld(test.db, gm, table.slug);
      return { table, session };
    };

    it('goes on from the new date with its players, and the cancelled session comes back', async () => {
      const { table, session } = await closedWith();

      await reopenTable(test.db, gm, table.slug, '2026-10-15T05:00', now);

      expect(await tableAt(table.slug)).toMatchObject({ status: 'active', startsAt: next });
      const rows = await sessionsOf(table.id);
      expect(rows[0]).toMatchObject({ startsAt: table.startsAt, status: 'not_held' });
      expect(rows.filter(({ startsAt }) => startsAt.getTime() === next.getTime())).toEqual([
        expect.objectContaining({ id: session.id, status: 'scheduled' }),
      ]);
      expect(rows.filter(({ status }) => status === 'cancelled')).toEqual([]);
      expect(
        await test.db
          .select()
          .from(tableSessionSignups)
          .where(eq(tableSessionSignups.sessionId, session.id)),
      ).toHaveLength(1);
      const seats = await test.db
        .select()
        .from(registrations)
        .where(eq(registrations.tableId, table.id));
      expect(seats.map(({ status }) => status)).toEqual(['confirmed', 'confirmed']);
      const [event] = await test.db.select().from(events).where(eq(events.type, 'TableUpdated'));
      expect(event).toMatchObject({
        actorId: gm.id,
        payload: {
          changes: {
            status: { from: 'not_held', to: 'active' },
            startsAt: { to: next.toISOString() },
          },
        },
      });
    });

    it('keeps every week when it reopens on another date, and what the GM had called off', async () => {
      const table = await awaitingTable();
      const [off, soon, pinned] = await test.db
        .insert(tableSessions)
        .values([
          {
            tableId: table.id,
            startsAt: new Date('2026-10-22T08:00:00Z'),
            durationMinutes: 180,
            status: 'cancelled',
            updatedAt: new Date('2026-09-20T12:00:00Z'),
          },
          { tableId: table.id, startsAt: next, durationMinutes: 180 },
          {
            tableId: table.id,
            startsAt: new Date('2026-10-20T08:00:00Z'),
            durationMinutes: 180,
            pinned: true,
            note: 'Extra',
          },
        ])
        .returning();
      await markTableNotHeld(test.db, gm, table.slug);

      const admin: Actor = { id: caio.id, role: 'admin', status: 'active' };
      await reopenTable(test.db, admin, table.slug, '2026-10-10T05:00', now);

      const rows = await sessionsOf(table.id);
      const statusOf = (sessionId: string) => rows.find((row) => row.id === sessionId)?.status;
      expect(statusOf(off.id)).toBe('cancelled');
      expect(statusOf(pinned.id)).toBe('scheduled');
      expect(rows.find((row) => row.id === soon.id)).toMatchObject({
        startsAt: new Date('2026-10-10T08:00:00Z'),
        status: 'scheduled',
      });
      expect(rows.filter(({ status }) => status === 'cancelled')).toHaveLength(1);
    });

    it('goes on from an extra session with who signed up for that one', async () => {
      const { table, session } = await closedWith({ pinned: true, note: 'Extra' });

      await reopenTable(test.db, gm, table.slug, '2026-10-17T05:00', now);

      const rows = await sessionsOf(table.id);
      expect(rows.find((row) => row.id === session.id)?.status).toBe('cancelled');
      expect(rows.filter(({ status }) => status === 'scheduled')[0]).toMatchObject({
        startsAt: new Date('2026-10-17T08:00:00Z'),
      });
      const [extra] = await test.db
        .select()
        .from(tableSessions)
        .where(and(eq(tableSessions.tableId, table.id), eq(tableSessions.note, 'Extra')));
      expect(extra.status).toBe('scheduled');
    });

    it.each([
      ['an extra session', { pinned: true }, '2026-10-17', ['10-17', '10-22', '10-29', '11-05']],
      ['a one-off weekday', undefined, '2026-10-10', ['10-10', '10-22', '10-29', '11-05']],
      ['over a year later', undefined, '2027-12-04', ['12-04', '12-09', '12-16', '12-23']],
    ])('keeps the weekday of the series when it goes on from %s', async (_, extra, day, dates) => {
      const { table } = await closedWith(extra);

      await reopenTable(test.db, gm, table.slug, `${day}T05:00`, now);

      const rows = await sessionsOf(table.id);
      expect(
        rows
          .filter(({ status }) => status === 'scheduled')
          .map(({ startsAt }) => startsAt.toISOString().slice(5, 10)),
      ).toEqual(dates);
    });

    it.each([
      ['its usual weekday', '2026-10-22', ['10-22', '10-29', '11-05', '11-12']],
      ['another day', '2026-10-24', ['10-24', '10-29', '11-05', '11-12']],
    ])('goes back to the series after a one-off session, on %s', async (_, day, dates) => {
      // A Thursday table whose Saturday extra is the session that did not happen.
      const table = await awaitingTable({ startsAt: new Date('2026-10-17T08:00:00Z') });
      await test.db.insert(tableSessions).values(
        ['2026-10-22', '2026-10-29', '2026-11-05'].map((date) => ({
          tableId: table.id,
          startsAt: new Date(`${date}T08:00:00Z`),
          durationMinutes: 180,
        })),
      );
      await markTableNotHeld(test.db, gm, table.slug);
      const later = new Date('2026-10-18T12:00:00Z');
      expect(await readManage(test.db, gm, table.slug, later)).toMatchObject({
        nextSession: '2026-10-22T05:00',
      });

      await reopenTable(test.db, gm, table.slug, `${day}T05:00`, later);

      const rows = await sessionsOf(table.id);
      expect(
        rows
          .filter(({ status }) => status === 'scheduled')
          .map(({ startsAt }) => startsAt.toISOString().slice(5, 10)),
      ).toEqual(dates);
    });

    it('follows the day and time the GM gave the table after closing it', async () => {
      const { table } = await closedWith();
      await updateTable(
        test.db,
        gm,
        table.slug,
        input({ kind: 'open', recurrence: 'FREQ=WEEKLY', startsAtLocal: '2026-10-09T20:00' }),
      );
      const suggested = async (at: string) =>
        (await readManage(test.db, gm, table.slug, new Date(at))).nextSession;
      expect(await suggested('2026-10-05T12:00:00Z')).toBe('2026-10-09T20:00');
      expect(await suggested('2026-10-12T12:00:00Z')).toBe('2026-10-16T20:00');

      await reopenTable(test.db, gm, table.slug, '2026-10-09T20:00', now);

      const rows = await sessionsOf(table.id);
      expect(
        rows
          .filter(({ status }) => status === 'scheduled')
          .map(({ startsAt }) => startsAt.toISOString().slice(5, 16)),
      ).toEqual(['10-09T23:00', '10-16T23:00', '10-23T23:00', '10-30T23:00']);
    });

    it('refuses anyone but the GM, a past date, and a one-shot', async () => {
      const { table } = await closedWith();
      await expect(
        reopenTable(test.db, ana, table.slug, '2026-10-15T05:00', now),
      ).rejects.toMatchObject({ name: 'Forbidden' });
      await expect(
        reopenTable(test.db, gm, table.slug, '2026-09-30T05:00', now),
      ).rejects.toMatchObject({ field: 'startsAtLocal', message: 'in_the_past' });
      expect((await tableAt(table.slug)).status).toBe('not_held');

      const single = await awaitingTable({ kind: 'one_shot', recurrence: null });
      await markTableNotHeld(test.db, gm, single.slug);
      await expect(
        reopenTable(test.db, gm, single.slug, '2026-10-15T05:00', now),
      ).rejects.toMatchObject({ name: 'Forbidden' });
    });

    it.each(['active', 'concluded', 'disabled'] as const)(
      'refuses a table that is %s',
      async (status) => {
        const table = await awaitingTable({ status });
        await expect(
          reopenTable(test.db, gm, table.slug, '2026-10-15T05:00', now),
        ).rejects.toMatchObject({ name: 'Forbidden' });
      },
    );

    it('refuses the time a copy still holds, until the copy is closed', async () => {
      const { table } = await closedWith();
      const copy = await awaitingTable({
        status: 'active',
        startsAt: next,
        duplicatedFromTableId: table.id,
      });
      await expect(
        reopenTable(test.db, gm, table.slug, '2026-10-15T05:00', now),
      ).rejects.toMatchObject({ message: 'schedule_conflict' });

      await disableTable(test.db, gm, copy.slug);
      await reopenTable(test.db, gm, table.slug, '2026-10-15T05:00', now);
      expect((await tableAt(table.slug)).status).toBe('active');
    });
  });

  it('records a session for a table from before sessions were tracked', async () => {
    const table = await awaitingTable({ kind: 'one_shot', recurrence: null }, false);

    await concludeTable(test.db, gm, table.slug);

    expect(await sessionsOf(table.id)).toEqual([
      expect.objectContaining({ startsAt: table.startsAt, durationMinutes: 180, status: 'held' }),
    ]);
  });

  it('ending a table that goes on cancels the session that was next', async () => {
    const table = await awaitingTable({
      status: 'active',
      startsAt: new Date('2099-01-01T22:00:00Z'),
    });

    await finishTable(test.db, gm, table.slug);

    expect((await sessionsOf(table.id)).map(({ status }) => status)).toEqual(['cancelled']);
  });
});
