import { cancelPendingInvitations, lockInvitationTablesForProfile } from '../invitations/service';
import {
  and,
  asc,
  count,
  desc,
  eq,
  ilike,
  inArray,
  isNotNull,
  isNull,
  ne,
  or,
  sql,
} from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import {
  auditFilters,
  reportFilters,
  type AuditKind,
  type ReportFilter,
} from '../../admin/report-filters';
import { OPEN_REPORT_STATUSES, type ReportStatus } from '../../moderation/reports';
import { authorize, can, type Actor } from '@mesaaberta/core/server/auth/policy';
import type { AnyDb } from '@mesaaberta/core/server/db/client';
import {
  crowdfundings,
  events,
  gameTables,
  playerInvitations,
  partnerLinks,
  partners,
  places,
  profiles,
  registrations,
  reports,
} from '@mesaaberta/core/server/db/schema';
import { lockTableRows, lockTableSchedule } from '../tables/schedule-guard';
import { Invalid, NotFound } from '@mesaaberta/core/server/errors';
import { recordEvent } from '@mesaaberta/core/server/events/outbox';
import { applyTransition } from '../state/transition';
import { tableLifecycle } from '../../tables/lifecycle-machine';
import { reportMachine } from '../../moderation/report-machine';
import { removeTableMember } from '@mesaaberta/core/server/messages/service';
import { reportSubject } from './reports';
import type { PlaceKind } from '../../places/types';
export { liftExpiredBans } from '@mesaaberta/core/server/moderation/bans';
import type { BadgeRuleFact } from '@mesaaberta/contracts';
import type { Changes, EventType } from '@mesaaberta/core/server/events/types';
import { releaseSessionSeats } from '../tables/session-signups';
import { syncTableSessions } from '../tables/sessions';

// The admin side of moderation: the report queue and its decisions, suspending accounts, and the
// audit log. Every function authorizes the actor itself; the routes check again before calling.

const reporter = alias(profiles, 'reporter');
const reported = alias(profiles, 'reported');
const gm = alias(profiles, 'gm');

const statusesOf = (filter: ReportFilter): readonly ReportStatus[] | null =>
  filter === 'all' ? null : filter === 'waiting' ? OPEN_REPORT_STATUSES : [filter];

/**
 * The site bugs, or every other report: the two lists never mix. Bugs grouped as one problem count
 * once, by the group's first report.
 */
const aboutBugs = (bugs: boolean) =>
  bugs
    ? and(eq(reports.targetType, 'bug'), isNull(reports.duplicateOf))
    : ne(reports.targetType, 'bug');

/**
 * One page of the queue, newest first unless the admin turns it around. `page` past the last one is
 * `null`, so the route answers 404 (the first page always exists, even empty). The filter's counts
 * are what each status would show with the same kind of report. Site bugs are a list of their own
 * (`bugs`, for `/admin/bugs`) and never in this one.
 */
export async function listReports(
  db: AnyDb,
  actor: Actor | null,
  params: URLSearchParams,
  { bugs = false }: { bugs?: boolean } = {},
) {
  authorize(actor, 'moderation:manage');
  const filters = reportFilters(params);
  const statuses = statusesOf(filters.status);
  const aboutTarget =
    bugs || filters.target === 'all' ? aboutBugs(bugs) : eq(reports.targetType, filters.target);
  const where = and(statuses ? inArray(reports.status, [...statuses]) : undefined, aboutTarget);

  const [counted] = await db
    .select({
      all: count(),
      waiting:
        sql<number>`count(*) filter (where ${inArray(reports.status, [...OPEN_REPORT_STATUSES])})`.mapWith(
          Number,
        ),
      resolved: sql<number>`count(*) filter (where ${eq(reports.status, 'resolved')})`.mapWith(
        Number,
      ),
      dismissed: sql<number>`count(*) filter (where ${eq(reports.status, 'dismissed')})`.mapWith(
        Number,
      ),
    })
    .from(reports)
    .where(aboutTarget);
  const total = counted[filters.status];
  const pages = Math.max(1, Math.ceil(total / filters.pageSize));
  if (filters.page > pages) return null;
  const direction = filters.sort.dir === 'asc' ? asc : desc;

  const rows = await db
    .select({
      id: reports.id,
      targetType: reports.targetType,
      reason: reports.reason,
      status: reports.status,
      createdAt: reports.createdAt,
      table: gameTables.title,
      gm: gm.username,
      player: reported.username,
      // The campaign a crowdfunding report is about: it has no table.
      crowdfunding: crowdfundings.name,
      // The partner a partner report is about: it has no table either.
      partner: partners.name,
      // The "Onde jogar" place a place report is about.
      place: places.name,
      // A bug: what the person wrote, and the page and browser it was made from.
      details: reports.details,
      bugContext: reports.bugContext,
      // How many reports the bug has, with the ones grouped under it.
      grouped:
        sql<number>`(select count(*) + 1 from ${reports} as duplicate where duplicate.duplicate_of = ${reports.id})`.mapWith(
          Number,
        ),
      reporter: reporter.username,
    })
    .from(reports)
    // Left joins: a report about a campaign has no table, and must still be in the queue.
    .leftJoin(gameTables, eq(gameTables.id, reports.tableId))
    .leftJoin(gm, eq(gm.id, gameTables.gmId))
    .innerJoin(reporter, eq(reporter.id, reports.reporterId))
    .leftJoin(
      reported,
      or(
        and(eq(reports.targetType, 'player'), eq(reported.id, reports.targetId)),
        eq(reported.id, reports.subjectId),
      ),
    )
    .leftJoin(
      crowdfundings,
      and(eq(reports.targetType, 'crowdfunding'), eq(crowdfundings.id, reports.targetId)),
    )
    .leftJoin(partners, and(eq(reports.targetType, 'partner'), eq(partners.id, reports.targetId)))
    .leftJoin(places, and(eq(reports.targetType, 'place'), eq(places.id, reports.targetId)))
    .where(where)
    .orderBy(direction(reports.createdAt), direction(reports.id))
    .limit(filters.pageSize)
    .offset((filters.page - 1) * filters.pageSize);

  return { rows, total, pages, counts: counted, ...filters };
}

export type AdminReports = NonNullable<Awaited<ReturnType<typeof listReports>>>;

/** How many reports (or site bugs) wait on an admin, for the overview and the nav. */
export async function waitingReports(db: AnyDb, { bugs = false }: { bugs?: boolean } = {}) {
  const [{ total }] = await db
    .select({ total: count() })
    .from(reports)
    .where(and(inArray(reports.status, [...OPEN_REPORT_STATUSES]), aboutBugs(bugs)));
  return total;
}

/**
 * A report with what an admin needs to decide: the table it is about (and its GM), the reported
 * player and whether they still have a seat, the reporter, and what the admin may do from here.
 */
export async function reportDetail(db: AnyDb, actor: Actor | null, id: string) {
  authorize(actor, 'moderation:manage');
  const [row] = await db
    .select({
      report: reports,
      reporter: { id: reporter.id, username: reporter.username },
      table: {
        id: gameTables.id,
        slug: gameTables.slug,
        title: gameTables.title,
        status: gameTables.status,
        startsAt: gameTables.startsAt,
        timezone: gameTables.timezone,
      },
      gm: { id: gm.id, username: gm.username, status: gm.status },
    })
    .from(reports)
    .innerJoin(reporter, eq(reporter.id, reports.reporterId))
    // Left joins: a report about a campaign has no table (nor a GM) and must still open.
    .leftJoin(gameTables, eq(gameTables.id, reports.tableId))
    .leftJoin(gm, eq(gm.id, gameTables.gmId))
    .where(eq(reports.id, id));
  if (!row) return null;

  // The campaign a crowdfunding report is about, with who added it and whether it is still up.
  const [campaign] =
    row.report.targetType === 'crowdfunding'
      ? await db
          .select({
            id: crowdfundings.id,
            name: crowdfundings.name,
            owner: crowdfundings.owner,
            url: crowdfundings.url,
            platform: crowdfundings.platform,
            startsOn: crowdfundings.startsOn,
            endsOn: crowdfundings.endsOn,
            removedAt: crowdfundings.removedAt,
            submitter: { id: profiles.id, username: profiles.username },
            importSource: crowdfundings.importSource,
          })
          .from(crowdfundings)
          .leftJoin(profiles, eq(profiles.id, crowdfundings.submitterId))
          .where(eq(crowdfundings.id, row.report.targetId))
      : [];

  // The partner a partner report is about: its links, who sent it (admins only) and whether it is up.
  const [partner] =
    row.report.targetType === 'partner'
      ? await db
          .select({
            id: partners.id,
            name: partners.name,
            description: partners.description,
            siteUrl: partners.siteUrl,
            contactEmail: partners.contactEmail,
            backlinkUrl: partners.backlinkUrl,
            couponCode: partners.couponCode,
            approvedAt: partners.approvedAt,
            removedAt: partners.removedAt,
            submitter: { id: profiles.id, username: profiles.username },
          })
          .from(partners)
          .leftJoin(profiles, eq(profiles.id, partners.submitterId))
          .where(eq(partners.id, row.report.targetId))
      : [];
  const partnerLinkRows = partner
    ? await db
        .select({ network: partnerLinks.network, url: partnerLinks.url })
        .from(partnerLinks)
        .where(eq(partnerLinks.partnerId, partner.id))
        .orderBy(partnerLinks.position)
    : [];

  // The place a place report is about: where it is, who sent it (admins only), whether it is up or
  // hidden, and how many reports still wait on it.
  const [place] =
    row.report.targetType === 'place'
      ? await db
          .select({
            id: places.id,
            slug: places.slug,
            name: places.name,
            kind: places.kind,
            street: places.street,
            neighbourhood: places.neighbourhood,
            city: places.city,
            state: places.state,
            approvedAt: places.approvedAt,
            hiddenAt: places.hiddenAt,
            removedAt: places.removedAt,
            submitter: { id: profiles.id, username: profiles.username },
            openReports:
              sql<number>`(select count(*) from ${reports} where ${reports.targetType} = 'place' and ${reports.targetId} = ${places.id} and ${inArray(reports.status, [...OPEN_REPORT_STATUSES])})`.mapWith(
                Number,
              ),
          })
          .from(places)
          .leftJoin(profiles, eq(profiles.id, places.submitterId))
          .where(eq(places.id, row.report.targetId))
      : [];

  // The person a player, message or person report is about (`reportSubject`). A message or person
  // report may come from a direct conversation, with no table: then there is no seat.
  const subjectId = reportSubject(row.report);
  const [player] =
    subjectId && (row.table || row.report.targetType !== 'player')
      ? await db
          .select({
            id: reported.id,
            username: reported.username,
            status: reported.status,
            seat: registrations.status,
          })
          .from(reported)
          .leftJoin(
            registrations,
            and(
              eq(registrations.playerId, reported.id),
              eq(registrations.tableId, row.table?.id ?? sql`null`),
            ),
          )
          .where(eq(reported.id, subjectId))
      : [];

  // Who a ban from this report would hit: the reported player. A table report bans no one from
  // here: its GM is banned from their own page, where the reports against their tables add up. The
  // whole row goes to the policy, which alone reads the role.
  const [subjectProfile] = player
    ? await db.select().from(profiles).where(eq(profiles.id, player.id))
    : [];
  const open = (OPEN_REPORT_STATUSES as readonly string[]).includes(row.report.status);
  // Every report of the bug: this one first, then the ones grouped under it.
  const bugReports =
    row.report.targetType === 'bug'
      ? await db
          .select({
            id: reports.id,
            details: reports.details,
            bugContext: reports.bugContext,
            createdAt: reports.createdAt,
            reporter: { id: reporter.id, username: reporter.username },
          })
          .from(reports)
          .innerJoin(reporter, eq(reporter.id, reports.reporterId))
          .where(or(eq(reports.id, id), eq(reports.duplicateOf, id)))
          .orderBy(asc(isNotNull(reports.duplicateOf)), asc(reports.createdAt), asc(reports.id))
      : [];
  return {
    ...row,
    bugReports,
    player: player ?? null,
    crowdfunding: campaign ?? null,
    partner: partner ? { ...partner, links: partnerLinkRows } : null,
    place: place ? { ...place, kind: place.kind as PlaceKind } : null,
    can: {
      review: row.report.status === 'open',
      close: open,
      closeTable: open && row.report.targetType === 'table' && row.table?.status === 'active',
      removeCrowdfunding: open && !!campaign && !campaign.removedAt,
      removePartner: open && !!partner && !partner.removedAt,
      removePlace: open && !!place && !place.removedAt,
      restorePlace: open && !!place && !!place.hiddenAt && !place.removedAt,
      ban:
        open &&
        !!subjectProfile &&
        subjectProfile.status === 'active' &&
        can(actor, 'account:ban', subjectProfile),
    },
  };
}

export type ReportDetail = NonNullable<Awaited<ReturnType<typeof reportDetail>>>;

async function reportForDecision(db: AnyDb, id: string) {
  const [report] = await db
    .select({
      id: reports.id,
      status: reports.status,
      reporterId: reports.reporterId,
      targetType: reports.targetType,
      targetId: reports.targetId,
      tableId: reports.tableId,
      subjectId: reports.subjectId,
    })
    .from(reports)
    .where(eq(reports.id, id));
  if (!report) throw new Invalid('id', 'not_found');
  return report;
}

const closureOf = (report: Awaited<ReturnType<typeof reportForDecision>>) => ({
  reportId: report.id,
  reporterId: report.reporterId,
  ...(report.targetType === 'bug' ? { bug: true as const } : {}),
});

/** An admin takes a report up: it stays waiting, marked as being looked at. */
export async function startReview(db: AnyDb, actor: Actor | null, id: string) {
  authorize(actor, 'moderation:manage');
  return db.transaction(async (tx) => {
    const t = tx as unknown as AnyDb;
    const report = await reportForDecision(t, id);
    const moved = await applyTransition(t, {
      table: reports,
      status: reports.status,
      // A bug grouped meanwhile is answered with its group.
      where: and(eq(reports.id, id), isNull(reports.duplicateOf)),
      machine: reportMachine,
      from: 'open',
      event: 'REVIEW',
      record: {
        type: 'ReportReviewing',
        actorId: actor!.id,
        payload: closureOf(report),
      },
    });
    // Someone else took it up or closed it since it was read.
    if (!moved) throw new Invalid('id', 'not_open');
    return moved.eventId!;
  });
}

/** Writes the outcome on a report that is still waiting, and its event. Inside a transaction. */
async function settle(
  t: AnyDb,
  actor: Actor,
  report: Awaited<ReturnType<typeof reportForDecision>>,
  outcome: 'resolved' | 'dismissed',
  note: string,
  now: Date,
  /** The bug this one is grouped under, when it closes with it; on its own it is refused. */
  group: string | null = null,
) {
  const moved = await applyTransition(t, {
    table: reports,
    status: reports.status,
    where: and(
      eq(reports.id, report.id),
      group ? eq(reports.duplicateOf, group) : isNull(reports.duplicateOf),
    ),
    machine: reportMachine,
    from: OPEN_REPORT_STATUSES,
    event: outcome === 'resolved' ? 'RESOLVE' : 'DISMISS',
    set: { resolvedBy: actor.id, resolutionNote: note || null, resolvedAt: now },
    record: {
      type: outcome === 'resolved' ? 'ReportResolved' : 'ReportDismissed',
      actorId: actor.id,
      payload: closureOf(report),
    },
  });
  // Closed already, now or by another admin since it was read.
  if (!moved) throw new Invalid('id', 'closed');
  return moved.eventId!;
}

/**
 * An admin closes a report without acting on it here: accepted (`resolved`) or dismissed, with an
 * optional note for the other admins. A bug takes the reports grouped under it along, so everyone who
 * reported it is told.
 */
export async function closeReport(
  db: AnyDb,
  actor: Actor | null,
  id: string,
  outcome: 'resolved' | 'dismissed',
  note: string,
  { now = new Date() }: { now?: Date } = {},
): Promise<string[]> {
  authorize(actor, 'moderation:manage');
  return db.transaction(async (tx) => {
    const t = tx as unknown as AnyDb;
    // Settling locks this report first, so a grouping made meanwhile is either seen here or refused.
    const eventIds = [await settle(t, actor!, await reportForDecision(t, id), outcome, note, now)];
    const grouped = await t
      .select({ id: reports.id })
      .from(reports)
      .where(and(eq(reports.duplicateOf, id), inArray(reports.status, [...OPEN_REPORT_STATUSES])))
      .for('update');
    for (const duplicate of grouped)
      eventIds.push(
        await settle(t, actor!, await reportForDecision(t, duplicate.id), outcome, note, now, id),
      );
    return eventIds;
  });
}

/**
 * Groups bug reports about the same problem under the oldest of them, with whatever was already
 * grouped under any. Only waiting bugs: a closed one has told its reporter already.
 */
export async function groupBugs(db: AnyDb, actor: Actor | null, ids: string[]) {
  authorize(actor, 'moderation:manage');
  return db.transaction(async (tx) => {
    const rows = await tx
      .select({ id: reports.id, createdAt: reports.createdAt, duplicateOf: reports.duplicateOf })
      .from(reports)
      .where(
        and(
          inArray(reports.id, ids),
          eq(reports.targetType, 'bug'),
          inArray(reports.status, [...OPEN_REPORT_STATUSES]),
        ),
      )
      .orderBy(asc(reports.id))
      .for('update');
    // One was closed, or grouped by another admin, since the list was read.
    if (rows.length !== ids.length || rows.some((row) => row.duplicateOf))
      throw new Invalid('ids', 'not_open');
    const [first, ...others] = rows.sort((a, b) => +a.createdAt - +b.createdAt);
    const moved = others.map((row) => row.id);
    await tx
      .update(reports)
      .set({ duplicateOf: first.id })
      .where(or(inArray(reports.id, moved), inArray(reports.duplicateOf, moved)));
    return recordEvent(tx as unknown as AnyDb, {
      type: 'BugsGrouped',
      actorId: actor!.id,
      payload: { reportId: first.id, groupedIds: moved, bug: true },
    });
  });
}

/** Takes one report out of its group, back to the list as a bug of its own. */
export async function ungroupBug(db: AnyDb, actor: Actor | null, id: string) {
  authorize(actor, 'moderation:manage');
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select({ groupId: reports.duplicateOf })
      .from(reports)
      .where(and(eq(reports.id, id), inArray(reports.status, [...OPEN_REPORT_STATUSES])))
      .for('update');
    if (!row?.groupId) throw new Invalid('id', 'not_open');
    await tx.update(reports).set({ duplicateOf: null }).where(eq(reports.id, id));
    return recordEvent(tx as unknown as AnyDb, {
      type: 'BugUngrouped',
      actorId: actor!.id,
      payload: { reportId: id, groupId: row.groupId, bug: true },
    });
  });
}

/**
 * Closes the table a report is about and accepts the report. The table is disabled (its players
 * get the usual cancellation through `TableDisabled`), and the justification stays on it for its GM
 * with the table; `TableClosedByModeration` tells them in the bell.
 */
export async function closeReportedTable(
  db: AnyDb,
  actor: Actor | null,
  id: string,
  note: string,
  { now = new Date() }: { now?: Date } = {},
): Promise<string[]> {
  authorize(actor, 'moderation:manage');
  return db.transaction(async (tx) => {
    const t = tx as unknown as AnyDb;
    const report = await reportForDecision(t, id);
    if (report.targetType !== 'table' || !report.tableId) throw new Invalid('id', 'not_found');
    const [table] = await t
      .select()
      .from(gameTables)
      .where(eq(gameTables.id, report.tableId))
      .for('update');
    if (table.status !== 'active') throw new Invalid('id', 'closed');

    const accepted = await settle(t, actor!, report, 'resolved', note, now);
    await applyTransition(t, {
      table: gameTables,
      status: gameTables.status,
      where: eq(gameTables.id, table.id),
      machine: tableLifecycle,
      from: 'active',
      event: 'DISABLE',
      set: { icalSequence: table.icalSequence + 1, moderatedAt: now, moderationNote: note },
    });
    await syncTableSessions(t, [table.id]);
    const facts = { tableId: table.id, slug: table.slug, title: table.title };
    return [
      accepted,
      ...(await cancelPendingInvitations(
        t,
        eq(playerInvitations.tableId, table.id),
        'moderation',
        now,
        actor!.id,
      )),
      await recordEvent(t, { type: 'TableDisabled', actorId: actor!.id, payload: facts }),
      await recordEvent(t, {
        type: 'TableClosedByModeration',
        actorId: actor!.id,
        payload: { ...facts, reportId: report.id },
      }),
    ];
  });
}

/**
 * Closes an active table from the admin's tables list, with no report behind it: the same effect as
 * closing a reported one (disabled, the players cancelled, the justification kept for its GM and the
 * GM told in the bell). Returns the events to dispatch.
 */
export async function closeTableByAdmin(
  db: AnyDb,
  actor: Actor | null,
  tableId: string,
  note: string,
  { now = new Date() }: { now?: Date } = {},
): Promise<string[]> {
  authorize(actor, 'moderation:manage');
  return db.transaction(async (tx) => {
    const t = tx as unknown as AnyDb;
    const [table] = await t
      .select()
      .from(gameTables)
      .where(eq(gameTables.id, tableId))
      .for('update');
    if (!table) throw new Invalid('tableId', 'not_found');
    if (table.status !== 'active') throw new Invalid('tableId', 'closed');
    await applyTransition(t, {
      table: gameTables,
      status: gameTables.status,
      where: eq(gameTables.id, table.id),
      machine: tableLifecycle,
      from: 'active',
      event: 'DISABLE',
      set: { icalSequence: table.icalSequence + 1, moderatedAt: now, moderationNote: note },
    });
    await syncTableSessions(t, [table.id]);
    const facts = { tableId: table.id, slug: table.slug, title: table.title };
    return [
      ...(await cancelPendingInvitations(
        t,
        eq(playerInvitations.tableId, table.id),
        'moderation',
        now,
        actor!.id,
      )),
      await recordEvent(t, { type: 'TableDisabled', actorId: actor!.id, payload: facts }),
      await recordEvent(t, {
        type: 'TableClosedByModeration',
        actorId: actor!.id,
        payload: { ...facts, reportId: null },
      }),
    ];
  });
}

/**
 * Bans an account until `until` (null: for good), with the reason it is told by e-mail. It is signed
 * out and cannot sign in, open a table or join one; the tables it runs that are still open are
 * disabled (`TableDisabled` cancels the invites) and it leaves the tables it plays at
 * (`PlayerLeft`, so their GMs see the seat free up). Returns the events to dispatch. A profile that
 * is already banned is refused: revoke first to change a ban.
 */
export async function banAccount(
  db: AnyDb,
  actor: Actor | null,
  profileId: string,
  {
    until,
    reason,
    reportId = null,
    now = new Date(),
  }: {
    until: Date | null;
    reason: string;
    reportId?: string | null;
    now?: Date;
  },
): Promise<string[]> {
  return db.transaction(async (tx) => {
    const t = tx as unknown as AnyDb;
    const [target] = await t
      .select()
      .from(profiles)
      .where(eq(profiles.id, profileId))
      .for('no key update');
    if (!target) throw new NotFound('no such profile');
    authorize(actor, 'account:ban', target);
    if (target.status !== 'active') throw new Invalid('profileId', 'banned');
    // Stabilize the owned family before discovering and locking the bulk table set.
    await lockTableSchedule(t, profileId);
    await lockInvitationTablesForProfile(t, profileId);

    await t
      .update(profiles)
      // A ban with an end date suspends; one without bans for good.
      .set({
        status: until ? 'suspended' : 'banned',
        bannedAt: now,
        bannedUntil: until,
        banReason: reason,
      })
      .where(and(eq(profiles.id, profileId), eq(profiles.status, 'active')));
    const eventIds: string[] = await cancelPendingInvitations(
      t,
      or(eq(playerInvitations.playerId, profileId), eq(playerInvitations.gmId, profileId))!,
      'account_suspended',
      now,
      actor!.id,
    );

    const candidates = await t
      .select({
        id: gameTables.id,
        slug: gameTables.slug,
        title: gameTables.title,
        icalSequence: gameTables.icalSequence,
      })
      .from(gameTables)
      .where(and(eq(gameTables.gmId, profileId), eq(gameTables.status, 'active')));
    const open = (
      await lockTableRows(
        t,
        candidates.map(({ id }) => id),
      )
    ).filter(({ status }) => status === 'active');
    for (const table of open) {
      await applyTransition(t, {
        table: gameTables,
        status: gameTables.status,
        where: eq(gameTables.id, table.id),
        machine: tableLifecycle,
        from: 'active',
        event: 'DISABLE',
        set: { icalSequence: table.icalSequence + 1 },
      });
      await syncTableSessions(t, [table.id]);
      eventIds.push(
        await recordEvent(t, {
          type: 'TableDisabled',
          actorId: actor!.id,
          payload: { tableId: table.id, slug: table.slug, title: table.title },
        }),
      );
    }

    const seats = await t
      .select({ tableId: registrations.tableId, slug: gameTables.slug })
      .from(registrations)
      .innerJoin(gameTables, eq(gameTables.id, registrations.tableId))
      .where(eq(registrations.playerId, profileId));
    for (const seat of seats) {
      eventIds.push(...(await releaseSessionSeats(t, actor!.id, seat.tableId, profileId)));
      await t
        .delete(registrations)
        .where(and(eq(registrations.tableId, seat.tableId), eq(registrations.playerId, profileId)));
      await removeTableMember(t, seat.tableId, profileId);
      eventIds.push(
        await recordEvent(t, {
          type: 'PlayerLeft',
          actorId: actor!.id,
          payload: { tableId: seat.tableId, slug: seat.slug, playerId: profileId, reason: 'left' },
        }),
      );
    }

    if (reportId) {
      const report = await reportForDecision(t, reportId);
      if (reportSubject(report) !== profileId) throw new Invalid('id', 'not_found');
      eventIds.push(await settle(t, actor!, report, 'resolved', reason, now));
    }
    eventIds.push(
      await recordEvent(t, {
        type: 'AccountBanned',
        actorId: actor!.id,
        payload: { profileId, until: until?.toISOString() ?? null, reportId },
      }),
    );
    return eventIds;
  });
}

/** Revokes a ban. The tables and seats it took stay gone: the person starts again. */
export async function revokeBan(
  db: AnyDb,
  actor: Actor | null,
  profileId: string,
): Promise<string[]> {
  return db.transaction(async (tx) => {
    const t = tx as unknown as AnyDb;
    const [target] = await t
      .select()
      .from(profiles)
      .where(eq(profiles.id, profileId))
      .for('update');
    if (!target) throw new NotFound('no such profile');
    authorize(actor, 'account:ban', target);
    // A closed account cannot come back (an old closed row is suspended with no ban on it).
    if (target.status === 'active' || target.status === 'closed' || !target.bannedAt) return [];

    await t
      .update(profiles)
      .set({ status: 'active', bannedAt: null, bannedUntil: null, banReason: null })
      .where(and(eq(profiles.id, profileId), eq(profiles.status, target.status)));
    return [
      await recordEvent(t, {
        type: 'AccountReinstated',
        actorId: actor!.id,
        payload: { profileId },
      }),
    ];
  });
}

/**
 * What the user's admin page needs to moderate them: whether this admin may ban or revoke, the
 * ban if there is one, and how many reports against the tables they run were accepted (the case for
 * a platform ban, which the admin decides).
 */
export async function moderationOf(db: AnyDb, actor: Actor | null, profileId: string) {
  authorize(actor, 'moderation:manage');
  const [target] = await db.select().from(profiles).where(eq(profiles.id, profileId));
  if (!target) return null;
  const [{ accepted }] = await db
    .select({ accepted: count() })
    .from(reports)
    .innerJoin(gameTables, eq(gameTables.id, reports.tableId))
    .where(
      and(
        eq(reports.targetType, 'table'),
        eq(reports.status, 'resolved'),
        eq(gameTables.gmId, profileId),
      ),
    );
  return {
    canModerate: can(actor, 'account:ban', target) && target.username !== null,
    ban: target.bannedAt
      ? { at: target.bannedAt, until: target.bannedUntil, reason: target.banReason ?? '' }
      : null,
    acceptedTableReports: accepted,
  };
}

/** Events that are an admin's decision whoever the table belongs to. */
export const AUDIT_EVENT_TYPES = [
  'ReportReviewing',
  'ReportResolved',
  'ReportDismissed',
  'BugsGrouped',
  'BugUngrouped',
  'AccountBanned',
  'AccountReinstated',
  'AccountBanLifted',
  'BadgeGranted',
  'BadgeRevoked',
  'BadgeRuleChanged',
  'TableClosedByModeration',
  'CatalogEntryCreated',
  'CatalogEntryApproved',
  'CatalogEntryRejected',
  'CatalogEntryRenamed',
  'CatalogEntryMerged',
  'CatalogEntryDisabled',
  'SystemAnnouncementSent',
  'EventForced',
  // A GM's edits, so a dispute over what a table said can be checked. Private fields say only
  // that they changed (see `TableChange`).
  'TableUpdated',
  'TableEdited',
] as const satisfies readonly EventType[];

/** The events each kind of decision is made of; `all` is every decision the log keeps. */
const AUDIT_KIND_TYPES: Record<Exclude<AuditKind, 'all'>, readonly EventType[]> = {
  reports: ['ReportReviewing', 'ReportResolved', 'ReportDismissed', 'BugsGrouped', 'BugUngrouped'],
  accounts: [
    'AccountBanned',
    'AccountReinstated',
    'AccountBanLifted',
    'PlayerLeft',
    'BadgeGranted',
    'BadgeRevoked',
  ],
  tables: ['TableClosedByModeration', 'TableDisabled', 'TableUpdated', 'TableEdited'],
  catalog: [
    'CatalogEntryCreated',
    'CatalogEntryApproved',
    'CatalogEntryRejected',
    'CatalogEntryRenamed',
    'CatalogEntryMerged',
    'CatalogEntryDisabled',
    'BadgeRuleChanged',
  ],
  announcements: ['SystemAnnouncementSent'],
  // Who opened which section. Not a decision, so only under its own kind and never in `all`.
  access: ['AdminAreaEntered'],
};

/**
 * The audit log: every admin decision, newest first, with who made it. A table disabled or a player
 * removed counts when someone other than the table's GM did it (an admin, or a suspension). Events
 * are pruned after their retention, so this covers that window. `null` past the last page. The
 * decisions can be narrowed to a kind and to what an admin typed: who decided, the table or the name.
 */
export async function auditLog(db: AnyDb, actor: Actor | null, params: URLSearchParams) {
  authorize(actor, 'moderation:manage');
  const filters = auditFilters(params);
  const byOther = and(
    isNotNull(events.actorId),
    ne(events.actorId, gameTables.gmId),
    or(
      eq(events.type, 'TableDisabled'),
      and(eq(events.type, 'PlayerLeft'), sql`${events.payload}->>'reason' = 'removed'`),
    ),
  );
  const tableOf = sql`(${events.payload}->>'tableId')::uuid`;
  const actorProfile = alias(profiles, 'actor');
  const search = filters.query.replace(/^@/, '').replace(/[\\%_]/g, '\\$&');
  const kinds = filters.kind === 'all' ? null : AUDIT_KIND_TYPES[filters.kind];
  const where = and(
    filters.kind === 'access'
      ? undefined
      : or(inArray(events.type, [...AUDIT_EVENT_TYPES]), byOther),
    kinds ? inArray(events.type, [...kinds]) : undefined,
    search
      ? or(
          ilike(actorProfile.username, `%${search}%`),
          ilike(gameTables.title, `%${search}%`),
          sql`${events.payload}->>'name' ilike ${`%${search}%`}`,
          sql`${events.payload}->>'title' ilike ${`%${search}%`}`,
        )
      : undefined,
  );

  const [{ total }] = await db
    .select({ total: count() })
    .from(events)
    .leftJoin(gameTables, eq(gameTables.id, tableOf))
    .leftJoin(actorProfile, eq(actorProfile.id, events.actorId))
    .where(where);
  const pages = Math.max(1, Math.ceil(total / filters.pageSize));
  if (filters.page > pages) return null;

  const rows = await db
    .select({
      id: events.id,
      type: events.type,
      payload: events.payload,
      at: events.createdAt,
      by: actorProfile.username,
      table: gameTables.title,
    })
    .from(events)
    .leftJoin(gameTables, eq(gameTables.id, tableOf))
    .leftJoin(actorProfile, eq(actorProfile.id, events.actorId))
    .where(where)
    .orderBy(desc(events.createdAt), desc(events.id))
    .limit(filters.pageSize)
    .offset((filters.page - 1) * filters.pageSize);

  // Name the profiles the payloads point at (the suspended account, the removed player).
  const ids = [
    ...new Set(
      rows.flatMap((row) => {
        const payload = row.payload as Record<string, unknown>;
        return [payload.profileId, payload.playerId].filter(
          (value): value is string => typeof value === 'string',
        );
      }),
    ),
  ];
  const names = new Map(
    ids.length
      ? (
          await db
            .select({ id: profiles.id, username: profiles.username })
            .from(profiles)
            .where(inArray(profiles.id, ids))
        ).map((profile) => [profile.id, profile.username])
      : [],
  );

  return {
    rows: rows.map(({ payload, ...row }) => {
      const facts = payload as Record<string, unknown>;
      const subjectId = (facts.profileId ?? facts.playerId) as string | undefined;
      return {
        ...row,
        type: row.type as EventType,
        subject: subjectId ? (names.get(subjectId) ?? null) : null,
        name: typeof facts.name === 'string' ? facts.name : null,
        title: typeof facts.title === 'string' ? facts.title : null,
        reportId: typeof facts.reportId === 'string' ? facts.reportId : null,
        bug: facts.bug === true,
        eventType: typeof facts.eventType === 'string' ? facts.eventType : null,
        section: typeof facts.section === 'string' ? facts.section : null,
        badgeId: typeof facts.badgeId === 'string' ? facts.badgeId : null,
        reason: row.type === 'BadgeRuleChanged' ? String(facts.reason ?? '') : null,
        badgeRule:
          row.type === 'BadgeRuleChanged' && facts.before && facts.after
            ? { before: facts.before as BadgeRuleFact, after: facts.after as BadgeRuleFact }
            : null,
        // A table edit says what it changed; private fields were stored only as changed.
        changes:
          (row.type === 'TableUpdated' || row.type === 'TableEdited') && facts.changes
            ? (facts.changes as Changes)
            : null,
      };
    }),
    total,
    pages,
    ...filters,
  };
}

export type AuditLog = NonNullable<Awaited<ReturnType<typeof auditLog>>>;
