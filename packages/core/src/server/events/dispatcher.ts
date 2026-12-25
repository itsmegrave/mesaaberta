import { and, asc, eq, isNotNull, isNull, lt, lte, ne, or, sql } from 'drizzle-orm';
import type { AnyDb } from '../db/client';
import { events } from '../db/schema';
import { recordEvent } from './outbox';
import { fencedFor } from './fencing';
import { observeHandler } from './handler-runs';
import { liveRoutingFor, publishLive } from './live-queue';
import { publishShadow } from './shadow-queue';
import { logger, scrubString, type Logger } from '../logger';
import type { DomainEvent, Handler, StoredEvent } from './types';

/** After this many failed attempts an event is given up on, and stays for a person to look at. */
export const MAX_ATTEMPTS = 8;
const LEASE_MS = 2 * 60_000;

/** Seconds to wait after the nth failed attempt: 30, 60, 120, ... up to an hour. */
export const backoffSeconds = (attempts: number) => Math.min(30 * 2 ** (attempts - 1), 3600);

const due = (now: Date) =>
  and(
    isNull(events.processedAt),
    isNull(events.failedAt),
    lte(events.nextAttemptAt, now),
    or(isNull(events.claimedUntil), lte(events.claimedUntil, now)),
  );

/**
 * What `dispatchEvent` may claim when it is handed an id: what is due, and any event on its first
 * attempt. `next_attempt_at` is the backoff after a failure, but on a first attempt it is the time
 * the row was written, by the database and to the microsecond, while `now` comes from this runtime,
 * to the millisecond and frozen between I/O on Workers. A request dispatching the event it just
 * committed can therefore read a clock a fraction of a millisecond behind the row. Comparing them
 * made that request skip the event silently and left it to the sweeper, up to five minutes later.
 * The sweeper still picks its events by `due`.
 */
const claimable = (now: Date) =>
  and(
    isNull(events.processedAt),
    isNull(events.failedAt),
    or(eq(events.attempts, 0), lte(events.nextAttemptAt, now)),
    or(isNull(events.claimedUntil), lte(events.claimedUntil, now)),
  );

const describe = (error: unknown) => {
  const { name, message } = error instanceof Error ? error : new Error(String(error));
  // Kept in the audit log, so no email address or token that an error message happened to carry.
  return scrubString(`${name}: ${message}`).slice(0, 500);
};

export type DispatchOptions = {
  /**
   * Owner-fenced leases (ADR 0003): the claim gets a token and every update to the row is
   * conditional on it. Defaults to the request's `api_events_fenced_leases` flag.
   */
  fenced?: boolean;
  /** A fresh clock for each claim, so a slow sweep never grants a lease that is already over. */
  clock?: () => Date;
  /**
   * The queue consumer's side of a live event class (ADR 0003, stage 3): run only the handlers
   * with these names and leave the rest to whoever owns them.
   */
  only?: readonly string[];
  /**
   * Run every pending handler here, whatever the connection's queue routing says. An admin's
   * "run it now" waits for the outcome, so it never hands a handler to the queue.
   */
  inline?: boolean;
};

/**
 * What one `dispatchEvent` did, so a queue consumer can acknowledge on an explicit outcome (ADR
 * 0003). Callers that only want the side effect can ignore it.
 */
export type DispatchResult =
  /** Every handler has succeeded: the event is processed. */
  | { status: 'done' }
  /**
   * This dispatcher's handlers succeeded and others are still pending for someone else (the queue
   * consumer, or the dispatcher that committed the event). The event stays due.
   */
  | { status: 'deferred' }
  /** A handler failed and the event waits for its next attempt. */
  | { status: 'retry'; attempts: number; retryInSeconds: number; reason: string }
  /** The attempt cap was reached: the event stays for a person to look at. */
  | { status: 'failed'; attempts: number; reason: string }
  /** Not run by this call: already processed, given up on, missing, or held by another dispatcher. */
  | { status: 'skipped'; reason: 'processed' | 'given_up' | 'missing' | 'busy' }
  /** The lease was taken over while handlers ran (fenced only): this dispatcher stopped. */
  | { status: 'lost' };

/**
 * Runs the handlers for one event, if it is due and nobody else is running it. Safe to call from
 * anywhere and any number of times: a processed or given-up event is left alone, and a lease stops
 * two dispatchers from running the same event at once.
 *
 * Handlers that already succeeded are not run again; the ones that fail are retried later with
 * backoff, up to `MAX_ATTEMPTS`. It never throws for a handler's failure.
 */
export async function dispatchEvent(
  db: AnyDb,
  handlers: readonly Handler[],
  id: string,
  now = new Date(),
  log: Logger = logger,
  options: DispatchOptions = {},
): Promise<DispatchResult> {
  const fenced = options.fenced ?? (await fencedFor(db));
  const tick = () => (fenced && options.clock ? options.clock() : now);
  // Fenced: a token that only this claim holds. Unfenced still clears it, so a dispatcher that
  // holds a token loses it when an older one claims the row.
  const token = fenced ? crypto.randomUUID() : null;
  const claimedAt = tick();
  const [row] = await db
    .update(events)
    .set({ claimedUntil: new Date(claimedAt.getTime() + LEASE_MS), claimToken: token })
    .where(and(eq(events.id, id), claimable(claimedAt)))
    .returning();
  if (!row) {
    // Done, given up on, not due yet, or being run by someone else: say which, for the consumer.
    const [found] = await db
      .select({ processedAt: events.processedAt, failedAt: events.failedAt })
      .from(events)
      .where(eq(events.id, id));
    const reason = !found
      ? 'missing'
      : found.processedAt
        ? 'processed'
        : found.failedAt
          ? 'given_up'
          : 'busy';
    // Never silent: an event nobody ran shows up here, not five minutes later in the sweep.
    if (reason !== 'processed')
      log.info('event.dispatch.skipped', {
        event: 'event.dispatch.skipped',
        eventId: id,
        code: reason,
      });
    return { status: 'skipped', reason };
  }

  // Fenced updates only land while this claim still owns the row.
  const owned = fenced ? and(eq(events.id, id), eq(events.claimToken, token!)) : eq(events.id, id);
  const lost = () =>
    log.warn('event.lease.lost', { event: 'event.lease.lost', eventId: id, eventType: row.type });

  const event = {
    id: row.id,
    type: row.type,
    payload: row.payload,
    actorId: row.actorId,
    createdAt: row.createdAt,
    attempts: row.attempts,
  } as StoredEvent;
  const unhandled = handlers.filter(
    (handler) =>
      handler.types.includes(event.type as DomainEvent['type']) &&
      !row.handledBy.includes(handler.name),
  );
  // Which of them this dispatcher runs: a consumer only its own class, a request everything but
  // the classes its connection hands to the queue, and anyone else everything.
  const routing = options.only || options.inline ? null : await liveRoutingFor(db, log);
  const mine = (handler: Handler) =>
    options.only ? options.only.includes(handler.name) : !routing?.handlers.includes(handler.name);
  const pending = unhandled.filter(mine);
  const left = unhandled.length - pending.length;
  const ref = { eventId: id, type: row.type, version: row.version };

  // Shadow Queues canary: a reference only, after the claim, whatever the handlers do next. An
  // event that hands handlers to the queue publishes its one reference when its own are done.
  if (!(routing && left > 0)) await publishShadow(db, ref, log);

  const failures: unknown[] = [];
  for (const handler of pending) {
    const started = Date.now();
    const context = {
      eventId: id,
      eventType: event.type,
      handler: handler.name,
      attempt: row.attempts + 1,
      // The request that recorded the event: its lines on the web and api carry it as `requestId`.
      ...(row.actionId && { actionId: row.actionId }),
    };
    try {
      await handler.handle(event, db);
      const marked = await db
        .update(events)
        .set({ handledBy: sql`array_append(${events.handledBy}, ${handler.name})` })
        .where(owned)
        .returning({ id: events.id });
      if (fenced && marked.length === 0) {
        // Someone else owns it now: stop, touch nothing.
        lost();
        return { status: 'lost' };
      }
      log.info('event.handler.succeeded', {
        ...context,
        event: 'event.handler.succeeded',
        durationMs: Date.now() - started,
      });
      observeHandler({ handler: handler.name, ok: true, seconds: (Date.now() - started) / 1000 });
    } catch (error) {
      log.warn('event.handler.failed', {
        ...context,
        event: 'event.handler.failed',
        durationMs: Date.now() - started,
        error,
      });
      observeHandler({ handler: handler.name, ok: false, seconds: (Date.now() - started) / 1000 });
      failures.push(error);
    }
  }

  if (failures.length === 0 && left > 0) {
    // Not processed yet: release the lease so whoever owns the rest can claim the row at once.
    const released = await db
      .update(events)
      .set({ claimedUntil: null, claimToken: null })
      .where(owned)
      .returning({ id: events.id });
    if (fenced && released.length === 0) {
      lost();
      return { status: 'lost' };
    }
    if (routing) await publishLive(routing, ref, log);
    return { status: 'deferred' };
  }

  if (failures.length === 0) {
    const done = await db
      .update(events)
      .set({ processedAt: tick(), claimedUntil: null, claimToken: null, lastError: null })
      .where(owned)
      .returning({ id: events.id });
    if (fenced && done.length === 0) {
      lost();
      return { status: 'lost' };
    }
    return { status: 'done' };
  }

  const attempts = row.attempts + 1;
  log[attempts >= MAX_ATTEMPTS ? 'error' : 'warn'](
    attempts >= MAX_ATTEMPTS ? 'event.exhausted' : 'event.retry.scheduled',
    {
      eventId: id,
      eventType: event.type,
      ...(row.actionId && { actionId: row.actionId }),
      attempt: attempts,
      outcome: attempts >= MAX_ATTEMPTS ? 'exhausted' : 'retry',
      ...(attempts >= MAX_ATTEMPTS && { error: failures[0] }),
      ...(attempts < MAX_ATTEMPTS && { retryInSeconds: backoffSeconds(attempts) }),
    },
  );
  const failedAt = tick();
  const failed = await db
    .update(events)
    .set({
      attempts,
      claimedUntil: null,
      claimToken: null,
      lastError: describe(failures[0]),
      ...(attempts >= MAX_ATTEMPTS
        ? { failedAt }
        : { nextAttemptAt: new Date(failedAt.getTime() + backoffSeconds(attempts) * 1000) }),
    })
    .where(owned)
    .returning({ id: events.id });
  if (fenced && failed.length === 0) {
    lost();
    return { status: 'lost' };
  }
  const reason = describe(failures[0]);
  return attempts >= MAX_ATTEMPTS
    ? { status: 'failed', attempts, reason }
    : { status: 'retry', attempts, retryInSeconds: backoffSeconds(attempts), reason };
}

/** What `forceEvent` did with an event. */
export type ForceOutcome =
  /** Every handler succeeded now. */
  | 'processed'
  /** A handler failed again: it waits for its next attempt, or was given up on once more. */
  | 'failed'
  /** Someone else is running it at this moment. */
  | 'running'
  /** Done before: there is nothing left to run. */
  | 'already_processed'
  | 'not_found';

/**
 * An admin's "run it now": makes the event due and dispatches it at once, instead of waiting for
 * its backoff. A given-up event gets a fresh round of `MAX_ATTEMPTS`. The handlers that already
 * succeeded are not run again (`handledBy`), so it is as safe as the sweeper's own retry. Refused
 * while another dispatcher holds the lease, and a processed event has nothing to run. The one
 * conditional UPDATE is what makes it due, so it cannot race the sweeper. Each forced run is
 * recorded (`EventForced`) for the audit log.
 */
export async function forceEvent(
  db: AnyDb,
  handlers: readonly Handler[],
  id: string,
  adminId: string,
  now = new Date(),
  log: Logger = logger,
  options: DispatchOptions = {},
): Promise<ForceOutcome> {
  const [row] = await db
    .update(events)
    .set({
      attempts: sql`CASE WHEN ${events.failedAt} IS NOT NULL THEN 0 ELSE ${events.attempts} END`,
      failedAt: null,
      nextAttemptAt: now,
      // A new run, a new outcome: the admin's earlier word on it no longer applies.
      reviewStatus: null,
      reviewedBy: null,
      reviewedAt: null,
    })
    .where(
      and(
        eq(events.id, id),
        isNull(events.processedAt),
        or(isNull(events.claimedUntil), lte(events.claimedUntil, now)),
      ),
    )
    .returning({ type: events.type });
  if (!row) {
    const [found] = await db
      .select({ processedAt: events.processedAt })
      .from(events)
      .where(eq(events.id, id));
    if (!found) return 'not_found';
    return found.processedAt ? 'already_processed' : 'running';
  }

  // The admin who forced it is the actor: `userId`, like every other line.
  log.info('event.forced', {
    event: 'event.forced',
    eventId: id,
    eventType: row.type,
    userId: adminId,
  });
  const recorded = await recordEvent(
    db,
    { type: 'EventForced', actorId: adminId, payload: { eventId: id, eventType: row.type } },
    { now },
  );
  // Inline: the answer the admin gets is read from the row right after.
  await dispatchEvent(db, handlers, id, now, log, { ...options, inline: true });
  await dispatchEvent(db, handlers, recorded, now, log, { ...options, inline: true });

  const [after] = await db
    .select({ processedAt: events.processedAt })
    .from(events)
    .where(eq(events.id, id));
  return after?.processedAt ? 'processed' : 'failed';
}

/** The given-up events "run them all" takes: all but the ones an admin chose to leave (`ignored`). */
const retryable = and(
  isNull(events.processedAt),
  isNotNull(events.failedAt),
  or(isNull(events.reviewStatus), ne(events.reviewStatus, 'ignored')),
);

/** How many given-up events one "run them all" takes up: a bound, so one request stays short. */
export const RETRY_ALL_LIMIT = 25;

/**
 * "Run all the failed ones": forces the given-up events, oldest first, up to `RETRY_ALL_LIMIT`,
 * each one recorded as `EventForced`. Returns how many it ran and how many of those went
 * through; `remaining` is what is still given up on after this call.
 */
export async function forceFailedEvents(
  db: AnyDb,
  handlers: readonly Handler[],
  adminId: string,
  now = new Date(),
  log: Logger = logger,
  options: DispatchOptions = {},
) {
  const rows = await db
    .select({ id: events.id })
    .from(events)
    .where(retryable)
    .orderBy(asc(events.createdAt))
    .limit(RETRY_ALL_LIMIT);

  let processed = 0;
  for (const { id } of rows) {
    if ((await forceEvent(db, handlers, id, adminId, now, log, options)) === 'processed')
      processed++;
  }
  const [{ remaining }] = await db
    .select({ remaining: sql<number>`count(*)`.mapWith(Number) })
    .from(events)
    .where(retryable);

  return { tried: rows.length, processed, remaining };
}

/**
 * The sweeper, run by the Cron Trigger: dispatches events that are due, oldest first. This is what
 * retries a failed event after its backoff, and what picks up one whose first dispatch never
 * happened (the Worker stopped right after the commit). Returns how many it tried.
 */
export async function sweepEvents(
  db: AnyDb,
  handlers: readonly Handler[],
  now = new Date(),
  limit = 50,
  log: Logger = logger,
  options: DispatchOptions = {},
): Promise<number> {
  const rows = await db
    .select({ id: events.id })
    .from(events)
    .where(due(now))
    .orderBy(asc(events.createdAt))
    .limit(limit);

  for (const { id } of rows) await dispatchEvent(db, handlers, id, now, log, options);

  return rows.length;
}

/** Days a finished event stays in the audit log. The privacy policy promises this; keep them in step. */
export const RETENTION_DAYS = 90;

/**
 * Days a finished `UserSignedIn` event stays: the connection log Marco Civil da Internet (art. 15)
 * requires kept for 6 months. The privacy policy promises this too; keep them in step.
 */
export const CONNECTION_RETENTION_DAYS = 180;

/**
 * Days a finished `PlayerLeft` event stays when the GM removed the player: "Presença confiável"
 * looks six months back. The privacy policy promises this too; keep them in step.
 */
export const REMOVAL_RETENTION_DAYS = 180;

const isRemoval = sql`(${events.type} = 'PlayerLeft' and ${events.payload}->>'reason' = 'removed')`;

const finishedBefore = (cutoff: Date) =>
  or(lt(events.processedAt, cutoff), lt(events.failedAt, cutoff));

/**
 * Deletes the events that finished (processed, or given up on) more than their retention period
 * ago: `CONNECTION_RETENTION_DAYS` for `UserSignedIn`, `REMOVAL_RETENTION_DAYS` for a
 * player's removal, `RETENTION_DAYS` for everything else.
 * Pending events stay, whatever their age. Returns how many were deleted.
 */
export async function pruneEvents(db: AnyDb, now = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - RETENTION_DAYS * 24 * 3600 * 1000);
  const connectionCutoff = new Date(now.getTime() - CONNECTION_RETENTION_DAYS * 24 * 3600 * 1000);
  const removalCutoff = new Date(now.getTime() - REMOVAL_RETENTION_DAYS * 24 * 3600 * 1000);
  const deleted = await db
    .delete(events)
    .where(
      or(
        and(ne(events.type, 'UserSignedIn'), sql`${isRemoval} is not true`, finishedBefore(cutoff)),
        and(isRemoval, finishedBefore(removalCutoff)),
        and(eq(events.type, 'UserSignedIn'), finishedBefore(connectionCutoff)),
      ),
    )
    .returning({ id: events.id });

  return deleted.length;
}
