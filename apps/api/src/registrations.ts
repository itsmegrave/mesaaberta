import { Hono } from 'hono';
import type { ZodType } from 'zod';
import type { AnyDb, createDb, DatabaseEnv } from '@mesaaberta/core/server/db/client';
import { createDb as openDb } from '@mesaaberta/core/server/db/client';
import {
  checkSeenNote,
  extensions,
  type Extension,
} from '@mesaaberta/core/server/extensions/index';
import { registrationActions } from '@mesaaberta/core/server/registrations/decisions';
import { apiFlags, type FlagsEnv } from './flags';
import { refusal } from './refusal';
import { userGuard, type UserVariables } from './user-guard';

type Open = typeof createDb;

/**
 * The player-facing registration writes of Trello #120 (join, leave, and the GM's approve, decline
 * and remove), moved out of the table page's form actions. The action is looked up by name in
 * core's `registrationActions`, the registry the web actions run too. Answers `{ eventIds }` for
 * the web Worker to dispatch after its response, or the refusal the service made, as the code the
 * web form already shows: 400 `invalid`, 403 `forbidden`, 404 `not_found`, 409 `table_full`,
 * `already_registered` or `note_changed`, 429 `rate_limited` with `retryAfter`.
 */
export function registrationRoutes(
  open: Open = openDb,
  installed: readonly Extension[] = extensions,
) {
  const app = new Hono<{ Bindings: DatabaseEnv & FlagsEnv; Variables: UserVariables }>();

  app.use('*', userGuard(open));

  app.post('/:slug/:action', async (c) => {
    const name = c.req.param('action');
    if (!Object.hasOwn(registrationActions, name)) return c.json({ error: 'not_found' }, 404);
    const action = registrationActions[name as keyof typeof registrationActions] as {
      schema: ZodType;
      apply: (
        db: unknown,
        actor: unknown,
        slug: string,
        data: unknown,
        checkNote: (tx: AnyDb, slug: string, seen: string) => Promise<void>,
      ) => Promise<{ eventIds: string[] }>;
    };

    const parsed = action.schema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: 'invalid', field: '', message: 'invalid' }, 400);

    try {
      const { eventIds } = await action.apply(
        c.get('db'),
        c.get('actor'),
        c.req.param('slug'),
        parsed.data,
        (tx, slug, seen) => checkSeenNote(tx, slug, seen, apiFlags(c.env), installed),
      );
      return c.json({ eventIds });
    } catch (error) {
      const refused = refusal(c, error);
      if (refused) return refused;
      throw error;
    }
  });

  return app;
}
