<script lang="ts">
  import { refreshAll } from '$app/navigation';
  import { isBeginnerTable } from '@mesaaberta/core/tables/beginners';
  import MACheckbox from '#lib/components/ui/MACheckbox.svelte';
  import { copyText } from '#lib/clipboard.js';
  import MATextArea from '#lib/components/ui/MATextArea.svelte';
  import UserLink from '#lib/components/ui/UserLink.svelte';
  import Pill from '#lib/components/ui/Pill.svelte';
  import QueryStatus from '#lib/components/ui/QueryStatus.svelte';
  import RichText from '#lib/components/ui/RichText.svelte';
  import { pageQuery } from '#lib/query/page.svelte.js';
  import Breadcrumbs from '#lib/components/ui/Breadcrumbs.svelte';
  import MAButton, { buttonClass } from '#lib/components/ui/MAButton.svelte';
  import { atHandle } from '@mesaaberta/core/profile/handle';
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import { actionForm } from '#lib/forms/action-form.svelte.js';
  import MAForm from '#lib/components/ui/MAForm.svelte';
  import { formatHours } from '@mesaaberta/core/tables/format';
  import { tableStatusLabel } from '#lib/tables/status.js';
  import type { FormMessage } from '#lib/forms/message.js';
  import { m } from '#lib/paraglide/messages.js';
  import { getLocale } from '#lib/paraglide/runtime.js';
  import { ratingSchema } from '@mesaaberta/core/tables/rating';
  import { registrationError } from '#lib/tables/registration-errors.js';
  import ReportDialog from './components/ReportDialog.svelte';
  import { toast } from '#lib/toaster.js';
  import ActionForm from '#lib/components/ActionForm.svelte';
  import JoinRequestDialog from './components/JoinRequestDialog.svelte';
  import GmRating from '#lib/components/ui/GmRating.svelte';
  import FollowButton from '#lib/components/FollowButton.svelte';
  import StarRating from '#lib/components/ui/StarRating.svelte';
  import Icon from '#lib/components/ui/Icon.svelte';
  import MAAccordion from '#lib/components/ui/MAAccordion.svelte';
  import MAAccordionItem from '#lib/components/ui/MAAccordionItem.svelte';
  import KebabMenu, { type KebabItem } from '#lib/components/ui/KebabMenu.svelte';
  import ConfirmDialog from '#lib/components/ui/ConfirmDialog.svelte';
  import TableNote from '#lib/components/ui/TableNote.svelte';
  import SeatDots from '#lib/components/ui/SeatDots.svelte';
  import DraftNotice from './components/DraftNotice.svelte';
  import CalendarMenu from './components/CalendarMenu.svelte';
  import TableSessions from './components/TableSessions.svelte';
  import { googleCalendarHref } from '#lib/tables/google-calendar.js';
  import SessionDate from './components/ui/SessionDate.svelte';
  import SummaryRow from './components/ui/SummaryRow.svelte';
  import RosterBadge from './components/ui/RosterBadge.svelte';
  import PersonAvatar from '#lib/components/PersonAvatar.svelte';
  import { modalityIcon } from '#lib/tables/modality-icon.js';
  import { placeArea, placeKindLabels, placeMapHref } from '#lib/places/labels.js';
  import { kindLabel, scheduleLabel, seatsLeftLabel } from '#lib/tables/format.js';
  import {
    contentRatingLabel,
    contentRatingLongLabel,
    safetyToolLabel,
  } from '#lib/tables/safety-labels.js';
  import ContentRatingSymbol from '#lib/components/ui/ContentRatingSymbol.svelte';
  import { orderedSafetyTools, type ContentRating } from '@mesaaberta/core/tables/safety';
  import MinPlayersLine from '#lib/components/ui/MinPlayersLine.svelte';

  let { data: serverData, form } = $props();
  const remote = pageQuery(() => serverData);
  const data = $derived({ ...serverData, ...remote.data });

  // What the last seat action answered: from a submit with JavaScript (`onfail`), or from the page the server sent back without it.
  let failed = $state<FormMessage | null>(null);
  // The report dialog shows its own errors; only the seat actions answer with a `message`.
  const problem = $derived(
    failed ?? (form?.form && 'message' in form.form ? form.form.message : null) ?? null,
  );

  /** A refused join: the page says why, and shows the table as it is now when its note changed. */
  function refused(message: FormMessage) {
    failed = message;
    if (message.code === 'note_changed') void refreshAll();
  }
  // Once this person's place at the table changes, what an earlier try answered is over.
  const place = $derived(`${data.myStatus} ${data.waitlist?.position}`);
  $effect(() => {
    void place;
    failed = null;
  });
  const seenNote = $derived(data.table.note?.lines[0]?.text ?? '');

  // The bar with the seats covers the end of the page on a phone: the footer leaves it that much room.
  let barHeight = $state(0);
  $effect(() => {
    const root = document.documentElement;
    root.style.setProperty('--page-bar', `${barHeight}px`);
    return () => root.style.removeProperty('--page-bar');
  });

  const table = $derived(data.table);
  const locale = getLocale();

  const recurrence = $derived(scheduleLabel(table.kind, table.everyWeeks, table.plannedSessions));
  // svelte-ignore state_referenced_locally
  const rating = actionForm({
    initial: data.ratingForm.data,
    schema: ratingSchema,
    domain: 'table',
    errorMessage: () => registrationError('invalid'),
    onSuccess: () => toast.success(m.toast_rating_saved()),
    onFailure(updated) {
      if (!updated?.message) return;
      toast.error(registrationError(updated.message.code, updated.message.retryAfter));
      failed = updated.message;
    },
  });
  const scoreFields = $derived([{ name: 'gmScore', label: m.rating_the_gm() }] as const);

  // Past the open state (waiting for the GM, concluded or not held) the date stays and says so.
  const stateLabel = $derived(tableStatusLabel(table.status));
  // Sessões (`use_table_sessions`), for a campaign or adventure that has them.
  const sessions = $derived(
    table.kind !== 'one_shot' && data.sessions && data.sessions.length > 0 ? data.sessions : null,
  );
  // "Próxima sessão · sessão 5": the session the table's date is.
  const nextNumber = $derived(
    sessions?.find(
      (session) =>
        session.status === 'scheduled' && session.startsAt.getTime() === table.startsAt.getTime(),
    )?.number ?? null,
  );

  // The title's "3 dots": what a GM can do with the table, or what anyone else can do about it.
  let disableOpen = $state(false);
  let reportOpen = $state(false);
  function copyLink() {
    return copyText(new URL(`/t/${table.slug}`, page.url.origin).href, m.toast_link_copied());
  }
  const menu = $derived.by(() => {
    const items: KebabItem[] = [];
    if (data.canEdit) {
      items.push({
        id: 'edit',
        label: m.menu_edit(),
        icon: 'square-pen',
        href: `/t/${table.slug}/edit`,
      });
    }
    // The players stay reachable once the table is frozen: that is where the GM sees the rating.
    if (data.canManage) {
      items.push({
        id: 'players',
        label: m.menu_players(),
        icon: 'game-icons:meeple',
        href: `/t/${table.slug}/manage`,
      });
    }
    items.push({ id: 'copy', label: m.menu_copy_link(), icon: 'copy', onselect: copyLink });
    if (data.signedIn && !data.isGm && data.gmAcceptsDirect) {
      items.push({
        id: 'talk',
        label: m.menu_message_gm(),
        icon: 'game-icons:scroll-quill',
        onselect: () => document.getElementById('talk-to-gm')?.click(),
      });
    }
    if (data.isGm && ['active', 'draft', 'awaiting_confirmation'].includes(table.status)) {
      items.push({
        id: 'disable',
        label: table.status === 'draft' ? m.menu_delete_draft() : m.menu_close_table(),
        icon: 'trash',
        destructive: true,
        onselect: () => (disableOpen = true),
      });
    }
    if (data.reportTargets.table || data.reportTargets.people.length > 0) {
      items.push({
        id: 'report',
        label: m.menu_report(),
        icon: 'flag',
        destructive: true,
        onselect: () => (reportOpen = true),
      });
    }
    return items;
  });

  const taken = $derived(table.taken);
  const seats = $derived(seatsLeftLabel(table.seatsLeft, table.kind));
  // A Campanha aberta has a roster: people join it, then pick the sessions they play.
  const roster = $derived(table.kind === 'open');
</script>

<QueryStatus failed={remote.isError} retry={() => remote.refetch()} />

<article class="pt-2 pb-16 md:pt-6 md:pb-8">
  <Breadcrumbs items={[{ label: m.nav_tables(), href: '/tables' }, { label: table.title }]} />

  <div class="mt-6 grid gap-8 lg:mt-8 lg:grid-cols-3 lg:gap-16">
    <div class="min-w-0 lg:col-span-2">
      <p class="flex flex-wrap items-center gap-3">
        <Pill>{kindLabel(table.kind)}</Pill>
        <a
          href="/tables?system={encodeURIComponent(table.system.slug)}"
          class="font-semibold text-link underline decoration-2 underline-offset-4"
        >
          {table.system.name}
        </a>
      </p>

      <div class="mt-3 flex items-start justify-between gap-3">
        <h1 class="text-3xl leading-none font-semibold tracking-tight text-balance md:text-5xl">
          {table.title}
        </h1>
        {#if data.ratingSymbol && !table.imageUrl}
          <!-- No cover to carry it: the rating's symbol by the title, 56px, 70px from md (ClassInd's
               size for websites). -->
          <ContentRatingSymbol rating={table.contentRating} class="ml-auto size-14 md:size-17.5" />
        {/if}
        <KebabMenu name={table.title} items={menu} />
      </div>

      {#if data.canEdit && table.status === 'draft'}
        <DraftNotice
          action="{`/t/${table.slug}/manage`}?/publish"
          next={`/t/${table.slug}`}
          waiting={data.systemWaiting}
        />
      {/if}

      {#if page.data.beginners && isBeginnerTable(table.tags)}
        <!-- Iniciantes: the GM tagged the table for people who never played; the guide says how. -->
        <a
          href="/beginners"
          class="mt-4 flex items-start gap-3 rounded-lg preset-tonal-primary p-3 text-sm no-underline hover:underline"
        >
          <Icon name="game-icons:sprout" size={20} class="mt-0.5 shrink-0" />
          <span>
            <span class="block font-semibold">{m.beginners_table_title()}</span>
            <span class="block">{m.beginners_table_body()}</span>
          </span>
        </a>
      {/if}
      {#if table.tags.length > 0}
        <ul aria-label={m.form_tags()} class="mt-4 flex flex-wrap gap-2">
          {#each table.tags as tag (tag.slug)}
            <li>
              <a
                href="/tables?tag={encodeURIComponent(tag.slug)}"
                class="chip h-7 rounded-lg bg-surface-wash px-2 text-xs font-semibold hover:preset-tonal"
              >
                {tag.name}
              </a>
            </li>
          {/each}
        </ul>
      {/if}

      <!-- Quem mestra: the picture, the label over the handle, then the rating pill. -->
      <div class="mt-5 flex flex-wrap items-center gap-4">
        <div class="flex min-w-0 items-center gap-4">
          <PersonAvatar
            username={data.gmUsername}
            src={data.gm?.avatarUrl ?? null}
            name={table.gmName}
            size={44}
          />
          <p class="min-w-0">
            <span class="block text-xs font-semibold text-muted">{m.table_gm()}</span>
            {#if data.gmUsername}
              <a
                href={`/u/${encodeURIComponent(data.gmUsername)}`}
                class="text-lg font-semibold text-surface-950-50 underline decoration-surface-200-800 underline-offset-3 hover:decoration-primary-500"
              >
                {atHandle(table.gmName)}
              </a>
              {#if data.badges?.gm}<span class="ml-2">
                  <RosterBadge badgeId={data.badges.gm} />
                </span>{/if}
            {:else}
              <span class="text-lg font-semibold">{atHandle(table.gmName)}</span>
            {/if}
          </p>
        </div>
        <GmRating rating={table.gmRating} variant="pill" class="ml-2" />
        {#if data.follow && data.gmUsername}
          <FollowButton
            size="sm"
            profileId={data.follow.profileId}
            username={data.gmUsername}
            following={data.follow.following}
            signedIn={data.follow.signedIn}
          />
        {/if}
      </div>

      {#if table.imageUrl}
        <div class="relative mt-8">
          <img
            src={table.imageUrl}
            alt=""
            width="1200"
            height="480"
            fetchpriority="high"
            decoding="async"
            referrerpolicy="no-referrer"
            class="aspect-5/2 w-full rounded-lg object-cover"
          />
          {#if data.ratingSymbol}
            <!-- The rating's symbol in the cover's bottom-right corner: 56px, 70px from md. -->
            <ContentRatingSymbol
              rating={table.contentRating}
              class="absolute right-3 bottom-3 size-14 md:right-4 md:bottom-4 md:size-17.5"
            />
          {/if}
        </div>
      {/if}

      <!-- Rich text: RichText cleans it to a small set of tags before showing it. -->
      {#if table.description}
        <RichText html={table.description} class="mt-8 max-w-prose text-lg" />
      {/if}

      {#if sessions}
        <TableSessions
          class="mt-10 max-w-prose rounded-lg border border-surface-200-800 bg-panel p-4 md:p-6"
          {sessions}
          timezone={table.timezone}
          repeat={table.everyWeeks ? recurrence : null}
          seated={data.canManage || data.myStatus === 'confirmed'}
          rostered={data.myStatus === 'confirmed'}
        />
      {/if}

      {#if table.extraInfo}
        <MAAccordion
          collapse="phone"
          class="mt-10 max-w-prose border-y border-surface-200-800 md:border-0"
        >
          <MAAccordionItem
            value="extra"
            title={m.table_extra_info()}
            summary={m.table_extra_info_summary()}
            titleClass="text-xl font-semibold tracking-tight md:text-3xl"
          >
            <RichText html={table.extraInfo} />
          </MAAccordionItem>
        </MAAccordion>
      {/if}

      {#if data.joinDetails}
        <section
          aria-labelledby="join-details"
          class="mt-8 max-w-prose rounded-lg border border-surface-200-800 bg-panel p-5"
        >
          <h2 id="join-details" class="text-xl font-semibold">{m.table_join_details()}</h2>
          <RichText html={data.joinDetails} class="mt-2" />
          <p class="mt-3 text-sm text-muted">{m.table_join_details_private()}</p>
        </section>
      {/if}
    </div>

    <aside
      aria-label={m.table_next_session()}
      class="self-start rounded-lg border border-surface-200-800 bg-panel p-6 lg:p-7"
    >
      <SessionDate
        startsAt={table.startsAt}
        timezone={table.timezone}
        {stateLabel}
        number={nextNumber}
        large
      />

      <dl class="mt-6 grid grid-cols-3 border-t border-surface-200-800 text-sm">
        <SummaryRow label={m.table_modality()} class="flex items-center gap-2">
          <Icon name={modalityIcon(table.modality)} size={18} />
          {table.modality === 'in_person'
            ? `${m.table_modality_in_person()} · ${table.locationArea}`
            : m.table_modality_online()}
        </SummaryRow>
        {#if table.platforms.length > 0}
          <SummaryRow label={m.form_platforms()} class="flex flex-wrap gap-1">
            {#each table.platforms as platform (platform.slug)}
              <span
                class="chip h-6 rounded-lg border border-surface-200-800 px-2 text-xs font-semibold"
              >
                {platform.name}
              </span>
            {/each}
          </SummaryRow>
        {/if}
        {#if table.contentRating}
          {#if data.ratingSymbol}
            <SummaryRow label={m.table_content_rating()} class="flex flex-wrap items-center gap-2">
              <ContentRatingSymbol rating={table.contentRating} size={24} />
              <span>{contentRatingLongLabel(table.contentRating as ContentRating)}</span>
              <span class="text-sm font-semibold text-muted">· {m.content_rating_self()}</span>
            </SummaryRow>
          {:else}
            <SummaryRow label={m.table_content_rating()}>
              <span
                class="chip h-6 rounded-lg border border-surface-200-800 px-2 text-xs font-semibold"
              >
                {contentRatingLabel(table.contentRating as ContentRating)}
              </span>
            </SummaryRow>
          {/if}
        {/if}
        {#if table.safetyTools.length > 0}
          <SummaryRow label={m.table_safety_tools()} class="flex flex-wrap gap-1">
            {#each orderedSafetyTools(table.safetyTools) as tool (tool)}
              <span
                class="chip h-6 rounded-lg border border-surface-200-800 px-2 text-xs font-semibold"
              >
                {safetyToolLabel(tool)}
              </span>
            {/each}
          </SummaryRow>
        {/if}
        <SummaryRow label={m.table_schedule()}>{recurrence}</SummaryRow>
        <SummaryRow label={m.table_duration()}>
          {formatHours(table.durationMinutes, locale)}
        </SummaryRow>
      </dl>

      {#if data.place}
        {@const place = data.place}
        <section aria-labelledby="table-place" class="mt-5 flex flex-col gap-1 text-sm">
          <h2 id="table-place" class="font-semibold text-muted">{m.table_place_title()}</h2>
          <a class="anchor text-base font-semibold" href="/pp/{place.slug}">{place.name}</a>
          <p>
            {placeKindLabels[place.kind]()} · {[place.street, place.complement]
              .filter(Boolean)
              .join(', ')}
          </p>
          <p class="text-muted">{placeArea(place)}</p>
          <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- OpenStreetMap, not an app route -->
          <a
            href={placeMapHref(place)}
            target="_blank"
            rel="noopener noreferrer"
            class="inline-flex items-center gap-1 font-semibold text-link underline underline-offset-4"
          >
            {m.place_map()}<Icon name="external-link" size={16} />
          </a>
        </section>
      {/if}

      {#if table.minPlayers}
        <MinPlayersLine minPlayers={table.minPlayers} {taken} class="mt-5 md:hidden" />
      {/if}

      <!-- On a phone the seats and what this visitor can do stay in a bar above the tab bar, as on
           the layout; from md they are the end of this card. -->
      <div
        bind:offsetHeight={barHeight}
        class="max-md:fixed max-md:inset-x-0 max-md:bottom-20 max-md:z-30 max-md:border-t max-md:border-surface-200-800 max-md:bg-panel max-md:px-4 max-md:pt-3 max-md:pb-4"
      >
        <div class="flex items-center justify-between gap-3 md:mt-5 md:items-baseline">
          <p
            class="text-lg font-bold md:text-xl md:font-semibold {table.seatsLeft === 0
              ? 'text-muted'
              : 'text-lamp'}"
          >
            {seats}
          </p>
          <p class="text-sm font-semibold text-muted max-md:hidden">
            {(roster ? m.table_roster_taken : m.table_seats_taken)({
              taken: table.capacity - table.seatsLeft,
              total: table.capacity,
            })}
          </p>
          {#if !table.sessionSize}
            <span class="md:hidden">
              <SeatDots taken={table.capacity - table.seatsLeft} capacity={table.capacity} />
            </span>
          {/if}
        </div>
        {#if table.sessionSize}
          <!-- A westmarch: a roster too long for dots, and how many play each session. -->
          <p class="mt-2 text-sm font-semibold text-muted">
            {m.table_open_session_size({ count: table.sessionSize })}
          </p>
        {:else}
          <p class="mt-3 max-md:hidden">
            <SeatDots
              taken={table.capacity - table.seatsLeft}
              capacity={table.capacity}
              size={34}
            />
          </p>
        {/if}
        {#if table.minPlayers}
          <MinPlayersLine minPlayers={table.minPlayers} {taken} class="mt-3 max-md:hidden" />
        {/if}

        {#if problem}
          <p role="alert" class="mt-5 font-semibold text-error-700-300">
            {registrationError(problem.code, problem.retryAfter)}
          </p>
        {/if}

        {#if table.note}<TableNote note={table.note} variant="block" class="mt-3 md:mt-5" />{/if}

        <!-- What this visitor can do about a seat. The server checks it again on every action. -->
        <div class="mt-3 md:mt-5">
          {#if data.isGm}
            <p class="font-semibold">{m.table_you_are_gm()}</p>
          {:else if !data.signedIn}
            <!-- A full table still takes a visitor in its lista de espera, once they sign in. -->
            {@const toWaitlist =
              table.seatsLeft === 0 &&
              !!data.waitlist &&
              table.status === 'active' &&
              table.startsAt.getTime() > Date.now()}
            {#if toWaitlist && data.waitlist && data.waitlist.size > 0}
              <p class="mb-3 text-sm text-muted">
                {m.table_waitlist_size({ count: data.waitlist.size })}
              </p>
            {/if}
            <a
              href="{resolve('login')}?next={encodeURIComponent(`/t/${table.slug}`)}"
              class="btn h-11 w-full rounded-lg preset-filled-primary-500 font-semibold"
            >
              {toWaitlist
                ? m.table_sign_in_to_waitlist()
                : roster
                  ? m.table_roster_sign_in()
                  : m.table_sign_in_to_join()}
            </a>
            {#if toWaitlist}
              <p class="mt-2 text-sm text-muted">
                {table.joinMode === 'approval'
                  ? m.table_waitlist_hint_approval()
                  : m.table_waitlist_hint_auto()}
              </p>
            {:else if roster}
              <p class="mt-2 text-sm text-muted">{m.table_roster_hint()}</p>
            {/if}
          {:else if data.myStatus === 'confirmed'}
            <p class="font-semibold">
              {roster ? m.table_roster_you_are_in() : m.table_you_are_in()}
            </p>
            <ActionForm
              action="?/leave"
              class="mt-3"
              label={roster ? m.table_roster_leave() : m.table_leave()}
              buttonClass="btn h-11 w-full rounded-lg btn-secondary font-semibold"
              success={m.toast_left()}
              onfail={(message) => (failed = message)}
            />
          {:else if data.myStatus === 'pending'}
            <p class="font-semibold">{m.table_request_pending()}</p>
            <ActionForm
              action="?/leave"
              class="mt-3"
              label={m.table_cancel_request()}
              buttonClass="btn h-11 w-full rounded-lg btn-secondary font-semibold"
              success={m.toast_request_withdrawn()}
              onfail={(message) => (failed = message)}
            />
          {:else if data.invitation}
            <a
              href={`/u/profile/invitations/${data.invitation.id}`}
              class="{buttonClass('primary')} w-full font-semibold"
            >
              {m.invitation_review()}
            </a>
          {:else if data.waitlist?.position}
            <p class="font-semibold">
              {m.table_waitlist_position({ position: data.waitlist.position })}
            </p>
            <p class="mt-1 text-sm text-muted">
              {table.joinMode === 'approval'
                ? m.table_waitlist_hint_approval()
                : m.table_waitlist_hint_auto()}
            </p>
            <ActionForm
              action="?/unwaitlist"
              class="mt-3"
              label={m.table_waitlist_leave()}
              buttonClass="btn h-11 w-full rounded-lg btn-secondary font-semibold"
              success={m.toast_waitlist_left()}
              onfail={(message) => (failed = message)}
            />
          {:else if data.waitlist?.canJoin}
            {#if data.waitlist.size > 0}
              <p class="text-sm text-muted">
                {m.table_waitlist_size({ count: data.waitlist.size })}
              </p>
            {/if}
            <ActionForm
              action="?/waitlist"
              class={data.waitlist.size > 0 ? 'mt-3' : ''}
              label={m.table_waitlist_join()}
              icon="game-icons:hourglass"
              buttonClass="btn h-11 w-full gap-2 rounded-lg preset-filled-primary-500 font-semibold"
              success={m.toast_waitlist_joined()}
              note={seenNote}
              onfail={refused}
            />
            <p class="mt-2 text-sm text-muted">
              {table.joinMode === 'approval'
                ? m.table_waitlist_hint_approval()
                : m.table_waitlist_hint_auto()}
            </p>
          {:else if data.canJoin && table.joinMode === 'approval'}
            <JoinRequestDialog
              {roster}
              note={seenNote}
              onfail={refused}
              triggerClass="btn h-11 w-full gap-2 rounded-lg preset-filled-primary-500 font-semibold"
            />
            {#if roster}<p class="mt-2 text-sm text-muted">{m.table_roster_hint()}</p>{/if}
          {:else if data.canJoin}
            <ActionForm
              action="?/join"
              note={seenNote}
              onfail={refused}
              onsuccess={() =>
                toast.success(roster ? m.toast_roster_joined() : m.toast_confirmed())}
              label={roster ? m.table_roster_join_now() : m.table_join_now()}
              icon={roster ? 'game-icons:drama-masks' : 'game-icons:bar-stool'}
              buttonClass="btn h-11 w-full gap-2 rounded-lg preset-filled-primary-500 font-semibold"
            />
            {#if roster}<p class="mt-2 text-sm text-muted">{m.table_roster_hint()}</p>{/if}
          {/if}
        </div>
      </div>
      {#if data.isGm || data.myStatus === 'confirmed'}
        <a
          href={`/t/${table.slug}/chat`}
          class="mt-3 btn h-11 w-full gap-2 rounded-lg btn-secondary font-semibold"
        >
          <Icon name="game-icons:scroll-quill" size={18} />
          {m.messages_table_chat()}
        </a>
      {/if}
      {#if data.tableCalendar && (data.isGm || data.myStatus === 'confirmed') && ['active', 'awaiting_confirmation'].includes(table.status)}
        <!-- "Adicionar à agenda": the same event as the invite sent by mail, so it is never doubled. -->
        <CalendarMenu
          class="mt-3"
          googleHref={googleCalendarHref(table, `${page.url.origin}/t/${table.slug}`)}
          icsHref={`/t/${table.slug}/calendar`}
        />
        <p class="mt-2 text-sm text-muted max-md:hidden">{m.table_calendar_note()}</p>
      {/if}
      {#if data.signedIn && !data.isGm && data.gmAcceptsDirect}
        <!-- Opened from the title menu ("Mandar mensagem para quem mestra"). -->
        <ActionForm action="?/talk" class="hidden">
          <MAButton size="custom" id="talk-to-gm" type="submit" tabindex={-1} aria-hidden="true"
          ></MAButton>
        </ActionForm>
      {/if}
      <p class="mt-3 text-sm text-muted">
        {table.joinMode === 'approval' ? m.table_join_approval() : m.table_join_auto()}
      </p>
    </aside>
  </div>

  <ReportDialog targets={data.reportTargets} trigger={false} bind:open={reportOpen} />
  {#if data.isGm}
    <ConfirmDialog
      bind:open={disableOpen}
      action="{`/t/${table.slug}/manage`}?/{table.status === 'draft' ? 'deleteDraft' : 'close'}"
      label={table.status === 'draft' ? m.table_delete_draft() : m.table_close()}
      title={table.status === 'draft' ? m.table_delete_draft_title() : m.table_close_title()}
      text={table.status === 'draft' ? m.table_delete_draft_text() : m.table_close_text()}
      success={table.status === 'draft' ? m.toast_table_deleted() : m.toast_table_closed()}
      onfail={(message) => (failed = message)}
    />
  {/if}

  <!-- Their rating, once given: final, so it is only shown. -->
  {#if data.myRating}
    <section id="avaliar" class="mt-12 max-w-2xl">
      <h2 class="text-2xl font-semibold">{m.rating_given_title()}</h2>
      <p class="mt-2 flex items-center gap-2">
        <Icon name="star" size={24} class="text-lamp" />
        <strong class="text-2xl tabular-nums">
          {m.rating_score_label({ score: data.myRating.gmScore })}
        </strong>
      </p>
      {#if data.myRating.comment}
        <p class="mt-2 max-w-prose whitespace-pre-line">{data.myRating.comment}</p>
      {/if}
      <p class="mt-3 text-sm text-muted">{m.rating_final()}</p>
    </section>
  {/if}

  <!-- Only someone who played (a confirmed seat, and the GM confirmed the session) can rate, once. -->
  {#if data.canRate}
    <section id="avaliar" class="mt-12 max-w-2xl">
      <h2 class="text-2xl font-semibold">{m.rating_title()}</h2>
      <p class="mt-2 max-w-prose">{m.rating_lede()}</p>

      <MAForm action="?/rate" onsubmit={rating.submit} class="mt-4 grid gap-6">
        {#each scoreFields as { name, label } (name)}
          <div>
            <StarRating
              {name}
              {label}
              value={rating.values[name]}
              invalid={!!rating.errors[name]}
              onchange={(score) => rating.change(name, score)}
            />
            {#if rating.errors[name]}
              <p role="alert" class="mt-1 text-sm font-semibold text-error-700-300">
                {m.table_error_invalid()}
              </p>
            {/if}
          </div>
        {/each}

        <div>
          <label for="comment" class="label-text block font-semibold">{m.rating_comment()}</label>
          <MATextArea
            id="comment"
            name="comment"
            rows={3}
            maxlength={1000}
            bind:value={() => rating.values.comment, (value) => rating.change('comment', value)}
            class="mt-1 textarea"
          />
          <!-- Off by default: the comment stays with the player unless they choose to show it. -->
          <MACheckbox
            name="commentPublic"
            value="true"
            aria-describedby="comment-public-hint"
            checked={rating.values.commentPublic}
            onchange={(event) => rating.change('commentPublic', event.currentTarget.checked)}
            class="mt-3 cursor-pointer"
          >
            {m.rating_comment_public()}
          </MACheckbox>
          <p id="comment-public-hint" class="ml-8 text-sm text-muted">
            {m.rating_comment_public_hint()}
          </p>
        </div>

        <div>
          <MAButton
            type="submit"
            size="custom"
            controller={rating}
            class="btn gap-2 preset-filled-primary-500"
          >
            {m.rating_submit()}
          </MAButton>
        </div>
      </MAForm>
    </section>
  {/if}

  <!-- The GM's (and admins') view: who has a seat and who is asking. Names are not public. -->
  {#if data.registrations}
    {@const players = data.registrations.filter((r) => r.status === 'confirmed')}
    {@const requests = data.registrations.filter((r) => r.status === 'pending')}

    <section class="mt-12 max-w-2xl">
      <MAAccordion collapse="phone" class="border-y border-surface-200-800 md:border-0">
        <MAAccordionItem
          value="players"
          title={m.table_players()}
          summary={m.table_players_summary({ count: players.length })}
          titleClass="text-xl font-semibold md:text-2xl"
        >
          {#if players.length === 0}
            <p>{m.table_no_players()}</p>
          {:else}
            <ul class="grid gap-2">
              {#each players as player (player.playerId)}
                <li
                  class="flex items-center justify-between gap-4 rounded-lg border border-surface-200-800 bg-panel p-3"
                >
                  <span class="flex min-w-0 items-center gap-2">
                    <UserLink username={player.username} />
                    {#if data.badges?.reliable.includes(player.playerId)}
                      <RosterBadge badgeId="reliable-player" />
                    {/if}
                  </span>
                  <ActionForm
                    action="?/remove"
                    playerId={player.playerId}
                    label={m.table_remove()}
                    buttonClass="btn preset-tonal-error btn-sm"
                    success={m.toast_removed()}
                    onfail={(message) => (failed = message)}
                  />
                </li>
              {/each}
            </ul>
          {/if}
        </MAAccordionItem>
      </MAAccordion>

      {#if requests.length > 0}
        <h2 class="mt-8 text-2xl font-semibold">{m.table_requests()}</h2>
        <ul class="mt-3 grid gap-2">
          {#each requests as request (request.playerId)}
            <li
              class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-lg border border-surface-200-800 bg-panel p-3"
            >
              <span><UserLink username={request.username} /></span>
              <div class="flex gap-4">
                <ActionForm
                  action="?/approve"
                  playerId={request.playerId}
                  label={m.table_approve()}
                  buttonClass="btn preset-tonal-primary btn-sm"
                  success={m.toast_approved()}
                  onfail={(message) => (failed = message)}
                />
                <ActionForm
                  action="?/decline"
                  playerId={request.playerId}
                  label={m.table_decline()}
                  buttonClass="btn preset-tonal-error btn-sm"
                  success={m.toast_declined()}
                  onfail={(message) => (failed = message)}
                />
              </div>
              {#if request.message}
                <p class="basis-full text-sm whitespace-pre-line text-surface-700-300">
                  {request.message}
                </p>
              {/if}
            </li>
          {/each}
        </ul>
      {/if}
    </section>
  {/if}
</article>
