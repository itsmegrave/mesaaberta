import { describe, expect, it, vi } from 'vitest';
import type { AnyDb } from '../db/client';
import { Invalid } from '../errors';
import type { Flags } from '../flags/flags';
import type { Extension, TableNote, TableSurface } from './contract';
import { saveTableExtras, tableFieldsFor, withTableNotes } from './index';

const db = {} as AnyDb;
const flags = {} as Flags;
const note = (text: string): TableNote => ({ badge: [{ icon: 'star', text }], lines: [] });
const surface = (over: Partial<TableSurface>): TableSurface => ({
  fields: async () => null,
  save: async () => {},
  notesFor: async () => ({}),
  ...over,
});

describe('tableFieldsFor', () => {
  it('collects the fields the extensions have for the table, in install order', async () => {
    const list: Extension[] = [
      { id: 'plain' },
      { id: 'none', tables: surface({}) },
      { id: 'a', tables: surface({ fields: async (_db, data) => ({ kind: 'a', data }) }) },
    ];
    const table = { gmId: 'gm', tableId: 't1' };
    expect(await tableFieldsFor(db, table, flags, list)).toEqual([
      { ext: 'a', card: { kind: 'a', data: table } },
    ]);
  });
});

describe('saveTableExtras', () => {
  it('gives each extension only its own fields, and skips the ones the form did not send', async () => {
    const [a, b] = [vi.fn(async () => {}), vi.fn(async () => {})];
    const list: Extension[] = [
      { id: 'a', tables: surface({ save: a }) },
      { id: 'b', tables: surface({ save: b }) },
    ];
    const table = { tableId: 't1', gmId: 'gm' };
    await saveTableExtras(db, table, { a: { x: '1' }, unknown: { y: '2' } }, flags, list);
    expect(a).toHaveBeenCalledExactlyOnceWith(db, table, { x: '1' }, flags);
    expect(b).not.toHaveBeenCalled();
  });

  it('names a refused field the way the form does', async () => {
    const save = async () => {
      throw new Invalid('x', 'too_big');
    };
    await expect(
      saveTableExtras(db, { tableId: 't1', gmId: 'gm' }, { a: {} }, flags, [
        { id: 'a', tables: surface({ save }) },
      ]),
    ).rejects.toMatchObject({ field: 'ext.a.x', message: 'too_big' });
  });
});

describe('withTableNotes', () => {
  it('puts a note on the tables that have one, with one read for every list', async () => {
    const first = vi.fn(async () => ({ one: note('first') }));
    const list: Extension[] = [
      { id: 'a', tables: surface({ notesFor: first }) },
      {
        id: 'b',
        tables: surface({ notesFor: async () => ({ one: note('second'), two: note('b') }) }),
      },
    ];
    const [left, right] = await withTableNotes(
      db,
      [
        [{ slug: 'one' }, { slug: 'three' }],
        [{ slug: 'two' }, { slug: 'one' }],
      ],
      flags,
      list,
    );
    expect(first).toHaveBeenCalledExactlyOnceWith(db, ['one', 'three', 'two'], flags);
    expect(left).toEqual([{ slug: 'one', note: note('first') }, { slug: 'three' }]);
    expect(right).toEqual([
      { slug: 'two', note: note('b') },
      { slug: 'one', note: note('first') },
    ]);
  });
});
