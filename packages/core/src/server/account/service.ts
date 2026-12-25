import { and, asc, eq, inArray, isNotNull, or } from 'drizzle-orm';
import { eraseMessagesOf } from '@mesaaberta/core/server/messages/service';
import { eraseMatchesOf } from '@mesaaberta/core/server/matches/service';
import type { AnyDb } from '@mesaaberta/core/server/db/client';
import {
  conversations,
  follows,
  gmInviteBlocks,
  playerInvitations,
  reports,
  gameTables,
  gmScores,
  messages,
  notifications,
  userBadges,
  profileFavoriteSystems,
  profileSocialLinks,
  profiles,
  playerRatings,
  ratings,
  registrations,
  systems,
} from '@mesaaberta/core/server/db/schema';
import {
  cancelPendingInvitations,
  lockInvitationProfiles,
  lockInvitationTablesForProfile,
} from '../invitations/service';
import { lockTableRows, lockTableSchedule } from '../tables/schedule-guard';
import { recordEvent } from '@mesaaberta/core/server/events/outbox';
import { extensions, type Extension } from '../extensions/index';
import { syncTableSessions } from '../tables/sessions';

/**
 * Everything the account holds, for the data portability right (LGPD art. 18, V). Only this
 * person's data: the players at their tables are left out, they are other people's data.
 */
export async function exportAccount(db: AnyDb, userId: string, email: string, now = new Date()) {
  const [profile] = await db
    .select({
      username: profiles.username,
      name: profiles.name,
      ageRange: profiles.ageRange,
      gender: profiles.gender,
      genderOther: profiles.genderOther,
      city: profiles.city,
      timezone: profiles.timezone,
      directMessagesEnabled: profiles.directMessagesEnabled,
      invitationsEnabled: profiles.invitationsEnabled,
      avatarUrl: profiles.avatarUrl,
      avatarPath: profiles.avatarPath,
      bannerPath: profiles.bannerPath,
      bio: profiles.bio,
      tableRole: profiles.tableRole,
      showFavoriteSystems: profiles.showFavoriteSystems,
      followNotifyTables: profiles.followNotifyTables,
      followNotifySeats: profiles.followNotifySeats,
      createdAt: profiles.createdAt,
    })
    .from(profiles)
    .where(eq(profiles.id, userId));

  const [
    socialLinks,
    tablesAsGm,
    seats,
    ratingsGiven,
    notificationsReceived,
    messagesSent,
    badges,
    playerRatingsGiven,
    playerRatingsReceived,
  ] = await Promise.all([
    db
      .select({
        network: profileSocialLinks.network,
        handle: profileSocialLinks.handle,
        url: profileSocialLinks.url,
      })
      .from(profileSocialLinks)
      .where(eq(profileSocialLinks.profileId, userId))
      .orderBy(asc(profileSocialLinks.position)),
    db
      .select({
        slug: gameTables.slug,
        title: gameTables.title,
        system: systems.name,
        kind: gameTables.kind,
        status: gameTables.status,
        description: gameTables.description,
        extraInfo: gameTables.extraInfo,
        welcomeMessage: gameTables.welcomeMessage,
        modality: gameTables.modality,
        locationArea: gameTables.locationArea,
        joinDetails: gameTables.joinDetails,
        capacity: gameTables.capacity,
        joinMode: gameTables.joinMode,
        startsAt: gameTables.startsAt,
        durationMinutes: gameTables.durationMinutes,
        timezone: gameTables.timezone,
        recurrence: gameTables.recurrence,
        until: gameTables.until,
        createdAt: gameTables.createdAt,
      })
      .from(gameTables)
      .innerJoin(systems, eq(gameTables.systemId, systems.id))
      .where(eq(gameTables.gmId, userId))
      .orderBy(asc(gameTables.createdAt)),
    db
      .select({
        table: gameTables.title,
        slug: gameTables.slug,
        status: registrations.status,
        message: registrations.message,
        // What the GM marked after the session: null until then.
        attended: registrations.attended,
        createdAt: registrations.createdAt,
      })
      .from(registrations)
      .innerJoin(gameTables, eq(registrations.tableId, gameTables.id))
      .where(eq(registrations.playerId, userId))
      .orderBy(asc(registrations.createdAt)),
    db
      .select({
        table: gameTables.title,
        slug: gameTables.slug,
        gmScore: ratings.gmScore,
        comment: ratings.comment,
        commentPublic: ratings.commentPublic,
        createdAt: ratings.createdAt,
      })
      .from(ratings)
      .innerJoin(gameTables, eq(ratings.tableId, gameTables.id))
      .where(eq(ratings.playerId, userId))
      .orderBy(asc(ratings.createdAt)),
    db
      .select({
        type: notifications.type,
        category: notifications.category,
        title: notifications.title,
        body: notifications.body,
        link: notifications.link,
        metadata: notifications.metadata,
        readAt: notifications.readAt,
        createdAt: notifications.createdAt,
      })
      .from(notifications)
      .where(eq(notifications.recipientId, userId))
      .orderBy(asc(notifications.createdAt)),
    // What the person wrote. The other people's messages are their data, so they are left out.
    db
      .select({
        kind: conversations.kind,
        table: gameTables.title,
        body: messages.body,
        createdAt: messages.createdAt,
      })
      .from(messages)
      .innerJoin(conversations, eq(conversations.id, messages.conversationId))
      .leftJoin(gameTables, eq(gameTables.id, conversations.tableId))
      .where(eq(messages.senderId, userId))
      .orderBy(asc(messages.createdAt)),
    // Every badge the account has, hidden or revoked too. Who granted one is that admin's data.
    db
      .select({
        badgeId: userBadges.badgeId,
        awardedAt: userBadges.awardedAt,
        hidden: userBadges.hidden,
        revokedAt: userBadges.revokedAt,
        revokeReason: userBadges.revokeReason,
        earnedBy: userBadges.earnedBy,
        grantedByAdmin: isNotNull(userBadges.grantedBy),
      })
      .from(userBadges)
      .where(eq(userBadges.profileId, userId))
      .orderBy(asc(userBadges.awardedAt), asc(userBadges.badgeId)),
    // The players the person rated as a GM, with their own note.
    db
      .select({
        table: gameTables.title,
        slug: gameTables.slug,
        playerId: playerRatings.playerId,
        score: playerRatings.score,
        comment: playerRatings.comment,
        createdAt: playerRatings.createdAt,
      })
      .from(playerRatings)
      .innerJoin(gameTables, eq(playerRatings.tableId, gameTables.id))
      .where(eq(gameTables.gmId, userId))
      .orderBy(asc(playerRatings.createdAt)),
    // What GMs gave the person as a participant. The comment is that GM's own note, so it stays out.
    db
      .select({
        table: gameTables.title,
        slug: gameTables.slug,
        score: playerRatings.score,
        createdAt: playerRatings.createdAt,
      })
      .from(playerRatings)
      .innerJoin(gameTables, eq(playerRatings.tableId, gameTables.id))
      .where(eq(playerRatings.playerId, userId))
      .orderBy(asc(playerRatings.createdAt)),
  ]);

  const [
    invitationsReceived,
    invitationsSent,
    invitationBlocks,
    favoriteSystems,
    following,
    bugReports,
  ] = await Promise.all([
    db
      .select({
        id: playerInvitations.id,
        tableId: playerInvitations.tableId,
        gmId: playerInvitations.gmId,
        status: playerInvitations.status,
        createdAt: playerInvitations.createdAt,
        expiresAt: playerInvitations.expiresAt,
        respondedAt: playerInvitations.respondedAt,
        cancellationReason: playerInvitations.cancellationReason,
      })
      .from(playerInvitations)
      .where(eq(playerInvitations.playerId, userId)),
    db
      .select({
        id: playerInvitations.id,
        tableId: playerInvitations.tableId,
        status: playerInvitations.status,
        createdAt: playerInvitations.createdAt,
        expiresAt: playerInvitations.expiresAt,
      })
      .from(playerInvitations)
      .where(eq(playerInvitations.gmId, userId)),
    db
      .select({ gmId: gmInviteBlocks.gmId, createdAt: gmInviteBlocks.createdAt })
      .from(gmInviteBlocks)
      .where(eq(gmInviteBlocks.playerId, userId)),
    db
      .select({ system: systems.name, createdAt: profileFavoriteSystems.createdAt })
      .from(profileFavoriteSystems)
      .innerJoin(systems, eq(profileFavoriteSystems.systemId, systems.id))
      .where(eq(profileFavoriteSystems.profileId, userId))
      .orderBy(asc(systems.position), asc(systems.name)),
    // Who the person follows, by their public @. Who follows them is those people's data.
    db
      .select({ username: profiles.username, createdAt: follows.createdAt })
      .from(follows)
      .innerJoin(profiles, eq(follows.followeeId, profiles.id))
      .where(eq(follows.followerId, userId))
      .orderBy(asc(follows.createdAt)),
    // The site bugs the person reported, with the page and the browser that went along.
    db
      .select({
        details: reports.details,
        context: reports.bugContext,
        status: reports.status,
        createdAt: reports.createdAt,
      })
      .from(reports)
      .where(and(eq(reports.reporterId, userId), eq(reports.targetType, 'bug')))
      .orderBy(asc(reports.createdAt)),
  ]);
  return {
    invitationsReceived,
    invitationsSent,
    invitationBlocks,
    exportedAt: now.toISOString(),
    account: { id: userId, email },
    profile: profile ?? null,
    socialLinks,
    tablesAsGm,
    seats,
    ratingsGiven,
    notifications: notificationsReceived,
    messagesSent,
    badges,
    playerRatingsGiven,
    playerRatingsReceived,
    favoriteSystems,
    following,
    bugReports,
  };
}

/**
 * The database side of deleting an account, in one transaction: the person's active tables are
 * disabled (each with a `TableDisabled` event, so the players get the calendar cancellation), their
 * seats go, and so do the ratings of the tables they ran, with the cached score, and their score as a
 * participant. The ratings they gave, of GMs and of players, stay, final, and count for those people;
 * only the comments go, with their other texts. A finished
 * table stays as it was. Returns the events to dispatch. Run it before the Auth user is deleted:
 * the cancellation mail looks up the GM's address.
 */
export async function closeAccount(
  db: AnyDb,
  userId: string,
  installed: readonly Extension[] = extensions,
): Promise<{ eventIds: string[] }> {
  const eventIds = await db.transaction(async (tx) => {
    const t = tx as unknown as AnyDb;
    await lockInvitationProfiles(t, [userId]);
    // Stabilize the owned family before discovering and locking the bulk table set.
    await lockTableSchedule(t, userId);
    await lockInvitationTablesForProfile(t, userId);
    const cancelled = await cancelPendingInvitations(
      t,
      or(eq(playerInvitations.playerId, userId), eq(playerInvitations.gmId, userId))!,
      'account_closed',
    );
    const candidates = await t
      .select({
        id: gameTables.id,
        slug: gameTables.slug,
        title: gameTables.title,
        icalSequence: gameTables.icalSequence,
      })
      .from(gameTables)
      .where(and(eq(gameTables.gmId, userId), eq(gameTables.status, 'active')));

    const active = (
      await lockTableRows(
        t,
        candidates.map(({ id }) => id),
      )
    ).filter(({ status }) => status === 'active');
    const ids: string[] = [...cancelled];
    for (const table of active) {
      await t
        .update(gameTables)
        .set({ status: 'disabled', icalSequence: table.icalSequence + 1 })
        .where(eq(gameTables.id, table.id));
      await syncTableSessions(t, [table.id]);
      ids.push(
        await recordEvent(t, {
          type: 'TableDisabled',
          actorId: userId,
          payload: { tableId: table.id, slug: table.slug, title: table.title },
        }),
      );
    }

    await t.delete(registrations).where(eq(registrations.playerId, userId));
    await t
      .delete(ratings)
      .where(
        inArray(
          ratings.tableId,
          t.select({ id: gameTables.id }).from(gameTables).where(eq(gameTables.gmId, userId)),
        ),
      );
    await t.delete(gmScores).where(eq(gmScores.gmId, userId));
    await t.update(ratings).set({ comment: null }).where(eq(ratings.playerId, userId));
    // The other way round: their score as a participant goes; what they gave as a GM stays, final,
    // and counts for those players, without the notes.
    await t.delete(playerRatings).where(eq(playerRatings.playerId, userId));
    await t
      .update(playerRatings)
      .set({ comment: null })
      .where(
        inArray(
          playerRatings.tableId,
          t.select({ id: gameTables.id }).from(gameTables).where(eq(gameTables.gmId, userId)),
        ),
      );
    // Their bug reports keep their place in the queue, without the text, the page or the browser.
    await t
      .update(reports)
      .set({ details: '', bugContext: null })
      .where(and(eq(reports.reporterId, userId), eq(reports.targetType, 'bug')));
    await eraseMessagesOf(t, userId);
    await eraseMatchesOf(t, userId);
    // What extensions keep about the person (a poll's votes): the profile row stays, so no cascade.
    for (const extension of installed) await extension.onAccountClosed?.(t, userId);
    return ids;
  });

  return { eventIds };
}

/**
 * Clears every personal field of a closed account, its links, favorite systems, follows and notifications. The row itself stays, empty, because
 * the disabled tables still point at it; it is closed so nothing can act through it.
 */
export async function anonymiseProfile(db: AnyDb, userId: string) {
  await db.transaction(async (tx) => {
    await lockInvitationProfiles(tx as unknown as AnyDb, [userId]);
    await tx
      .delete(playerInvitations)
      .where(or(eq(playerInvitations.playerId, userId), eq(playerInvitations.gmId, userId)));
    await tx
      .delete(gmInviteBlocks)
      .where(or(eq(gmInviteBlocks.playerId, userId), eq(gmInviteBlocks.gmId, userId)));
    await tx.delete(profileSocialLinks).where(eq(profileSocialLinks.profileId, userId));
    await tx.delete(profileFavoriteSystems).where(eq(profileFavoriteSystems.profileId, userId));
    // Both ways: nobody keeps following an empty account, and it follows nobody.
    await tx
      .delete(follows)
      .where(or(eq(follows.followerId, userId), eq(follows.followeeId, userId)));
    await tx.delete(notifications).where(eq(notifications.recipientId, userId));
    await tx.delete(userBadges).where(eq(userBadges.profileId, userId));
    await tx
      .update(profiles)
      .set({
        username: null,
        name: null,
        ageRange: null,
        gender: null,
        genderOther: null,
        city: null,
        timezone: null,
        avatarUrl: null,
        avatarPath: null,
        bannerPath: null,
        bio: null,
        tableRole: null,
        tableRoleInferred: false,
        status: 'closed',
        invitationsEnabled: false,
      })
      .where(eq(profiles.id, userId));
  });
}

/**
 * Points the profile at a newly uploaded picture, or at none (`null`: back to the provider's).
 * Returns the path it replaced, so the caller can delete that file.
 */
export async function setAvatarPath(
  db: AnyDb,
  userId: string,
  path: string | null,
): Promise<string | null> {
  return db.transaction(async (tx) => {
    const [before] = await tx
      .select({ avatarPath: profiles.avatarPath })
      .from(profiles)
      .where(eq(profiles.id, userId))
      .for('update');
    await tx.update(profiles).set({ avatarPath: path }).where(eq(profiles.id, userId));
    return before?.avatarPath ?? null;
  });
}

/**
 * Points the profile at a newly uploaded cover, or at none. Returns the path it replaced, so the
 * caller can delete that file.
 */
export async function setBannerPath(
  db: AnyDb,
  userId: string,
  path: string | null,
): Promise<string | null> {
  return db.transaction(async (tx) => {
    const [before] = await tx
      .select({ bannerPath: profiles.bannerPath })
      .from(profiles)
      .where(eq(profiles.id, userId))
      .for('update');
    await tx.update(profiles).set({ bannerPath: path }).where(eq(profiles.id, userId));
    return before?.bannerPath ?? null;
  });
}
