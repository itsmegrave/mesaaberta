<script lang="ts">
  import UserLink from '#lib/components/ui/UserLink.svelte';
  import ChangeList from './ChangeList.svelte';
  import { dayLabel, timeLabel } from '#lib/admin/format.js';
  import { atHandle } from '@mesaaberta/core/profile/handle';
  import type { History, HistoryEntry } from '@mesaaberta/core/server/admin/history';
  import { presentationOf } from '#lib/badges/presentation.js';
  import { m } from '#lib/paraglide/messages.js';
  import { getLocale } from '#lib/paraglide/runtime.js';

  /**
   * What happened to a table or a person, newest first: who did it, what, when, and for an edit
   * what changed. The same list on both admin pages; `showTable` names the table on each line, for
   * a person's history, where it is not obvious.
   */
  let {
    history,
    zone,
    showTable = false,
  }: { history: History; zone: string; showTable?: boolean } = $props();

  const locale = getLocale();

  const badgeName = (badgeId: string | null) =>
    badgeId ? (presentationOf(badgeId)?.name() ?? badgeId) : '';

  /** What the person did, without who did it: that is shown in front, as a link. */
  function whatHappened(entry: HistoryEntry) {
    const user = atHandle(entry.subject);
    switch (entry.type) {
      case 'TableCreated':
        return m.history_event_TableCreated();
      case 'TableDraftDeleted':
        return m.history_event_TableDraftDeleted();
      case 'TableDrafted':
        return m.history_event_TableDrafted();
      case 'TableUpdated':
        return m.history_event_TableUpdated();
      case 'TableEdited':
        return m.history_event_TableEdited();
      case 'TableDisabled':
        return m.history_event_TableDisabled();
      case 'TableAwaitingConfirmation':
        return m.history_event_TableAwaitingConfirmation();
      case 'TableCloseReminder':
        return m.history_event_TableCloseReminder();
      case 'TableConcluded':
        return entry.autoClosed
          ? m.history_event_TableConcludedAutomatically()
          : m.history_event_TableConcluded();
      case 'TableSessionHeld':
        return entry.autoClosed
          ? m.history_event_TableSessionHeldAutomatically()
          : m.history_event_TableSessionHeld();
      case 'TableNotHeld':
        return m.history_event_TableNotHeld();
      case 'SessionScheduled':
        return m.history_event_SessionScheduled();
      case 'SessionMoved':
        return m.history_event_SessionMoved();
      case 'SessionCancelled':
        return m.history_event_SessionCancelled();
      case 'SessionSignedUp':
        return m.history_event_SessionSignedUp();
      case 'SessionSignupLeft':
        return m.history_event_SessionSignupLeft();
      case 'TableClosedByModeration':
        return m.history_event_TableClosedByModeration();
      case 'JoinRequested':
        return m.history_event_JoinRequested();
      case 'JoinApproved':
        return m.history_event_JoinApproved({ user });
      case 'JoinDeclined':
        return m.history_event_JoinDeclined({ user });
      case 'PlayerJoined':
        return m.history_event_PlayerJoined();
      case 'PlayerLeft':
        return entry.removed
          ? m.history_event_PlayerRemoved({ user })
          : m.history_event_PlayerLeft();
      case 'RatingSubmitted':
        return m.history_event_RatingSubmitted();
      case 'ProfileUpdated':
        return m.history_event_ProfileUpdated();
      case 'AccountBanned':
        return m.history_event_AccountBanned({ user });
      case 'AccountReinstated':
        return m.history_event_AccountReinstated({ user });
      case 'AccountBanLifted':
        return m.history_event_AccountBanLifted({ user });
      case 'BadgeEarned':
        return m.history_event_BadgeEarned({ user, badge: badgeName(entry.badgeId) });
      case 'BadgeGranted':
        return m.history_event_BadgeGranted({ user, badge: badgeName(entry.badgeId) });
      case 'BadgeRevoked':
        return m.history_event_BadgeRevoked({ user, badge: badgeName(entry.badgeId) });
      case 'ReportFiled':
        return m.history_event_ReportFiled();
      case 'BugReported':
        return m.history_event_BugReported();
      case 'ReportReviewing':
        return entry.bug ? m.history_event_bug_reviewing() : m.history_event_ReportReviewing();
      case 'ReportResolved':
        return entry.bug ? m.history_event_bug_resolved() : m.history_event_ReportResolved();
      case 'ReportDismissed':
        return entry.bug ? m.history_event_bug_dismissed() : m.history_event_ReportDismissed();
      case 'BugsGrouped':
        return m.history_event_BugsGrouped();
      case 'BugUngrouped':
        return m.history_event_BugUngrouped();
      case 'SystemAnnouncementSent':
        return m.history_event_SystemAnnouncementSent();
      case 'CatalogEntryCreated':
      case 'CatalogEntryApproved':
      case 'CatalogEntryRejected':
      case 'CatalogEntryRenamed':
      case 'CatalogEntryMerged':
      case 'CatalogEntryDisabled':
        return m.history_event_CatalogEntry();
      default:
        return entry.type;
    }
  }

  /** An edit says what it changed; one recorded before the log kept that has nothing to show. */
  const isEdit = (entry: HistoryEntry) =>
    entry.type === 'TableUpdated' || entry.type === 'TableEdited';
</script>

{#if history.entries.length === 0}
  <p class="text-muted" role="status">{m.history_empty()}</p>
{:else}
  <ol class="divide-y divide-surface-200-800 rounded-lg border border-surface-200-800 bg-panel">
    {#each history.entries as entry (entry.id)}
      {@const changes = entry.changes ? Object.entries(entry.changes) : []}
      <li class="px-4 py-3">
        <p class="wrap-break-word">
          {#if entry.actor}
            <span class="font-semibold"
              ><UserLink
                username={entry.actor.username}
                label={atHandle(entry.actor.username)}
              /></span
            >
          {:else}
            <span class="font-semibold">{m.history_system()}</span>
          {/if}
          {whatHappened(entry)}
        </p>
        <p class="text-sm text-muted">
          <time datetime={entry.at.toISOString()} class="tabular-nums"
            >{dayLabel(entry.at, locale, zone)} · {timeLabel(entry.at, locale, zone)}</time
          >
          {#if showTable && entry.table}
            · {m.history_on_table({ table: entry.table })}
          {/if}
        </p>
        {#if changes.length > 0}
          <ChangeList changes={entry.changes!} {zone} class="mt-2" />
        {:else if isEdit(entry)}
          <p class="mt-1 text-sm text-muted">{m.history_changed_none()}</p>
        {/if}
      </li>
    {/each}
  </ol>
  <p class="mt-2 text-sm text-muted">
    {#if history.more}{m.history_more({ count: history.entries.length })}
    {/if}{m.history_retention({ days: history.retentionDays })}
  </p>
{/if}
