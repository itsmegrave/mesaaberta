import type { AnyDb } from '../db/client';
import { can, playerRatingOpen, type Actor } from '../auth/policy';
import { loadManage } from '../tables/manage';
import { listWaitlist } from '../registrations/waitlist';
import { instantToLocal, nextWeeklySession, weeklyInterval } from '../tables/schedule';
import { cancelledByClosing, listSessions, ruleDateOf } from '../tables/sessions';
import { withSeats } from '../tables/session-signups';

function nextSessionOf(
  table: { recurrence: string | null; startsAt: Date; timezone: string },
  now: Date,
): string | null {
  const interval = weeklyInterval(table.recurrence);
  return interval
    ? instantToLocal(
        nextWeeklySession(table.startsAt, interval, table.timezone, now),
        table.timezone,
      )
    : null;
}

/**
 * The GM's page for one table: requests, players, recent activity. Throws `NotFound` for a table
 * that is not there and `Forbidden` for anyone but its GM or an admin (the caller answers 404 and
 * 403). `gmId` and the table id stay on the server, and the pictures are still storage paths or
 * provider URLs: the caller turns them into URLs with its own Supabase settings. Shared by web's
 * in-process reader and the api's `GET /v1/reads/manage/:slug`.
 */
export async function readManage(db: AnyDb, actor: Actor | null, slug: string, now: Date) {
  const manage = await loadManage(db, actor, slug, now);
  const { gmId, id, ...table } = manage.table;
  const sessions = await withSeats(
    db,
    manage.table,
    await listSessions(db, { id, status: table.status }, { role: 'gm' }),
    { gm: true, playerId: null },
    now,
  );
  const scheduledNext =
    table.status === 'awaiting_confirmation'
      ? (sessions.find(
          (session) =>
            session.status === 'scheduled' &&
            session.startsAt > table.startsAt &&
            session.startsAt > now,
        ) ?? null)
      : null;
  // What a table closed as not held would go on from: its own date when still ahead (edited after
  // closing), or the first session the closing cancelled.
  const cancelled = table.status === 'not_held' ? await cancelledByClosing(db, id) : [];
  const reopensAt =
    table.status === 'not_held'
      ? [table.startsAt, ...cancelled.map(({ startsAt }) => startsAt)].find((date) => date > now)
      : undefined;
  return {
    table,
    // A concluded table is frozen (its ratings describe it as it was): no edit link to a 403.
    canDuplicate: manage.canDuplicate,
    canEnd: can(actor, 'table:end', { gmId }),
    // A campaign or adventure that goes on: the GM may end it, or let players rate meanwhile.
    canFinish: can(actor, 'table:finish', {
      gmId,
      tableStatus: manage.table.status,
      kind: manage.table.kind,
    }),
    // Closed as not held by mistake: the GM may open it again.
    canReopen: can(actor, 'table:reopen', {
      gmId,
      tableStatus: manage.table.status,
      kind: manage.table.kind,
    }),
    // The next session after this one, in the table's zone, to prefill the answer: the next one
    // already scheduled, or a weekly campaign's next date.
    nextSession:
      (scheduledNext && instantToLocal(scheduledNext.startsAt, manage.table.timezone)) ??
      (reopensAt && instantToLocal(reopensAt, table.timezone)) ??
      nextSessionOf(
        { ...manage.table, startsAt: ruleDateOf(cancelled) ?? manage.table.startsAt },
        now,
      ),
    // The next session is already on the list: "A mesa continua?" shows it instead of asking.
    scheduledNext: scheduledNext && {
      number: scheduledNext.number,
      startsAt: scheduledNext.startsAt,
    },
    // Gerenciar mesa → Sessões (`use_table_sessions`; the web drops them while the flag is off).
    sessions,
    session: manage.session,
    canInvite: actor?.id === gmId,
    // The GM may rate the players they marked present (an admin looking on may not).
    canRatePlayers:
      actor?.id === gmId &&
      playerRatingOpen({
        tableStatus: manage.table.status,
        kind: manage.table.kind,
      }),
    canEdit: can(actor, 'table:edit', { gmId, tableStatus: manage.table.status }),
    systemWaiting: manage.systemWaiting,
    gm: manage.gm,
    gmRating: manage.gmRating,
    requests: manage.requests,
    players: manage.players,
    // A Campanha aberta's "Quem apareceu?" lists only who signed up to play this session.
    sessionPlayers: manage.sessionPlayers,
    // The lista de espera in order (`use_waitlist`; the web drops it while the flag is off).
    waitlist: await listWaitlist(db, actor, { id, gmId }),
    activity: manage.activity,
  };
}
