import type { AnyDb } from '../db/client';
import type { Handler } from '../events/types';
import type { Flags } from '../flags/flags';
import { isFlagName } from '../flags/registry';
import { Invalid, NoteChanged } from '../errors';
import type {
  Extension,
  PersonDecorations,
  SettingsCard,
  TableFieldsCard,
  TableFieldsFor,
  TableNote,
} from './contract';
import { extensions as installed } from './installed';

export type * from './contract';

/** The installed extensions. Tests pass their own list to the functions that take one. */
export const extensions: readonly Extension[] = installed;

/** The extension with this id, or undefined (a path nobody installed answers 404). */
export function extensionById(
  id: string,
  list: readonly Extension[] = extensions,
): Extension | undefined {
  return list.find((extension) => extension.id === id);
}

/** The event handlers the extensions register beside their connectors'. */
export function extensionHandlers(list: readonly Extension[] = extensions): readonly Handler[] {
  return list.flatMap((extension) => extension.handlers ?? []);
}

/**
 * The flags the extensions declare, with their defaults. A name the app already uses is refused,
 * so an extension cannot change what a public flag means.
 */
export function extensionFlagDefaults(
  list: readonly Extension[] = extensions,
): Readonly<Record<string, boolean>> {
  const defaults: Record<string, boolean> = {};
  for (const extension of list) {
    for (const [name, value] of Object.entries(extension.flags ?? {})) {
      if (isFlagName(name) || Object.hasOwn(defaults, name))
        throw new Error(`Extension flag "${name}" is already taken`);
      defaults[name] = value;
    }
  }
  return defaults;
}

/** The extensions that show widgets, in install order (the first one's widgets win a page). */
export function widgetExtensions(
  list: readonly Extension[] = extensions,
): readonly (Extension & { widgets: NonNullable<Extension['widgets']> })[] {
  return list.filter(
    (extension): extension is Extension & { widgets: NonNullable<Extension['widgets']> } =>
      !!extension.widgets,
  );
}

/** How many people one decorations read may ask about (a page of a directory, a roster). */
export const MAX_DECORATED = 60;

/**
 * The decorations of these people from every installed extension that draws any, merged: the
 * first extension in install order keeps a place (`avatar`, `profile`) it fills.
 */
export async function decorationsFor(
  db: AnyDb,
  usernames: readonly string[],
  flags: Flags,
  list: readonly Extension[] = extensions,
): Promise<Record<string, PersonDecorations>> {
  const asked = [...new Set(usernames.map((name) => name.trim().toLowerCase()).filter(Boolean))];
  const merged: Record<string, PersonDecorations> = {};
  if (!asked.length) return merged;
  for (const extension of list) {
    if (!extension.decorations) continue;
    const found = await extension.decorations.forPeople(db, asked.slice(0, MAX_DECORATED), flags);
    for (const [username, decorations] of Object.entries(found)) {
      if (!asked.includes(username)) continue;
      merged[username] = { ...decorations, ...merged[username] };
    }
  }
  return merged;
}

/** The settings cards of every installed extension for this person, in install order. */
export async function settingsCardsFor(
  db: AnyDb,
  profileId: string,
  flags: Flags,
  list: readonly Extension[] = extensions,
): Promise<{ ext: string; card: SettingsCard }[]> {
  const cards: { ext: string; card: SettingsCard }[] = [];
  for (const extension of list) {
    const card = await extension.settings?.forPerson(db, profileId, flags);
    if (card) cards.push({ ext: extension.id, card });
  }
  return cards;
}

/** The fields every installed extension adds to this table's form, in install order. */
export async function tableFieldsFor(
  db: AnyDb,
  table: TableFieldsFor,
  flags: Flags,
  list: readonly Extension[] = extensions,
): Promise<{ ext: string; card: TableFieldsCard }[]> {
  const cards: { ext: string; card: TableFieldsCard }[] = [];
  for (const extension of list) {
    const card = await extension.tables?.fields(db, table, flags);
    if (card) cards.push({ ext: extension.id, card });
  }
  return cards;
}

/** What a table's form sent for the extensions: each one's own fields, by extension id. */
export type TableExtras = Readonly<Record<string, Readonly<Record<string, string>>>>;

/**
 * Saves the extensions' fields of a table in the transaction that saves the table. A refusal names
 * the field as the form does (`ext.<extension>.<field>`).
 */
export async function saveTableExtras(
  tx: AnyDb,
  table: { tableId: string; gmId: string },
  extras: TableExtras,
  flags: Flags,
  list: readonly Extension[] = extensions,
): Promise<void> {
  for (const extension of list) {
    if (!extension.tables || !Object.hasOwn(extras, extension.id)) continue;
    try {
      await extension.tables.save(tx, table, extras[extension.id], flags);
    } catch (error) {
      if (error instanceof Invalid)
        throw new Invalid(`ext.${extension.id}.${error.field}`, error.message);
      throw error;
    }
  }
}

/**
 * These lists of tables with each one's note, when an extension has one for it: one read for all
 * the lists, and none when no extension writes notes. The first extension in install order wins.
 */
export async function withTableNotes<T extends { slug: string }>(
  db: AnyDb,
  lists: readonly (readonly T[])[],
  flags: Flags,
  list: readonly Extension[] = extensions,
): Promise<(T & { note?: TableNote })[][]> {
  const slugs = [...new Set(lists.flatMap((tables) => tables.map((table) => table.slug)))];
  const notes = new Map<string, TableNote>();
  if (slugs.length) {
    for (const extension of list) {
      const found = (await extension.tables?.notesFor(db, slugs, flags)) ?? {};
      for (const [slug, note] of Object.entries(found)) if (!notes.has(slug)) notes.set(slug, note);
    }
  }
  return lists.map((tables) =>
    tables.map((table) => {
      const note = notes.get(table.slug);
      return note ? { ...table, note } : table;
    }),
  );
}

/**
 * Refuses (`NoteChanged`) someone who takes a place on terms other than the table's own now: `seen`
 * is the first line of the note their page showed, empty for none. Runs under the table's lock.
 */
export async function checkSeenNote(
  db: AnyDb,
  slug: string,
  seen: string,
  flags: Flags,
  list: readonly Extension[] = extensions,
): Promise<void> {
  const [[table]] = await withTableNotes(db, [[{ slug }]], flags, list);
  if ((table.note?.lines[0]?.text ?? '') !== seen) throw new NoteChanged();
}
