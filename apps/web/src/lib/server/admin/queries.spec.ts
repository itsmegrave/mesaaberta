import { afterAll, beforeAll, expect, it } from 'vitest';
import { createTestDb } from '../db/test-db';
import {
  events,
  gameTables,
  platforms,
  playerRatings,
  profiles,
  ratings,
  registrations,
  systems,
  tags,
} from '@mesaaberta/core/server/db/schema';
import { adminOverview } from '@mesaaberta/core/server/admin/queries';

let test: Awaited<ReturnType<typeof createTestDb>>;
const now = new Date('2026-09-30T12:00:00Z');
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
beforeAll(async () => {
  test = await createTestDb();
});
afterAll(() => test.close());

it('returns zero counts on an empty platform', async () => {
  const data = await adminOverview(test.db, now);
  expect(data.people).toEqual({
    total: 0,
    active: 0,
    suspended: 0,
    banned: 0,
    closed: 0,
    new30d: 0,
    players: 0,
    gms: 0,
    both: 0,
    unsaid: 0,
  });
  expect(data.tables).toEqual({
    total: 0,
    active: 0,
    disabled: 0,
    awaiting: 0,
    concluded: 0,
    notHeld: 0,
    draft: 0,
    online: 0,
    inPerson: 0,
    gms: 0,
  });
  expect(data.seats).toEqual({ confirmed: 0, pending: 0 });
  expect(data.queue).toEqual({ pending: 0, failed: 0 });
  expect(data.ratings).toEqual({ total: 0, new30d: 0, ofGms: 0, ofPlayers: 0 });
});

it('aggregates statuses independently, counts distinct GMs, omits private fields', async () => {
  await test.db.insert(profiles).values([
    { id: id(1), tableRole: 'gm', createdAt: new Date('2026-08-01') },
    // An old closed account: suspended with no ban on it. Its role isn't counted.
    {
      id: id(2),
      status: 'suspended',
      tableRole: 'both',
      createdAt: new Date('2026-09-01T12:00:00Z'),
    },
    { id: id(7), status: 'closed', createdAt: new Date('2026-07-01') },
    {
      id: id(8),
      status: 'banned',
      bannedAt: new Date('2026-09-02'),
      createdAt: new Date('2026-07-01'),
    },
    { id: id(3), tableRole: 'player', createdAt: new Date('2026-09-30') },
    { id: id(4), createdAt: new Date('2026-10-01') },
    // A ban that never ends is "banned", not "suspended".
    {
      id: id(5),
      status: 'suspended',
      bannedAt: new Date('2026-09-02'),
      bannedUntil: null,
      createdAt: new Date('2026-07-01'),
    },
    // A ban with an end date is a suspension.
    {
      id: id(6),
      status: 'suspended',
      bannedAt: new Date('2026-09-02'),
      bannedUntil: new Date('2026-12-01'),
      createdAt: new Date('2026-07-01'),
    },
  ]);
  const [system] = await test.db.select().from(systems).limit(1);
  for (let i = 1; i <= 6; i++) {
    await test.db.insert(gameTables).values({
      id: id(10 + i),
      slug: `admin-${i}`,
      title: `Mesa ${i}`,
      gmId: id(1),
      systemId: system.id,
      kind: 'one_shot',
      capacity: 4,
      durationMinutes: 120,
      timezone: 'UTC',
      startsAt: now,
      status:
        i === 1
          ? 'disabled'
          : i === 3
            ? 'awaiting_confirmation'
            : i === 4
              ? 'concluded'
              : i === 5
                ? 'not_held'
                : 'active',
      modality: i === 2 ? 'in_person' : 'online',
      locationArea: i === 2 ? 'Centro' : null,
      joinDetails: 'PRIVATE',
      welcomeMessage: 'PRIVATE',
      createdAt: new Date(`2026-09-${String(i).padStart(2, '0')}`),
    });
  }
  await test.db.insert(registrations).values([
    { tableId: id(11), playerId: id(2), status: 'confirmed' },
    { tableId: id(12), playerId: id(3), status: 'pending' },
  ]);
  await test.db.insert(events).values([
    { type: 'TableCreated', payload: { private: 'PRIVATE' } },
    { type: 'TableCreated', payload: {}, failedAt: now },
    { type: 'TableCreated', payload: {}, processedAt: now },
  ]);
  await test.db
    .insert(platforms)
    .values({ name: 'Suggestion', slug: 'suggestion', status: 'pending' });
  await test.db.insert(tags).values({ name: 'Rejected', slug: 'rejected', status: 'rejected' });
  const data = await adminOverview(test.db, now);
  expect(data.people).toEqual({
    total: 8,
    active: 3,
    suspended: 1,
    banned: 2,
    closed: 2,
    new30d: 2,
    // Active profiles only, by what they said they do at the table.
    players: 1,
    gms: 1,
    both: 0,
    unsaid: 1,
  });
  expect(data.tables).toEqual({
    total: 6,
    active: 2,
    disabled: 1,
    awaiting: 1,
    concluded: 1,
    notHeld: 1,
    draft: 0,
    online: 5,
    inPerson: 1,
    gms: 1,
  });
  expect(data.seats).toEqual({ confirmed: 1, pending: 1 });
  expect(data.queue).toEqual({ pending: 1, failed: 1 });
  expect(data.suggestions).toEqual({ platforms: 1, tags: 0 });
  expect(JSON.stringify(data)).not.toContain('PRIVATE');
});

it('names what waits on an admin and lists the newest tables', async () => {
  const data = await adminOverview(test.db, now);
  expect(data.attention.suggestions).toEqual({ platforms: 1, tags: 0, duplicates: 0 });
  // Mesa 3 waits for its GM to confirm: that is the GM's to do, so it is not listed for admins.
  expect(data.attention).not.toHaveProperty('awaiting');
  expect(data.attention.reports.oldestAt).toBeNull();
  expect(data.attention.posts).toEqual({ count: 0, first: null });
  // Newest first, five at most, with who runs each and when it meets next.
  expect(data.recent.map((row) => row.title)).toEqual([
    'Mesa 6',
    'Mesa 5',
    'Mesa 4',
    'Mesa 3',
    'Mesa 2',
  ]);
  expect(data.recent[0]).toMatchObject({ gm: null, system: expect.any(String) });
});

it('counts both kinds of rating, and the ones from the last 30 days, without scores or comments', async () => {
  await test.db.insert(ratings).values([
    {
      tableId: id(14),
      playerId: id(2),
      gmScore: 5,
      comment: 'PRIVATE',
      createdAt: new Date('2026-09-29'),
    },
    { tableId: id(14), playerId: id(3), gmScore: 4, createdAt: new Date('2026-08-01') },
  ]);
  await test.db.insert(playerRatings).values({
    tableId: id(14),
    playerId: id(2),
    score: 3,
    comment: 'PRIVATE',
    createdAt: new Date('2026-09-15'),
  });
  const data = await adminOverview(test.db, now);
  expect(data.ratings).toEqual({ total: 3, new30d: 2, ofGms: 2, ofPlayers: 1 });
  expect(JSON.stringify(data)).not.toContain('PRIVATE');
});
