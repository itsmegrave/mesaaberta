<script lang="ts">
  import UserLink from '#lib/components/ui/UserLink.svelte';
  import Icon from '#lib/components/ui/Icon.svelte';
  import { modalityIcon } from '#lib/tables/modality-icon.js';
  import { kindLabel, seatSummary as seatsInWords, seatsLeftLabel } from '#lib/tables/format.js';
  import { formatCardDate, formatSession } from '@mesaaberta/core/tables/format';
  import { shownTimezone } from '#lib/time/shown-timezone.js';
  import { m } from '#lib/paraglide/messages.js';
  import { getLocale } from '#lib/paraglide/runtime.js';
  import GmRating from './GmRating.svelte';
  import PersonAvatar from '#lib/components/PersonAvatar.svelte';
  import TableStage from './TableStage.svelte';
  import SeatRing from './SeatRing.svelte';
  import ContentRatingSymbol from './ContentRatingSymbol.svelte';
  import { isBeginnerTable } from '@mesaaberta/core/tables/beginners';
  import { linkedCardClass } from './MediaCard.svelte';
  import TableNote from './TableNote.svelte';
  import type { TableNote as Note } from '@mesaaberta/core/server/extensions/contract';

  type PlatformItem = string | { name: string; slug?: string };
  type TagItem = string | { name: string; slug?: string };

  type Table = {
    slug: string;
    title: string;
    kind: 'campaign' | 'one_shot' | 'adventure' | 'open';
    /** An adventure's planned sessions, shown with its kind. */
    plannedSessions?: number | null;
    system: { name: string };
    gmName: string;
    /** The GM's name, only when they chose to show it; the @handle stands in otherwise. */
    gmShownName?: string | null;
    /** The GM's picture; without one the avatar draws their initial. */
    gmAvatar?: string | null;
    /** The GM's score. Absent where there is nothing to show yet, such as the form's preview. */
    gmRating?: { score: number | null; count: number; isNew: boolean };
    seatsLeft: number;
    taken?: number;
    reserved?: number;
    capacity?: number;
    timezone: string;
    /** The session date. Null only in the form's preview, before a date is typed. */
    startsAt: Date | null;
    imageUrl?: string | null;
    modality?: 'online' | 'in_person';
    locationArea?: string | null;
    /** The "Onde jogar" place an in-person table happens at, named instead of the area. */
    placeName?: string | null;
    platforms?: PlatformItem[];
    tags?: TagItem[];
    /** The age rating, drawn as its ClassInd symbol in the header's top-right corner. The server
     * leaves it out while `use_content_rating_symbol` is off. */
    contentRating?: string | null;
    /** What an extension says about it, as a badge under the header. */
    note?: Note;
  };

  /**
   * `level`: the title's heading level, one below the heading the card sits under.
   * `markBeginners`: whether a table tagged "Iniciantes" shows the mark (`use_beginner_tables`).
   * `priority`: the card's cover is likely the biggest thing on screen when the page opens (the
   * first card of a list), so the browser fetches it first instead of lazily.
   */
  let {
    table,
    level = 'h3',
    markBeginners = false,
    priority = false,
  }: { table: Table; level?: 'h2' | 'h3'; markBeginners?: boolean; priority?: boolean } = $props();
  const beginner = $derived(markBeginners && isBeginnerTable(table.tags));

  const locale = getLocale();
  // A full table that has not started still takes people in its lista de espera, so its card says so.
  const waitlist = $derived(
    table.seatsLeft === 0 && !!table.startsAt && table.startsAt.getTime() > Date.now(),
  );
  const seats = $derived(seatsLeftLabel(table.seatsLeft, table.kind, { waitlist }));

  // With seats reserved for invitations, how many are confirmed, reserved and still free: the
  // stage's label and the line under the footer's count.
  const seatSummary = $derived(
    table.reserved
      ? seatsInWords(
          table.taken ?? Math.max(0, (table.capacity ?? 5) - table.seatsLeft - table.reserved),
          table.reserved,
          table.seatsLeft,
        )
      : undefined,
  );

  const kind = $derived(kindLabel(table.kind, table.plannedSessions));
  // The stage belongs to Campanha aberta (players join the elenco); other kinds keep the table and chairs.
  const Seats = $derived(table.kind === 'open' ? TableStage : SeatRing);

  const cardDate = $derived(
    table.startsAt ? formatCardDate(table.startsAt, shownTimezone(table.timezone), locale) : null,
  );

  const platformNames = $derived(
    (table.platforms ?? []).map((p) => (typeof p === 'string' ? p : p.name)).filter(Boolean),
  );
  const firstPlatform = $derived(platformNames[0] ?? null);
  const morePlatformsCount = $derived(Math.max(0, platformNames.length - 1));

  const tagNames = $derived(
    (table.tags ?? []).map((t) => (typeof t === 'string' ? t : t.name)).filter(Boolean),
  );
  const firstTag = $derived(tagNames[0] ?? null);
  const moreTagsCount = $derived(Math.max(0, tagNames.length - 1));
</script>

<article class={linkedCardClass}>
  <!-- Top header tile: With cover image vs solid petrol tile without cover -->
  {#if table.imageUrl}
    <div class="relative h-36 shrink-0 overflow-hidden bg-primary-500">
      <img
        src={table.imageUrl}
        alt=""
        loading={priority ? 'eager' : 'lazy'}
        fetchpriority={priority ? 'high' : 'auto'}
        decoding="async"
        referrerpolicy="no-referrer"
        class="absolute inset-0 size-full object-cover"
      />
      {#if table.contentRating}
        <div class="absolute top-3 right-3">
          <ContentRatingSymbol rating={table.contentRating} size={32} />
        </div>
      {/if}
      <!-- Kind pill -->
      <div class="absolute top-3 left-3">
        <span class="chip h-6 gap-1 preset-filled-primary-500 px-3 text-xs font-semibold shadow-sm">
          {kind}
        </span>
      </div>
      <!-- Date chip -->
      {#if table.startsAt && cardDate}
        <div
          class="absolute bottom-3 left-3 rounded-lg preset-filled-primary-500 px-3 py-2 shadow-sm"
        >
          <div class="font-sans text-xl leading-none font-bold tracking-tight">
            {cardDate.dayMonth}
          </div>
          <div class="mt-1 font-sans text-xs leading-tight font-medium">
            {cardDate.weekdayTime}
          </div>
        </div>
      {/if}
      <!-- Stage chip -->
      <div class="absolute right-3 bottom-3 rounded-lg preset-filled-primary-500 p-1 shadow-sm">
        <Seats
          capacity={table.capacity ?? 5}
          seatsLeft={table.seatsLeft}
          size={64}
          label={seatSummary}
        />
      </div>
    </div>
  {:else}
    <div
      class="flex h-28 shrink-0 items-stretch justify-between gap-3 preset-filled-primary-500 px-4 py-3"
    >
      <div class="flex min-w-0 flex-col items-start justify-between">
        <span
          class="chip h-6 gap-1 border border-primary-contrast-500/15 bg-surface-950/25 px-3 text-xs font-semibold"
        >
          {kind}
        </span>
        {#if table.startsAt && cardDate}
          <div>
            <div class="font-sans text-3xl leading-none font-bold tracking-tight">
              {cardDate.dayMonth}
            </div>
            <div class="mt-1 font-sans text-sm leading-snug font-medium">
              {cardDate.weekdayTime}
            </div>
          </div>
        {/if}
      </div>
      {#if table.contentRating}
        <!-- With a rating its symbol takes the top-right corner and the stage moves down. -->
        <div class="flex flex-col items-end justify-between">
          <ContentRatingSymbol rating={table.contentRating} size={32} />
          <Seats
            capacity={table.capacity ?? 5}
            seatsLeft={table.seatsLeft}
            size={56}
            label={seatSummary}
          />
        </div>
      {:else}
        <div class="flex items-center">
          <Seats
            capacity={table.capacity ?? 5}
            seatsLeft={table.seatsLeft}
            size={88}
            label={seatSummary}
          />
        </div>
      {/if}
    </div>
  {/if}

  {#if table.note}<TableNote note={table.note} variant="badge" />{/if}

  <!-- Full accessible date for screen readers -->
  {#if table.startsAt}
    <time datetime={table.startsAt.toISOString()} class="sr-only">
      {formatSession(table.startsAt, shownTimezone(table.timezone), locale)}
    </time>
  {/if}

  <!-- Card body -->
  <div class="flex grow flex-col px-4 pt-4 pb-3">
    <div class="flex items-start justify-between gap-2">
      <div class="min-w-0 text-sm leading-snug font-semibold text-muted">
        {table.system.name}
      </div>
      {#if beginner}
        <span
          data-beginners-mark
          class="chip h-6 shrink-0 gap-1 rounded-full preset-tonal-primary px-2.5 text-xs font-semibold"
        >
          <Icon name="game-icons:sprout" size={14} />
          {m.beginners_mark()}
        </span>
      {/if}
    </div>

    <svelte:element this={level} class="mt-1 text-xl leading-tight font-semibold tracking-tight">
      <a
        href={`/t/${table.slug}`}
        class="after:absolute after:inset-0 after:content-[''] hover:underline"
      >
        {table.title}
      </a>
    </svelte:element>

    <!-- Who runs it, with their picture and the rating, as on the layout: no "Mestre:" prefix;
         the label is for screen readers. -->
    <div class="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm leading-normal">
      <span class="flex min-w-0 items-center gap-2 font-semibold">
        <PersonAvatar
          username={table.gmName}
          src={table.gmAvatar ?? null}
          name={table.gmShownName ?? table.gmName}
          size={24}
        />
        <span class="min-w-0 truncate">
          <span class="sr-only">{m.table_gm()}: </span><UserLink
            username={table.gmName}
            label={table.gmShownName ?? undefined}
            class="underline underline-offset-2"
          />
        </span>
      </span>
      {#if table.gmRating}<GmRating rating={table.gmRating} variant="short" />{/if}
    </div>

    {#if table.modality}
      <div class="mt-1 flex items-center gap-2 text-sm leading-normal text-muted">
        <Icon name={modalityIcon(table.modality)} size={16} />
        {table.modality === 'in_person'
          ? `${m.table_modality_in_person()} · ${table.placeName ?? table.locationArea ?? ''}`
          : m.table_modality_online()}
      </div>
    {/if}

    <!-- Chips line: first platform ("Discord +1") and first tag with "+N", never a second line -->
    {#if firstPlatform || firstTag}
      <div class="mt-3 flex items-center gap-1 overflow-hidden whitespace-nowrap">
        {#if firstPlatform}
          <span
            class="chip h-6 shrink-0 gap-1 rounded-lg border border-surface-200-800 bg-panel px-2 text-xs font-semibold"
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
              stroke-linejoin="round"
              class="shrink-0"
              aria-hidden="true"
            >
              <rect x="3" y="4.5" width="18" height="12" rx="2.5"></rect>
              <path d="M8.5 20h7M12 16.5V20"></path>
            </svg>
            {firstPlatform}{morePlatformsCount > 0 ? ` +${morePlatformsCount}` : ''}
          </span>
        {/if}
        {#if firstTag}
          <span
            class="chip h-6 shrink-0 gap-1 rounded-lg bg-surface-wash px-2 text-xs font-semibold"
          >
            {firstTag}
          </span>
        {/if}
        {#if moreTagsCount > 0}
          <span
            class="chip h-6 shrink-0 gap-1 rounded-lg bg-surface-wash px-2 text-xs font-semibold"
          >
            +{moreTagsCount}
          </span>
        {/if}
      </div>
    {/if}

    <!-- Footer -->
    <div
      class="mt-auto flex items-center justify-between gap-3 border-t border-surface-200-800 pt-3"
    >
      <span
        class="text-base font-semibold {table.seatsLeft === 0 && !waitlist
          ? 'text-muted'
          : 'text-lamp'}"
      >
        {seats}
        {#if seatSummary}
          <span class="mt-1 block text-xs font-normal text-muted">{seatSummary}</span>
        {/if}
      </span>
      <span
        aria-hidden="true"
        class="flex size-9 shrink-0 items-center justify-center rounded-full bg-surface-wash text-surface-950-50 transition-transform group-hover:translate-x-1"
      >
        <Icon name="arrow-right" size={18} />
      </span>
    </div>
  </div>
</article>
