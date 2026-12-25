import type { EventType } from '@mesaaberta/contracts';
import {
  and,
  count,
  countDistinct,
  desc,
  eq,
  exists,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  ne,
  notExists,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { unionAll } from 'drizzle-orm/pg-core';
import { TABLE_DOWN_STATUSES } from '@mesaaberta/db/table-status';
import type { AnyDb } from '../db/client';
import {
  crowdfundings,
  events,
  gameTables,
  partners,
  placeFeatures,
  platforms,
  profiles,
  ratings,
  registrations,
  reports,
  systems,
  tableSessionAttendance,
  tableSessions,
  tableSessionSignups,
  tags,
} from '../db/schema';
import { gmRatings } from '../ratings/service';

/** What a rule can ask about one person. Each answer is worked out once, when first asked. */
export type BadgeStats = {
  /**
   * The person and the database the rule reads, for a rule that asks something the questions below
   * do not, such as an extension's badge reading its own tables.
   */
  readonly person: { readonly db: AnyDb; readonly profileId: string };
  /** Sessions held that the person played (`playsOf`). */
  sessionsPlayed(): Promise<number>;
  /** How many different systems those sessions used. */
  systemsPlayed(): Promise<number>;
  /** Sessions held that the person ran for at least one player. */
  sessionsRun(): Promise<number>;
  /** In-person sessions the person ran or played, counted like the two above. */
  inPersonSessions(): Promise<number>;
  ratingsGiven(): Promise<number>;
  /** Whether a partner the person submitted is on the page. */
  hasApprovedPartner(): Promise<boolean>;
  /** Whether the person is among the first `FIRST_MEMBERS` to finish signing up, by signup date. */
  joinedEarly(): Promise<boolean>;
  /** One-shots played, counted like `sessionsPlayed`. */
  oneShotsPlayed(): Promise<number>;
  /** The GM's score and how many ratings it rests on (`gmRatings`). */
  gmRating(): Promise<{ score: number | null; count: number }>;
  /** Tables the person ran a session of, with every seat taken by a confirmed player. */
  fullTablesRun(): Promise<number>;
  /** How many different systems the sessions the person ran used. */
  systemsRun(): Promise<number>;
  /** Different people who played a session the person ran. */
  playersWelcomed(): Promise<number>;
  /** The person's reports that an admin accepted (resolved, not dismissed). */
  reportsUpheld(): Promise<number>;
  /** Crowdfunding campaigns the person added that are still up. */
  campaignsAdded(): Promise<number>;
  /** Platforms, tags and systems the person suggested that an admin approved. */
  catalogApproved(): Promise<number>;
  /**
   * The person's latest tables as GM that went ahead, in a row: counted back from the newest
   * finished one until a table that did not happen or was cancelled.
   */
  tablesKeptInARow(): Promise<number>;
  /**
   * Whether the last `RELIABLE_MONTHS` hold anything against the person as a player: a no-show
   * report an admin accepted, or a GM removing them from a table.
   */
  recentlyUnreliable(): Promise<boolean>;
  /** The latest of those, or null when nothing stands against the person. */
  unreliableSince(): Promise<{ reason: 'no_show' | 'removed'; at: Date } | null>;
};

/** How many members the "100!" badge (once "Primeira centena") goes to. */
export const FIRST_MEMBERS = 100;

export type BadgeDefinition = {
  /** Stable and unique: it is stored in `user_badges`. Lowercase words joined by hyphens. */
  id: string;
  /** Badges of one ladder (5, 25, 100 sessions) share it; the higher tier comes later. */
  ladder?: string;
  tier?: number;
  /** The events after which the rule is worth checking. */
  triggers: readonly EventType[];
  /** How far along the person is, in the unit of `goal` (sessions, systems, 0 or 1 ...). */
  measure(stats: BadgeStats): Promise<number>;
  /** The badge is earned once `measure` reaches this. */
  goal: number;
  /** Not something to work toward: it is left out of the owner's progress list. */
  unlisted?: boolean;
};

/** Whether the person has earned the badge. */
export const meets = async (rule: BadgeDefinition, stats: BadgeStats): Promise<boolean> =>
  (await rule.measure(stats)) >= rule.goal;

const memo = <T>(load: () => Promise<T>): (() => Promise<T>) => {
  let pending: Promise<T> | undefined;
  return () => (pending ??= load());
};

/**
 * Sessions are on record from here on. A table opened earlier and concluded with none held may have
 * been played before that; a later one with none held never was.
 */
const SESSIONS_TRACKED_SINCE = new Date('2026-11-04T00:00:00Z');
const playedUntracked = and(
  isNull(tableSessions.id),
  eq(gameTables.status, 'concluded'),
  lt(gameTables.createdAt, SESSIONS_TRACKED_SINCE),
);

const heldSession = and(eq(tableSessions.tableId, gameTables.id), eq(tableSessions.status, 'held'));

const going = (db: AnyDb, who?: SQL) =>
  db
    .select({ one: sql`1` })
    .from(tableSessionSignups)
    .where(
      and(
        eq(tableSessionSignups.sessionId, tableSessions.id),
        eq(tableSessionSignups.status, 'going'),
        who,
      ),
    );

/**
 * Who played which session, one row each, at the tables `where` picks:
 * - whoever its attendance says was there, even if they left the table since;
 * - for a session closed before every one recorded its attendance, whoever had the seat by then,
 *   and at a Campanha aberta with sign-ups only who was going. `registrations.attended` is about
 *   the whole table, so it only speaks for a session where that is the same thing, a one-shot;
 * - a table concluded before sessions were tracked counts as one.
 *
 * shortcut: `registrations.createdAt` is when the seat was asked for, so someone approved after a
 * session with no attendance on record (an older one, or one with an empty table) still gets it;
 * store when the seat was given if that ever matters.
 */
function playsOf(db: AnyDb, where: { playerId: string } | { gmId: string }) {
  const by = (playerId: typeof registrations.playerId | typeof tableSessionAttendance.playerId) =>
    'playerId' in where ? eq(playerId, where.playerId) : eq(gameTables.gmId, where.gmId);
  const notAbsent = sql`${registrations.attended} is distinct from false`;
  // Null for a table with no session on record.
  const sessionId = sql<string | null>`${tableSessions.id}`.as('session_id');
  const recorded = db
    .select({
      tableId: tableSessions.tableId,
      sessionId,
      playerId: tableSessionAttendance.playerId,
    })
    .from(tableSessionAttendance)
    .innerJoin(tableSessions, eq(tableSessions.id, tableSessionAttendance.sessionId))
    .innerJoin(gameTables, heldSession)
    .where(and(by(tableSessionAttendance.playerId), eq(tableSessionAttendance.attended, true)));
  const seated = db
    .select({
      tableId: registrations.tableId,
      sessionId,
      playerId: registrations.playerId,
    })
    .from(registrations)
    .innerJoin(gameTables, eq(gameTables.id, registrations.tableId))
    .leftJoin(tableSessions, heldSession)
    .where(
      and(
        by(registrations.playerId),
        eq(registrations.status, 'confirmed'),
        or(
          and(playedUntracked, notAbsent),
          and(
            isNotNull(tableSessions.id),
            notExists(
              db
                .select({ one: sql`1` })
                .from(tableSessionAttendance)
                .where(eq(tableSessionAttendance.sessionId, tableSessions.id)),
            ),
            or(
              and(eq(gameTables.kind, 'one_shot'), notAbsent),
              and(
                ne(gameTables.kind, 'one_shot'),
                lte(registrations.createdAt, tableSessions.startsAt),
                or(
                  ne(gameTables.kind, 'open'),
                  exists(going(db, eq(tableSessionSignups.playerId, registrations.playerId))),
                  notExists(going(db)),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  return unionAll(recorded, seated).as('plays');
}

const inPerson = sql<number>`count(*) filter (where ${gameTables.modality} = 'in_person')`.mapWith(
  Number,
);

export function statsFor(db: AnyDb, profileId: string): BadgeStats {
  const played = memo(async () => {
    const plays = playsOf(db, { playerId: profileId });
    const [row] = await db
      .select({
        total: count(),
        systems: countDistinct(gameTables.systemId),
        inPerson,
        oneShots: sql<number>`count(*) filter (where ${gameTables.kind} = 'one_shot')`.mapWith(
          Number,
        ),
      })
      .from(plays)
      .innerJoin(gameTables, eq(gameTables.id, plays.tableId));
    return row;
  });
  // A session nobody played does not count: the sweeper holds a campaign without players too.
  const ran = memo(async () => {
    const plays = playsOf(db, { gmId: profileId });
    const [row] = await db
      .select({
        total: count(),
        systems: countDistinct(gameTables.systemId),
        inPerson,
        full: sql<number>`count(distinct ${gameTables.id}) filter (where ${gameTables.capacity} <= (
          select count(*) from ${registrations}
          where ${registrations.tableId} = ${gameTables.id} and ${registrations.status} = 'confirmed'
        ))`.mapWith(Number),
      })
      .from(gameTables)
      .leftJoin(tableSessions, heldSession)
      .where(
        and(
          eq(gameTables.gmId, profileId),
          or(
            playedUntracked,
            inArray(tableSessions.id, db.select({ id: plays.sessionId }).from(plays)),
          ),
        ),
      );
    return row;
  });
  const unreliableSince = memo(async () => {
    const since = new Date(Date.now() - RELIABLE_MS);
    const [noShow] = await db
      .select({ at: reports.createdAt })
      .from(reports)
      .where(
        and(
          eq(reports.targetType, 'player'),
          eq(reports.targetId, profileId),
          eq(reports.reason, 'no_show'),
          eq(reports.status, 'resolved'),
          gte(reports.createdAt, since),
        ),
      )
      .orderBy(desc(reports.createdAt))
      .limit(1);
    const [removed] = await db
      .select({ at: events.createdAt })
      .from(events)
      .where(
        and(
          eq(events.type, 'PlayerLeft'),
          sql`${events.payload}->>'playerId' = ${profileId}`,
          sql`${events.payload}->>'reason' = 'removed'`,
          gte(events.createdAt, since),
        ),
      )
      .orderBy(desc(events.createdAt))
      .limit(1);
    if (noShow && !(removed && removed.at > noShow.at))
      return { reason: 'no_show' as const, at: noShow.at };
    return removed ? { reason: 'removed' as const, at: removed.at } : null;
  });
  return {
    person: { db, profileId },
    sessionsPlayed: async () => (await played()).total,
    systemsPlayed: async () => (await played()).systems,
    oneShotsPlayed: async () => (await played()).oneShots,
    sessionsRun: async () => (await ran()).total,
    systemsRun: async () => (await ran()).systems,
    fullTablesRun: async () => (await ran()).full,
    inPersonSessions: async () => (await played()).inPerson + (await ran()).inPerson,
    playersWelcomed: memo(async () => {
      const plays = playsOf(db, { gmId: profileId });
      const [row] = await db
        .select({ total: countDistinct(plays.playerId) })
        .from(plays)
        .where(ne(plays.playerId, profileId));
      return row.total;
    }),
    ratingsGiven: memo(async () => {
      const [row] = await db
        .select({ total: count() })
        .from(ratings)
        .where(eq(ratings.playerId, profileId));
      return row.total;
    }),
    joinedEarly: memo(async () => {
      const [me] = await db
        .select({ createdAt: profiles.createdAt, username: profiles.username })
        .from(profiles)
        .where(eq(profiles.id, profileId));
      if (!me?.username) return false;
      // Whoever finished signing up before this person, the earlier id first on the same instant.
      const [before] = await db
        .select({ total: count() })
        .from(profiles)
        .where(
          and(
            isNotNull(profiles.username),
            or(
              lt(profiles.createdAt, me.createdAt),
              and(eq(profiles.createdAt, me.createdAt), lt(profiles.id, profileId)),
            ),
          ),
        );
      return before.total < FIRST_MEMBERS;
    }),
    gmRating: memo(async () => {
      const rating = (await gmRatings(db, [profileId])).get(profileId);
      return { score: rating?.score ?? null, count: rating?.count ?? 0 };
    }),
    reportsUpheld: memo(async () => {
      const [row] = await db
        .select({ total: count() })
        .from(reports)
        .where(
          and(
            eq(reports.reporterId, profileId),
            eq(reports.status, 'resolved'),
            // Guarding the tables is about people and listings, not the site's own bugs.
            ne(reports.targetType, 'bug'),
          ),
        );
      return row.total;
    }),
    campaignsAdded: memo(async () => {
      const [row] = await db
        .select({ total: count() })
        .from(crowdfundings)
        .where(and(eq(crowdfundings.submitterId, profileId), isNull(crowdfundings.removedAt)));
      return row.total;
    }),
    catalogApproved: memo(async () => {
      const approved = await Promise.all(
        [platforms, tags, systems, placeFeatures].map(async (table) => {
          const [row] = await db
            .select({ total: count() })
            .from(table)
            .where(and(eq(table.suggestedBy, profileId), eq(table.status, 'approved')));
          return row.total;
        }),
      );
      return approved.reduce((sum, total) => sum + total, 0);
    }),
    tablesKeptInARow: memo(async () => {
      // Enough rows to tell a run that reaches the goal; a longer one changes nothing.
      const latest = await db
        .select({ status: gameTables.status })
        .from(gameTables)
        .where(
          and(
            eq(gameTables.gmId, profileId),
            inArray(gameTables.status, ['concluded', 'not_held', ...TABLE_DOWN_STATUSES]),
          ),
        )
        .orderBy(desc(gameTables.startsAt), desc(gameTables.id))
        .limit(KEPT_IN_A_ROW);
      const broken = latest.findIndex((table) => table.status !== 'concluded');
      return broken === -1 ? latest.length : broken;
    }),
    recentlyUnreliable: async () => (await unreliableSince()) !== null,
    unreliableSince,
    hasApprovedPartner: memo(async () => {
      const [row] = await db
        .select({ total: count() })
        .from(partners)
        .where(
          and(
            eq(partners.submitterId, profileId),
            isNotNull(partners.approvedAt),
            isNull(partners.removedAt),
          ),
        );
      return row.total > 0;
    }),
  };
}

const ATTENDANCE: readonly EventType[] = ['TableConcluded', 'TableSessionHeld'];

/** How far back a no-show report keeps the "Presença confiável" away. */
const RELIABLE_MONTHS = 6;
export const RELIABLE_MS = RELIABLE_MONTHS * 30 * 24 * 60 * 60 * 1000;
/** How many tables in a row the "Palavra cumprida" asks. */
const KEPT_IN_A_ROW = 10;
/** The "Mestragem querida": a score of at least this, from at least `BELOVED_RATINGS` ratings. */
export const BELOVED_SCORE = 4.5;
export const BELOVED_RATINGS = 10;

const ladder = (
  name: string,
  goals: readonly number[],
  measure: BadgeDefinition['measure'],
): BadgeDefinition[] =>
  goals.map((goal, index) => ({
    id: `${name}-${index + 1}`,
    ladder: name,
    tier: index + 1,
    triggers: ATTENDANCE,
    goal,
    measure,
  }));

/** Given only by a backfill, to who joined before the feature was released. */
export const PIONEER_BADGE = 'pioneer';

/** Given only by an admin, from the user's admin page: no rule awards them. */
export const MANUAL_BADGES: readonly string[] = ['community-helper'];

/**
 * The badges a rule awards. Manual ones (a grant by an admin) and the Pioneiro (backfill only) are
 * not here, nor the extensions' (`ruleBadges` adds them). Adding one is safe at any time; renaming
 * or removing an id is not.
 */
export const BADGES: readonly BadgeDefinition[] = [
  { id: 'first-table', triggers: ATTENDANCE, goal: 1, measure: (stats) => stats.sessionsPlayed() },
  ...ladder('regular-player', [5, 25, 100], (stats) => stats.sessionsPlayed()),
  {
    id: 'system-explorer',
    triggers: ATTENDANCE,
    goal: 5,
    measure: (stats) => stats.systemsPlayed(),
  },
  {
    id: 'in-person-table',
    triggers: ATTENDANCE,
    goal: 1,
    measure: (stats) => stats.inPersonSessions(),
  },
  {
    id: 'thoughtful-critic',
    triggers: ['RatingSubmitted'],
    goal: 10,
    measure: (stats) => stats.ratingsGiven(),
  },
  { id: 'gm-first', triggers: ATTENDANCE, goal: 1, measure: (stats) => stats.sessionsRun() },
  ...ladder('gm-master', [5, 25, 100], (stats) => stats.sessionsRun()),
  {
    id: 'first-100',
    triggers: ['ProfileUpdated'],
    goal: 1,
    unlisted: true,
    measure: async (stats) => ((await stats.joinedEarly()) ? 1 : 0),
  },
  {
    id: 'partner',
    triggers: ['PartnerApproved'],
    goal: 1,
    measure: async (stats) => ((await stats.hasApprovedPartner()) ? 1 : 0),
  },
  // Phase 2.
  {
    id: 'one-shot-adventurer',
    triggers: ATTENDANCE,
    goal: 10,
    measure: (stats) => stats.oneShotsPlayed(),
  },
  {
    id: 'beloved-gm',
    triggers: ['RatingSubmitted'],
    goal: 1,
    // Not a count to work toward: the score moves both ways, so it is left out of the progress list.
    unlisted: true,
    measure: async (stats) => {
      const { score, count } = await stats.gmRating();
      return score !== null && score >= BELOVED_SCORE && count >= BELOVED_RATINGS ? 1 : 0;
    },
  },
  { id: 'full-table', triggers: ATTENDANCE, goal: 5, measure: (stats) => stats.fullTablesRun() },
  { id: 'wandering-gm', triggers: ATTENDANCE, goal: 3, measure: (stats) => stats.systemsRun() },
  { id: 'open-door', triggers: ATTENDANCE, goal: 25, measure: (stats) => stats.playersWelcomed() },
  {
    id: 'word-kept',
    triggers: ATTENDANCE,
    goal: KEPT_IN_A_ROW,
    measure: (stats) => stats.tablesKeptInARow(),
  },
  {
    id: 'table-guardian',
    triggers: ['ReportResolved'],
    goal: 3,
    measure: (stats) => stats.reportsUpheld(),
  },
  {
    id: 'promoter',
    triggers: ['CrowdfundingAdded'],
    goal: 3,
    measure: (stats) => stats.campaignsAdded(),
  },
  {
    id: 'reliable-player',
    triggers: ATTENDANCE,
    goal: 10,
    // Short of the goal while anything recent stands against the person, whatever they played.
    measure: async (stats) => {
      const sessions = await stats.sessionsPlayed();
      return sessions >= 10 && (await stats.recentlyUnreliable()) ? 9 : sessions;
    },
  },
  {
    id: 'curator',
    triggers: ['CatalogEntryApproved'],
    goal: 1,
    measure: (stats) => stats.catalogApproved(),
  },
];
