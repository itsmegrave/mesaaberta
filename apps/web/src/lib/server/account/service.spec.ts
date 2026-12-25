import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import {
  events,
  conversations,
  follows,
  gameTables,
  messages,
  notifications,
  profileFavoriteSystems,
  profileSocialLinks,
  profiles,
  ratings,
  registrations,
  reports,
  systems,
  userBadges,
} from '@mesaaberta/core/server/db/schema';
import { createTestDb } from '../db/test-db';
import {
  anonymiseProfile,
  closeAccount,
  exportAccount,
  setAvatarPath,
} from '@mesaaberta/core/server/account/service';

let test: Awaited<ReturnType<typeof createTestDb>>;
const id = (n: number) => `00000000-0000-4000-8000-0000000007${String(n).padStart(2, '0')}`;
const me = id(1);
const other = id(2);
let counter = 0;

beforeAll(async () => {
  test = await createTestDb();
  await test.db.insert(profiles).values([
    {
      id: me,
      username: 'ana',
      name: 'Ana Souza',
      ageRange: '25_34',
      city: 'Recife',
      tableRole: 'both',
    },
    { id: other, username: 'bruno' },
  ]);
  await test.db
    .insert(profileSocialLinks)
    .values({ profileId: me, network: 'github', url: 'https://github.com/ana', position: 0 });
});
afterAll(() => test.close());

const makeTable = async (gmId: string, over: Partial<typeof gameTables.$inferInsert> = {}) => {
  const [system] = await test.db.select({ id: systems.id }).from(systems).limit(1);
  const slug = `conta-${++counter}`;
  const [table] = await test.db
    .insert(gameTables)
    .values({
      slug,
      title: slug,
      kind: 'one_shot',
      capacity: 3,
      startsAt: new Date('2026-10-20T22:00:00Z'),
      durationMinutes: 120,
      timezone: 'UTC',
      gmId,
      systemId: system.id,
      ...over,
    })
    .returning();
  return table;
};

describe('exportAccount', () => {
  it('gathers everything the account holds, with the email, and nothing about other people', async () => {
    const mine = await makeTable(me, { title: 'Minha mesa' });
    const theirs = await makeTable(other, { title: 'Mesa do Bruno' });
    await test.db.insert(registrations).values([
      { tableId: theirs.id, playerId: me, status: 'confirmed' },
      { tableId: mine.id, playerId: other, status: 'confirmed' },
    ]);
    await test.db
      .insert(ratings)
      .values({ tableId: theirs.id, playerId: me, gmScore: 5, comment: 'Ótima' });
    await test.db.insert(notifications).values({
      recipientId: me,
      category: 'registration',
      type: 'join_approved',
      link: `/t/${theirs.slug}`,
      metadata: { tableId: theirs.id, slug: theirs.slug, title: 'Mesa do Bruno' },
    });

    const data = await exportAccount(
      test.db,
      me,
      'ana@example.com',
      new Date('2026-09-27T12:00:00Z'),
    );

    expect(data.exportedAt).toBe('2026-09-27T12:00:00.000Z');
    expect(data.account).toEqual({ id: me, email: 'ana@example.com' });
    expect(data.profile).toMatchObject({
      username: 'ana',
      name: 'Ana Souza',
      ageRange: '25_34',
      city: 'Recife',
      tableRole: 'both',
    });
    expect(data.socialLinks).toEqual([
      { network: 'github', handle: null, url: 'https://github.com/ana' },
    ]);
    expect(data.tablesAsGm.map((t) => t.title)).toContain('Minha mesa');
    expect(data.seats).toEqual([
      expect.objectContaining({ table: 'Mesa do Bruno', status: 'confirmed' }),
    ]);
    expect(data.ratingsGiven).toEqual([
      expect.objectContaining({
        table: 'Mesa do Bruno',
        gmScore: 5,
        comment: 'Ótima',
      }),
    ]);
    expect(data.notifications).toEqual([
      expect.objectContaining({ type: 'join_approved', readAt: null }),
    ]);
    // The players at my tables are other people's data.
    expect(JSON.stringify(data)).not.toContain(other);
  });
});

describe('exportAccount favorites and follows', () => {
  it('holds the favorite systems and who the person follows, never who follows them', async () => {
    const person = id(40);
    const fan = id(41);
    await test.db.insert(profiles).values([
      { id: person, username: 'gabi' },
      { id: fan, username: 'hugo' },
    ]);
    const [system] = await test.db.select().from(systems).limit(1);
    await test.db.insert(profileFavoriteSystems).values({ profileId: person, systemId: system.id });
    await test.db.insert(follows).values([
      { followerId: person, followeeId: other },
      { followerId: fan, followeeId: person },
    ]);

    const data = await exportAccount(test.db, person, 'gabi@example.com');

    expect(data.profile).toMatchObject({
      showFavoriteSystems: true,
      followNotifyTables: true,
      followNotifySeats: true,
    });
    expect(data.favoriteSystems).toEqual([expect.objectContaining({ system: system.name })]);
    expect(data.following).toEqual([expect.objectContaining({ username: 'bruno' })]);
    expect(JSON.stringify(data)).not.toContain('hugo');
  });
});

describe('exportAccount badges and attendance', () => {
  it('holds the badges, hidden and revoked too, and what the GM marked, without who granted them', async () => {
    const table = await makeTable(other, { title: 'Mesa marcada' });
    await test.db
      .insert(registrations)
      .values({ tableId: table.id, playerId: me, status: 'confirmed', attended: false });
    await test.db.insert(userBadges).values([
      { profileId: me, badgeId: 'first-table', awardedAt: new Date('2026-10-01T00:00:00Z') },
      { profileId: me, badgeId: 'partner', hidden: true, grantedBy: other },
      {
        profileId: me,
        badgeId: 'pioneer',
        revokedAt: new Date('2026-10-02T00:00:00Z'),
        revokeReason: 'abuse',
      },
    ]);

    const data = await exportAccount(test.db, me, 'ana@example.com');

    expect(data.badges.map((b) => b.badgeId).sort()).toEqual(['first-table', 'partner', 'pioneer']);
    expect(data.badges.find((b) => b.badgeId === 'partner')).toMatchObject({
      hidden: true,
      grantedByAdmin: true,
    });
    expect(data.badges.find((b) => b.badgeId === 'pioneer')).toMatchObject({
      revokeReason: 'abuse',
    });
    expect(data.seats.find((seat) => seat.table === 'Mesa marcada')?.attended).toBe(false);
    expect(JSON.stringify(data)).not.toContain(other);
  });
});

describe('exportAccount messages', () => {
  it('holds what the person wrote, with where, and not what others wrote to them', async () => {
    const table = await makeTable(other, { title: 'Chat da mesa' });
    const [chat] = await test.db
      .insert(conversations)
      .values({ kind: 'table', tableId: table.id })
      .returning();
    await test.db.insert(messages).values([
      { conversationId: chat.id, senderId: me, body: 'oi, mestre' },
      { conversationId: chat.id, senderId: other, body: 'segredo do bruno' },
    ]);

    const data = await exportAccount(test.db, me, 'ana@example.com');

    expect(data.messagesSent).toEqual([
      expect.objectContaining({ kind: 'table', table: 'Chat da mesa', body: 'oi, mestre' }),
    ]);
    expect(JSON.stringify(data)).not.toContain('segredo do bruno');
  });
});

describe('bug reports', () => {
  it('are in the export, and lose the text, the page and the browser when the account closes', async () => {
    const reporter = id(60);
    await test.db.insert(profiles).values({ id: reporter, username: 'relatora' });
    const bugContext = { page: '/u/ana', browser: 'Firefox' };
    await test.db.insert(reports).values({
      reporterId: reporter,
      targetType: 'bug',
      targetId: id(61),
      reason: 'other',
      details: 'O botão sumiu',
      bugContext,
    });

    const { bugReports } = await exportAccount(test.db, reporter, 'r@example.com');
    expect(bugReports).toEqual([
      expect.objectContaining({ details: 'O botão sumiu', context: bugContext }),
    ]);
    expect((await exportAccount(test.db, other, 'b@example.com')).bugReports).toEqual([]);

    await closeAccount(test.db, reporter);
    const [kept] = await test.db.select().from(reports).where(eq(reports.reporterId, reporter));
    expect(kept).toMatchObject({ details: '', bugContext: null, status: 'open' });
  });
});

describe('closeAccount', () => {
  it("disables the person's active tables with an event each, and removes their seats and ratings", async () => {
    const gm = id(10);
    await test.db.insert(profiles).values({ id: gm, username: 'carla' });
    const active = await makeTable(gm);
    const gone = await makeTable(gm, { status: 'disabled' });
    const elsewhere = await makeTable(other);
    await test.db.insert(registrations).values([
      { tableId: elsewhere.id, playerId: gm, status: 'confirmed' },
      { tableId: active.id, playerId: other, status: 'confirmed' },
    ]);
    await test.db.insert(ratings).values({ tableId: elsewhere.id, playerId: gm, gmScore: 3 });

    const { eventIds } = await closeAccount(test.db, gm);

    const [a] = await test.db.select().from(gameTables).where(eq(gameTables.id, active.id));
    expect(a.status).toBe('disabled');
    expect(a.icalSequence).toBe(active.icalSequence + 1);
    const [g] = await test.db.select().from(gameTables).where(eq(gameTables.id, gone.id));
    expect(g.icalSequence).toBe(gone.icalSequence);

    expect(eventIds).toHaveLength(1);
    const [event] = await test.db.select().from(events).where(eq(events.id, eventIds[0]));
    expect(event).toMatchObject({ type: 'TableDisabled', actorId: gm });

    expect(
      await test.db.select().from(registrations).where(eq(registrations.playerId, gm)),
    ).toEqual([]);
    // A rating given stays and counts; only its comment goes.
    expect(
      (await test.db.select().from(ratings).where(eq(ratings.playerId, gm))).map((r) => r.comment),
    ).toEqual([null]);
    expect(await test.db.select().from(messages).where(eq(messages.senderId, gm))).toEqual([]);
    // The other players keep their own seat record at the (now disabled) table.
    expect(
      await test.db.select().from(registrations).where(eq(registrations.tableId, active.id)),
    ).toHaveLength(1);
  });
  it('lets each extension erase what it keeps, inside the same transaction', async () => {
    const person = id(13);
    await test.db.insert(profiles).values({ id: person, username: 'gaia' });
    const erased: string[] = [];
    const extension = {
      id: 'fake',
      onAccountClosed: async (tx: unknown, profileId: string) => {
        // The transaction, not the outer handle: a failure here must undo the whole closing.
        expect(tx).not.toBe(test.db);
        erased.push(profileId);
      },
    };
    await closeAccount(test.db, person, [{ id: 'bare' }, extension]);
    expect(erased).toEqual([person]);

    const failing = {
      id: 'broken',
      onAccountClosed: async () => Promise.reject(new Error('boom')),
    };
    const table = await makeTable(person);
    await expect(closeAccount(test.db, person, [failing])).rejects.toThrow('boom');
    const [kept] = await test.db.select().from(gameTables).where(eq(gameTables.id, table.id));
    expect(kept.status).toBe('active');
  });
});

describe('anonymiseProfile', () => {
  it('clears every personal field and the links and notifications, keeping only the id the old tables point at', async () => {
    const person = id(20);
    await test.db.insert(profiles).values({
      id: person,
      username: 'davi',
      name: 'Davi',
      ageRange: '35_44',
      gender: 'other',
      genderOther: 'demigênero',
      city: 'Natal',
      avatarUrl: 'https://example.com/a.png',
      avatarPath: 'person/a.png',
      tableRole: 'gm',
      tableRoleInferred: true,
    });
    await test.db
      .insert(profileSocialLinks)
      .values({ profileId: person, network: 'x', url: 'https://x.com/davi', position: 0 });
    await test.db.insert(notifications).values({
      recipientId: person,
      category: 'system',
      type: 'system_announcement',
      title: 'Oi',
    });
    await test.db.insert(userBadges).values({ profileId: person, badgeId: 'first-table' });
    const [system] = await test.db.select({ id: systems.id }).from(systems).limit(1);
    await test.db.insert(profileFavoriteSystems).values({ profileId: person, systemId: system.id });
    await test.db.insert(follows).values([
      { followerId: person, followeeId: me },
      { followerId: other, followeeId: person },
    ]);

    await anonymiseProfile(test.db, person);

    const [profile] = await test.db.select().from(profiles).where(eq(profiles.id, person));
    expect(profile).toMatchObject({
      username: null,
      name: null,
      ageRange: null,
      gender: null,
      genderOther: null,
      city: null,
      avatarUrl: null,
      avatarPath: null,
      tableRole: null,
      tableRoleInferred: false,
      status: 'closed',
    });
    expect(
      await test.db
        .select()
        .from(profileSocialLinks)
        .where(eq(profileSocialLinks.profileId, person)),
    ).toEqual([]);
    expect(
      await test.db.select().from(notifications).where(eq(notifications.recipientId, person)),
    ).toEqual([]);
    // The profile row stays, so nothing cascades: the badges must be deleted with the rest.
    expect(await test.db.select().from(userBadges).where(eq(userBadges.profileId, person))).toEqual(
      [],
    );
    expect(
      await test.db
        .select()
        .from(profileFavoriteSystems)
        .where(eq(profileFavoriteSystems.profileId, person)),
    ).toEqual([]);
    const left = await test.db.select().from(follows);
    expect(left.some((f) => f.followerId === person || f.followeeId === person)).toBe(false);
  });
});

describe('setAvatarPath', () => {
  it('stores the uploaded picture and hands back the one it replaced', async () => {
    const person = id(30);
    await test.db.insert(profiles).values({ id: person, username: 'elis' });

    expect(await setAvatarPath(test.db, person, 'elis/1.png')).toBeNull();
    expect(await setAvatarPath(test.db, person, 'elis/2.png')).toBe('elis/1.png');
    expect(await setAvatarPath(test.db, person, null)).toBe('elis/2.png');

    const [profile] = await test.db.select().from(profiles).where(eq(profiles.id, person));
    expect(profile.avatarPath).toBeNull();
  });
});
