import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { gameTables, places, profiles, systems } from '@mesaaberta/db/schema';
import { Invalid } from '@mesaaberta/core/server/errors';
import type { Extension, TableNote } from '@mesaaberta/core/server/extensions/index';
import type { TableInput } from '@mesaaberta/core/tables/schema';
import { createTestDb } from '../../web/src/lib/server/db/test-db';
import { ACTOR_HEADER } from './admin-guard';
import { profileRoutes } from './profiles';
import { invitationRoutes } from './invitations';
import { readRoutes } from './reads';
import { registrationRoutes } from './registrations';
import { tableWriteRoutes } from './table-writes';

// The seam for an extension's own table fields and notes, with a made-up extension that keeps one
// word per table in memory.
let test: Awaited<ReturnType<typeof createTestDb>>;
const gm = '00000000-0000-4000-8000-000000000cb1';
const other = '00000000-0000-4000-8000-000000000cb2';
const admin = '00000000-0000-4000-8000-000000000cb3';
// Opens the tables of the later tests: one person can only open so many a day.
const gm2 = '00000000-0000-4000-8000-000000000cb4';
const env = { DATABASE_URL: 'postgres://test' };
const open = (() => ({ db: test.db, close: async () => {} })) as never;
const words = new Map<string, { word: string; gmId: string }>();
const note = (word: string): TableNote => ({
  badge: [{ icon: 'star', text: word }],
  lines: [{ icon: 'star', text: word }],
});

const installed: Extension[] = [
  {
    id: 'words',
    tables: {
      fields: async (_db, table) => ({ kind: 'word', data: { ...table } }),
      save: async (_tx, { tableId, gmId }, { word }) => {
        if (word === 'bad') throw new Invalid('word', 'invalid');
        words.set(tableId, { word, gmId });
      },
      notesFor: async (db, slugs) => {
        const rows = await db.select({ id: gameTables.id, slug: gameTables.slug }).from(gameTables);
        return Object.fromEntries(
          rows
            .filter((row) => slugs.includes(row.slug) && words.has(row.id))
            .map((row) => [row.slug, note(words.get(row.id)!.word)]),
        );
      },
    },
  },
];

let input: TableInput;
let system: { id: string; slug: string };
let placeId: string;

beforeAll(async () => {
  test = await createTestDb();
  await test.db.insert(profiles).values([
    { id: gm, username: 'mestre', role: 'member' },
    { id: other, username: 'outra', role: 'member' },
    { id: admin, username: 'adm', role: 'admin' },
    { id: gm2, username: 'mestra', role: 'member' },
  ]);
  [system] = await test.db
    .select({ id: systems.id, slug: systems.slug })
    .from(systems)
    .where(eq(systems.status, 'approved'))
    .limit(1);
  [{ id: placeId }] = await test.db
    .insert(places)
    .values({
      slug: 'loja',
      name: 'Loja',
      kind: 'bar',
      submitterId: gm,
      approvedAt: new Date(),
      street: 'Rua A, 1',
      neighbourhood: 'Centro',
      city: 'São Paulo',
      state: 'SP',
      postalCode: '01001000',
    } as never)
    .returning({ id: places.id });
  input = {
    systemSlug: system.slug,
    title: 'Mesa com nota',
    description: '',
    extraInfo: null,
    welcomeMessage: null,
    kind: 'one_shot',
    capacity: 4,
    minPlayers: null,
    plannedSessions: null,
    startsAtLocal: '2099-01-01T20:00',
    timezone: 'America/Sao_Paulo',
    durationMinutes: 180,
    recurrence: null,
    untilLocalDate: null,
    joinMode: 'auto',
    modality: 'in_person',
    locationArea: 'Centro',
    joinDetails: null,
    platforms: [],
    tags: [],
    postalCode: null,
    locationNeighbourhood: null,
    locationCity: null,
    locationState: null,
    placeId,
    removeImage: false,
  };
});
afterAll(() => test.close());
beforeEach(() => words.clear());

const write = async (path: string, body: unknown, actor = gm, duplication = false) =>
  tableWriteRoutes(open, duplication, installed).request(
    path,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json', [ACTOR_HEADER]: actor },
      body: JSON.stringify(body),
    },
    env,
  );
const read = async (path: string, actor?: string) =>
  readRoutes(open, installed).request(
    path,
    { headers: actor ? { [ACTOR_HEADER]: actor } : {} },
    env,
  );
const idOf = async (slug: string) => {
  const [row] = await test.db
    .select({ id: gameTables.id })
    .from(gameTables)
    .where(eq(gameTables.slug, slug));
  return row.id;
};

describe("an extension's fields on a table", () => {
  it('saves them with a new table, an edit and a copy', async () => {
    const created = await write('/', { input, extras: { words: { word: 'one' } } });
    expect(created.status).toBe(200);
    const { slug } = (await created.json()) as { slug: string };
    const id = await idOf(slug);
    expect(words.get(id)).toEqual({ word: 'one', gmId: gm });

    // An admin's edit still names the table's own GM, and nothing else changed about the table.
    await write(`/${slug}/update`, { input, extras: { words: { word: 'two' } } }, admin);
    expect(words.get(id)).toEqual({ word: 'two', gmId: gm });

    // A form without them leaves them alone.
    expect((await write(`/${slug}/update`, { input })).status).toBe(200);
    expect(words.get(id)?.word).toBe('two');

    const copy = { ...input, title: 'Cópia', startsAtLocal: '2099-02-01T20:00' };
    const copied = await write(
      `/${slug}/duplicate`,
      { input: copy, extras: { words: { word: 'three' } } },
      gm,
      true,
    );
    const { slug: copySlug } = (await copied.json()) as { slug: string };
    expect(words.get(await idOf(copySlug))?.word).toBe('three');
  });

  it('refuses the whole save when the extension refuses a field', async () => {
    const answer = await write('/', {
      input: { ...input, title: 'Recusada' },
      extras: { words: { word: 'bad' } },
    });
    expect(answer.status).toBe(400);
    expect(await answer.json()).toMatchObject({ field: 'ext.words.word', message: 'invalid' });
    expect(
      await test.db.select().from(gameTables).where(eq(gameTables.title, 'Recusada')),
    ).toHaveLength(0);
  });

  it('refuses the whole edit too, and keeps the table as it was', async () => {
    const { slug } = (await (
      await write(
        '/',
        {
          input: { ...input, title: 'Como era' },
          extras: { words: { word: 'one' } },
        },
        gm2,
      )
    ).json()) as { slug: string };

    const answer = await write(
      `/${slug}/update`,
      {
        input: { ...input, title: 'Como seria' },
        extras: { words: { word: 'bad' } },
      },
      gm2,
    );

    expect(answer.status).toBe(400);
    const [row] = await test.db.select().from(gameTables).where(eq(gameTables.slug, slug));
    expect(row.title).toBe('Como era');
    expect(words.get(row.id)?.word).toBe('one');
  });

  it('asks for the fields of a new table, an edited one and a copied one', async () => {
    const { slug } = (await (await write('/', { input })).json()) as { slug: string };
    const id = await idOf(slug);
    const data = async (path: string, actor: string) =>
      ((await (await read(path, actor)).json()) as { cards: { card: { data: unknown } }[] })
        .cards[0].card.data;

    expect(await data('/table-fields', other)).toEqual({ gmId: other, tableId: null });
    expect(await data(`/table-fields?table=${slug}`, gm)).toEqual({ gmId: gm, tableId: id });
    expect(await data(`/table-fields?table=${slug}`, admin)).toEqual({ gmId: gm, tableId: id });
    expect(await data(`/table-fields?copy=${slug}`, gm)).toEqual({
      gmId: gm,
      tableId: null,
      copyOf: id,
    });
    expect((await read(`/table-fields?table=${slug}`, other)).status).toBe(403);
    expect((await read(`/table-fields?copy=${slug}`, other)).status).toBe(403);
    expect((await read('/table-fields?table=nope', gm)).status).toBe(404);
    expect((await read('/table-fields')).status).toBe(401);
  });
});

describe("an extension's note on a table", () => {
  it('comes with the table everywhere a card or the page is read', async () => {
    const { slug } = (await (
      await write('/', { input, extras: { words: { word: 'gold' } } })
    ).json()) as { slug: string };
    const { slug: plain } = (await (
      await write('/', {
        input: { ...input, title: 'Sem nota', startsAtLocal: '2099-03-01T20:00' },
      })
    ).json()) as { slug: string };

    type Row = { slug: string; note?: TableNote };
    const json = async (path: string, actor?: string) =>
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- each route has its own shape
      (await (await read(path, actor)).json()) as any;
    const preview = await json('/preview');
    const home = await json('/home', other);
    const profile = (await (
      await profileRoutes(open, installed).request('/mestre', {}, env)
    ).json()) as { tables: Row[] };
    const lists: Record<string, Row[]> = {
      tables: (await json('/tables')).tables,
      upcoming: preview.tables,
      fresh: preview.newTables,
      home: home.rows.fresh,
      system: (await json(`/systems/${system.slug}`)).openTables,
      place: (await json('/places/loja')).tables,
      profile: profile.tables,
    };
    for (const [name, rows] of Object.entries(lists)) {
      expect(rows.find((row) => row.slug === slug)?.note, name).toEqual(note('gold'));
      expect(
        rows.find((row) => row.slug === plain),
        name,
      ).toBeDefined();
      expect(rows.find((row) => row.slug === plain)?.note, name).toBeUndefined();
    }
    expect((await json(`/detail/${slug}`)).table.note).toEqual(note('gold'));
    expect((await json(`/detail/${plain}`)).table.note).toBeUndefined();
  });

  const act = (app: 'registrations' | 'invitations', path: string, body: unknown, actor: string) =>
    (app === 'registrations' ? registrationRoutes : invitationRoutes)(open, installed).request(
      path,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', [ACTOR_HEADER]: actor },
        body: JSON.stringify(body),
      },
      env,
    );

  it('seats nobody, and puts nobody in line, on a note they did not see', async () => {
    const { slug } = (await (
      await write(
        '/',
        {
          input: { ...input, title: 'Uma vaga', capacity: 1 },
          extras: { words: { word: 'gold' } },
        },
        gm2,
      )
    ).json()) as { slug: string };
    const join = (action: string, note: string | undefined, actor: string) =>
      act('registrations', `/${slug}/${action}`, { note }, actor);

    for (const stale of [undefined, 'silver']) {
      const refused = await join('join', stale, other);
      expect(refused.status).toBe(409);
      expect(await refused.json()).toEqual({ error: 'note_changed' });
    }
    expect((await join('join', 'gold', other)).status).toBe(200);
    expect((await join('waitlist', 'silver', admin)).status).toBe(409);
    expect((await join('waitlist', 'gold', admin)).status).toBe(200);

    // A note that went away is a change too.
    words.clear();
    const { slug: plain } = (await (
      await write('/', { input: { ...input, title: 'Sem nada' } }, gm2)
    ).json()) as { slug: string };
    const joinPlain = (note: string) => act('registrations', `/${plain}/join`, { note }, other);
    expect((await joinPlain('gold')).status).toBe(409);
    expect((await joinPlain('')).status).toBe(200);
  });

  it('comes with an invitation, which takes a seat without the page of the table', async () => {
    const { slug } = (await (
      await write(
        '/',
        {
          input: { ...input, title: 'Com convite' },
          extras: { words: { word: 'gold' } },
        },
        gm2,
      )
    ).json()) as { slug: string };
    const invited = await act(
      'invitations',
      `/tables/${slug}/invitations`,
      { playerId: other },
      gm2,
    );
    const { invitationId } = (await invited.json()) as { invitationId: string };

    const answer = await invitationRoutes(open, installed).request(
      `/invitations/${invitationId}`,
      { headers: { [ACTOR_HEADER]: other } },
      env,
    );

    expect(await answer.json()).toMatchObject({ table: { slug, note: note('gold') } });
  });
});
