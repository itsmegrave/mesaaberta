import { z } from 'zod';
import '../../forms/zod-codes';
import { tableInputSchema, type TableInput } from '../../tables/schema';
import type { Actor } from '../auth/policy';
import type { AnyDb } from '../db/client';
import { duplicateTable } from './duplicate';
import { createTable, disableTable, updateTable, type OnTableSaved } from './write';

/** The image the web Worker already stored, as a path in the bucket (never a URL, never a file). */
const imagePath = z
  .string()
  .max(300)
  .regex(/^[A-Za-z0-9/_.-]+$/)
  .nullable()
  .default(null);

/** The extensions' own fields on the form, by extension id; each extension checks its own. */
const extras = z
  .record(z.string().max(40), z.record(z.string().max(40), z.string().max(500)))
  .default({});

/**
 * What a GM does to a table's own record, by name. The web Worker validates the form, stores the
 * image and resolves the postal code; these take the result (`TableInput` and the stored image's
 * path) and run the service. The web form actions and the api route (`/v1/table-writes`) both run
 * the same services; `onSaved` runs in the table's own transaction. Each answers the `eventIds` to dispatch after the response.
 */
export const tableWriteActions = {
  create: {
    schema: z.object({
      input: tableInputSchema,
      imagePath,
      extras,
      draft: z.boolean().default(false),
    }),
    apply: async (
      db: AnyDb,
      actor: Actor | null,
      _slug: string,
      { input, imagePath, draft }: { input: TableInput; imagePath: string | null; draft: boolean },
      onSaved?: OnTableSaved,
    ) => {
      const created = await createTable(db, actor, input, { imagePath, draft, onSaved });
      return { eventIds: [created.eventId], slug: created.slug, draft: created.draft };
    },
  },
  duplicate: {
    // This API is reachable only through the trusted internal Worker binding. Replacements were
    // validated and stored there; the browser never controls a reusable source image path.
    schema: z.object({
      input: tableInputSchema,
      imagePath,
      extras,
      draft: z.boolean().default(false),
      requestKey: z.uuid().optional(),
    }),
    apply: async (
      db: AnyDb,
      actor: Actor | null,
      slug: string,
      {
        input,
        imagePath,
        draft,
        requestKey,
      }: { input: TableInput; imagePath: string | null; draft: boolean; requestKey?: string },
      onSaved?: OnTableSaved,
    ) => {
      const copied = await duplicateTable(db, actor, slug, input, {
        draft,
        requestKey,
        onSaved,
        image: imagePath
          ? { kind: 'replace', validatedImagePath: imagePath }
          : input.removeImage
            ? { kind: 'remove' }
            : { kind: 'inherit' },
      });
      return { eventIds: [copied.eventId], slug: copied.slug, draft: copied.draft };
    },
  },
  update: {
    schema: z.object({ input: tableInputSchema, imagePath, extras }),
    apply: async (
      db: AnyDb,
      actor: Actor | null,
      slug: string,
      { input, imagePath }: { input: TableInput; imagePath: string | null },
      onSaved?: OnTableSaved,
    ) => {
      const { eventId, promoted } = await updateTable(db, actor, slug, input, {
        imagePath: imagePath ?? undefined,
        onSaved,
      });
      return { eventIds: [...(eventId ? [eventId] : []), ...promoted], slug };
    },
  },
  disable: {
    schema: z.object({}),
    apply: async (db: AnyDb, actor: Actor | null, slug: string) => {
      const { eventId } = await disableTable(db, actor, slug);
      return { eventIds: [eventId], slug };
    },
  },
};

export type TableWriteActionName = keyof typeof tableWriteActions;
