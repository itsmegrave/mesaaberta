import { and, asc, eq } from 'drizzle-orm';
import type { AnyDb } from '@mesaaberta/core/server/db/client';
import { gameTables, profiles, registrations } from '@mesaaberta/core/server/db/schema';
import { publicName } from '@mesaaberta/core/server/db/public-name';
import { authorize, joinBlocker, type Actor } from '@mesaaberta/core/server/auth/policy';
import {
  AdultOnly,
  AlreadyRegistered,
  Forbidden,
  NotFound,
  TableFull,
} from '@mesaaberta/core/server/errors';
import { releaseSessionSeats } from '../tables/session-signups';
import { recordEvent } from '@mesaaberta/core/server/events/outbox';
import type { DomainEvent } from '@mesaaberta/core/server/events/types';
import { JOIN_LIMIT, enforceRateLimit } from '../rate-limit';
import { addTableMember, removeTableMember } from '../messages/service';
import { seatAvailability } from '../invitations/seats';
import { pendingInvitationFor } from '../invitations/service';
import { Invalid } from '../errors';
import { hasStarted } from '@mesaaberta/core/server/tables/schedule';
import { promoteWaitlistOf } from './waitlist';
import { isMinorAtAdultTable } from './age-gate';
import { applyTransition } from '../state/transition';
import { registrationMachine } from '../../state/seat-machines';

// Every operation is one transaction. The ones that can change how many seats are taken lock the
// table's row first (`SELECT ... FOR UPDATE`), so two of them on the same table run one after the
// other: the second counts seats after the first has committed. Events are written in the same
// transaction; the caller dispatches them after the commit (see `locals.afterResponse`).

type Tx = Parameters<Parameters<AnyDb['transaction']>[0]>[0];
type RegistrationEvent = Extract<
  DomainEvent,
  { type: 'PlayerJoined' | 'PlayerLeft' | 'JoinRequested' | 'JoinApproved' | 'JoinDeclined' }
>;

/** The table row, locked until the transaction ends. */
async function lockTable(tx: Tx, slug: string) {
  const [table] = await tx.select().from(gameTables).where(eq(gameTables.slug, slug)).for('update');
  if (!table) throw new NotFound(`no table with slug "${slug}"`);

  return table;
}

async function registrationOf(tx: Tx, tableId: string, playerId: string) {
  const [registration] = await tx
    .select()
    .from(registrations)
    .where(and(eq(registrations.tableId, tableId), eq(registrations.playerId, playerId)));

  return registration;
}

const asDb = (tx: Tx) => tx as unknown as AnyDb;

const record = (
  tx: Tx,
  actor: Actor,
  table: { id: string; slug: string },
  playerId: string,
  type: Exclude<RegistrationEvent['type'], 'PlayerLeft'>,
  now?: Date,
) =>
  recordEvent(
    asDb(tx),
    {
      type,
      actorId: actor.id,
      payload: { tableId: table.id, slug: table.slug, playerId },
    },
    { now },
  );

/**
 * The signed-in player takes a seat, or asks for one when the GM approves each player. The seat
 * count is read under the table lock, so the last seat goes to exactly one of two racing players.
 * Throws `RateLimited` past `JOIN_LIMIT`, but only for a join that would otherwise have worked, so
 * a full table or a repeat join never uses the limit up. `message` is the player's optional
 * introduction to the GM, kept only with a request. `check` may still refuse a join that would work.
 */
export async function joinTable(
  db: AnyDb,
  actor: Actor | null,
  slug: string,
  {
    now = new Date(),
    message = null,
    check,
  }: { now?: Date; message?: string | null; check?: (tx: AnyDb) => Promise<void> } = {},
) {
  return db.transaction(async (tx) => {
    const table = await lockTable(tx, slug);
    const seatsLeft = (await seatAvailability(asDb(tx), table.id, now)).available;
    const existing = actor ? await registrationOf(tx, table.id, actor.id) : undefined;

    if (actor && (await pendingInvitationFor(asDb(tx), table.id, actor.id, { now })))
      throw new Invalid('invitation', 'decision_required');
    const blocker = joinBlocker(actor, {
      gmId: table.gmId,
      tableStatus: table.status,
      started: hasStarted(table.startsAt, now),
      seatsLeft,
      alreadyRegistered: existing !== undefined,
    });
    if (blocker === 'inactive') throw new NotFound('the table is not active');
    if (blocker === 'registered') throw new AlreadyRegistered();
    if (blocker === 'full') throw new TableFull();
    if (blocker) throw new Forbidden('table:join');
    if (await isMinorAtAdultTable(asDb(tx), table, actor!.id)) throw new AdultOnly();
    await check?.(asDb(tx));
    await enforceRateLimit(asDb(tx), actor!.id, JOIN_LIMIT, now);

    const status = table.joinMode === 'auto' ? 'confirmed' : 'pending';
    // The introduction is for the GM who approves; a direct join has no one to read it.
    await tx.insert(registrations).values({
      tableId: table.id,
      playerId: actor!.id,
      status,
      message: status === 'pending' ? message || null : null,
    });
    if (status === 'confirmed') await addTableMember(asDb(tx), table.id, actor!.id);

    const eventIds = [
      await record(
        tx,
        actor!,
        table,
        actor!.id,
        status === 'confirmed' ? 'PlayerJoined' : 'JoinRequested',
        now,
      ),
    ];
    return { status, eventIds } as const;
  });
}

/** Whether the table had no seat left before a player gives theirs up: who follows its GM hears of the vaga. */
const fullBefore = async (tx: Tx, tableId: string) =>
  (await seatAvailability(asDb(tx), tableId, new Date())).available === 0;

/** A player gives up their place, or withdraws a request. A pending request took no seat, so it leaves no event. */
export async function leaveTable(db: AnyDb, actor: Actor | null, slug: string) {
  return db.transaction(async (tx) => {
    const [table] = await tx.select().from(gameTables).where(eq(gameTables.slug, slug));
    if (!table) throw new NotFound(`no table with slug "${slug}"`);
    authorize(actor, 'registration:leave', { playerId: actor?.id ?? '' });

    const registration = await registrationOf(tx, table.id, actor!.id);
    if (!registration) throw new NotFound('no registration');
    const wasFull = registration.status === 'confirmed' && (await fullBefore(tx, table.id));
    // Campanha aberta: the sessions they played go to whoever waited for them.
    const movedUp = await releaseSessionSeats(asDb(tx), actor!.id, table.id, actor!.id);

    await tx
      .delete(registrations)
      .where(and(eq(registrations.tableId, table.id), eq(registrations.playerId, actor!.id)));
    await removeTableMember(asDb(tx), table.id, actor!.id);

    if (registration.status === 'pending') return { eventIds: [] as string[] };

    const eventId = await recordEvent(asDb(tx), {
      type: 'PlayerLeft',
      actorId: actor!.id,
      payload: {
        tableId: table.id,
        slug: table.slug,
        playerId: actor!.id,
        reason: 'left',
        ...(wasFull ? { wasFull: true as const } : {}),
      },
    });
    // The seat goes to the first in the lista de espera, if anyone waits.
    return { eventIds: [eventId, ...movedUp, ...(await promoteWaitlistOf(asDb(tx), table.id))] };
  });
}

/** The GM or an admin confirms a pending request. Fails with `TableFull` when no seat is left. */
export async function approveRegistration(
  db: AnyDb,
  actor: Actor | null,
  slug: string,
  playerId: string,
) {
  return db.transaction(async (tx) => {
    const table = await lockTable(tx, slug);
    authorize(actor, 'registration:manage', table);
    if (table.status !== 'active') throw new NotFound('the table is not active');

    const registration = await registrationOf(tx, table.id, playerId);
    if (registration?.status !== 'pending') throw new NotFound('no pending request');
    if (await isMinorAtAdultTable(asDb(tx), table, playerId)) throw new AdultOnly();
    if ((await seatAvailability(asDb(tx), table.id, new Date())).available < 1)
      throw new TableFull();

    const moved = await applyTransition(asDb(tx), {
      table: registrations,
      status: registrations.status,
      where: and(eq(registrations.tableId, table.id), eq(registrations.playerId, playerId)),
      machine: registrationMachine,
      from: 'pending',
      event: 'APPROVE',
    });
    if (!moved) throw new NotFound('no pending request');
    await addTableMember(asDb(tx), table.id, playerId);

    return {
      eventIds: [await record(tx, actor!, table, playerId, 'JoinApproved')],
    };
  });
}

/** The GM or an admin turns down a pending request; it is deleted. */
export async function declineRegistration(
  db: AnyDb,
  actor: Actor | null,
  slug: string,
  playerId: string,
) {
  return db.transaction(async (tx) => {
    const [table] = await tx.select().from(gameTables).where(eq(gameTables.slug, slug));
    if (!table) throw new NotFound(`no table with slug "${slug}"`);
    authorize(actor, 'registration:manage', table);

    const registration = await registrationOf(tx, table.id, playerId);
    if (registration?.status !== 'pending') throw new NotFound('no pending request');

    await tx
      .delete(registrations)
      .where(and(eq(registrations.tableId, table.id), eq(registrations.playerId, playerId)));

    const declined = await record(tx, actor!, table, playerId, 'JoinDeclined');
    // At a table that approves each player, a declined request makes room for the next in line.
    return { eventIds: [declined, ...(await promoteWaitlistOf(asDb(tx), table.id))] };
  });
}

/** The GM or an admin removes a player who has a seat. */
export async function removePlayer(db: AnyDb, actor: Actor | null, slug: string, playerId: string) {
  return db.transaction(async (tx) => {
    const [table] = await tx.select().from(gameTables).where(eq(gameTables.slug, slug));
    if (!table) throw new NotFound(`no table with slug "${slug}"`);
    authorize(actor, 'registration:manage', table);

    const registration = await registrationOf(tx, table.id, playerId);
    if (registration?.status !== 'confirmed') throw new NotFound('that player has no seat');
    const wasFull = await fullBefore(tx, table.id);
    const movedUp = await releaseSessionSeats(asDb(tx), actor!.id, table.id, playerId);

    await tx
      .delete(registrations)
      .where(and(eq(registrations.tableId, table.id), eq(registrations.playerId, playerId)));
    await removeTableMember(asDb(tx), table.id, playerId);

    const eventId = await recordEvent(asDb(tx), {
      type: 'PlayerLeft',
      actorId: actor!.id,
      payload: {
        tableId: table.id,
        slug: table.slug,
        playerId,
        reason: 'removed',
        ...(wasFull ? { wasFull: true as const } : {}),
      },
    });
    return { eventIds: [eventId, ...movedUp, ...(await promoteWaitlistOf(asDb(tx), table.id))] };
  });
}

/** The players and the requests at a table, with names. Only for the GM and admins: names are not public. */
export async function listRegistrations(db: AnyDb, actor: Actor | null, slug: string) {
  const [table] = await db.select().from(gameTables).where(eq(gameTables.slug, slug));
  if (!table) throw new NotFound(`no table with slug "${slug}"`);
  authorize(actor, 'registration:manage', table);

  return db
    .select({
      playerId: registrations.playerId,
      username: publicName(profiles.username),
      status: registrations.status,
      message: registrations.message,
    })
    .from(registrations)
    .innerJoin(profiles, eq(registrations.playerId, profiles.id))
    .where(eq(registrations.tableId, table.id))
    .orderBy(asc(registrations.createdAt), asc(profiles.username));
}

/**
 * What the GM said about this player: whether they showed up (null until the session is confirmed,
 * or before attendance existed) and whether they may rate before the table is concluded.
 */
export async function attendanceOf(db: AnyDb, tableId: string, playerId: string) {
  const [registration] = await db
    .select({ attended: registrations.attended, ratingOpenedAt: registrations.ratingOpenedAt })
    .from(registrations)
    .where(and(eq(registrations.tableId, tableId), eq(registrations.playerId, playerId)));

  return {
    attended: registration?.attended ?? null,
    ratingOpened: registration?.ratingOpenedAt != null,
  };
}

/** A player's own place at a table: `confirmed`, `pending`, or null. */
export async function registrationStatus(db: AnyDb, tableId: string, playerId: string) {
  const [registration] = await db
    .select({ status: registrations.status })
    .from(registrations)
    .where(and(eq(registrations.tableId, tableId), eq(registrations.playerId, playerId)));

  return registration?.status ?? null;
}
