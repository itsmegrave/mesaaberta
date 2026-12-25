<script lang="ts" generics="T">
  import type { Snippet } from 'svelte';
  import Icon from './Icon.svelte';
  import MAButton from './MAButton.svelte';
  import { m } from '#lib/paraglide/messages.js';

  /**
   * A sideways row of table cards on Início ("Novas mesas", "Mesas abertas"), with a "Ver todas"
   * link to the full list beside the title. The row runs into the page gutter so the next card
   * peeks in; the page column already clips sideways overflow, so the row
   * needs no width of its own. On a wide screen two buttons move it a page at a time; on a phone it
   * is swiped. It never moves by itself. Every card fills its slot: the same width (`itemClass`) and,
   * since the row stretches its items, the height of the tallest card.
   */
  let {
    id,
    title,
    lede,
    items,
    key,
    card,
    itemClass,
    moreHref,
    moreCaption,
    action,
  }: {
    /** The heading's id; the section and the list are labelled by it. */
    id: string;
    title: string;
    lede?: string;
    items: T[];
    key: (item: T) => string;
    card: Snippet<[T]>;
    /** The width of each card, as classes. */
    itemClass: string;
    /** The "Ver todas" link; without it the row is the whole list. */
    moreHref?: string;
    moreCaption?: string;
    /** A link beside the title ("Editar sistemas"). */
    action?: Snippet;
  } = $props();

  let track = $state<HTMLUListElement>();
  let atStart = $state(true);
  let atEnd = $state(false);
  let overflows = $state(false);

  function measure() {
    if (!track) return;
    const { scrollLeft, scrollWidth, clientWidth } = track;
    overflows = scrollWidth > clientWidth + 1;
    atStart = scrollLeft <= 1;
    atEnd = scrollLeft + clientWidth >= scrollWidth - 1;
  }

  $effect(() => {
    if (!track) return;
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(track);
    return () => observer.disconnect();
  });

  function page(direction: 1 | -1) {
    if (!track) return;
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    track.scrollBy({
      left: direction * track.clientWidth * 0.9,
      behavior: still ? 'auto' : 'smooth',
    });
  }
</script>

<section aria-labelledby={id} class="flex flex-col gap-4 md:gap-6">
  <div class="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
    <div class="flex flex-col gap-3">
      <h2 {id} class="text-xl leading-tight font-semibold tracking-tight text-balance md:text-2xl">
        {title}
      </h2>
      {#if lede}<p class="text-muted">{lede}</p>{/if}
    </div>
    {#if action || moreHref}
      <div class="ml-auto flex shrink-0 items-center gap-4">
        {#if action}{@render action()}{/if}
        {#if moreHref}
          <a href={moreHref} class="text-sm font-semibold">
            {m.home_carousel_more()}<span class="sr-only">: {moreCaption}</span>
          </a>
        {/if}
      </div>
    {/if}
    {#if overflows}
      <div class="hidden shrink-0 gap-2 md:flex">
        <MAButton
          size="custom"
          variant="secondary"
          class="flex size-11 items-center justify-center rounded-full"
          aria-label={m.home_carousel_previous()}
          aria-controls="{id}-track"
          aria-disabled={atStart || undefined}
          onclick={() => !atStart && page(-1)}
        >
          <Icon name="arrow-left" size={18} />
        </MAButton>
        <MAButton
          size="custom"
          variant="secondary"
          class="flex size-11 items-center justify-center rounded-full"
          aria-label={m.home_carousel_next()}
          aria-controls="{id}-track"
          aria-disabled={atEnd || undefined}
          onclick={() => !atEnd && page(1)}
        >
          <Icon name="arrow-right" size={18} />
        </MAButton>
      </div>
    {/if}
  </div>

  <!-- The negative margins match main's padding, so the row reaches the edge and snaps on the gutter. -->
  <ul
    bind:this={track}
    id="{id}-track"
    aria-labelledby={id}
    onscroll={measure}
    class="-mx-5 flex snap-x snap-mandatory scroll-px-5 scrollbar-none gap-3 overflow-x-auto overscroll-x-contain px-5 pt-1 pb-2 md:-mx-8 md:scroll-px-8 md:gap-6 md:px-8 [&::-webkit-scrollbar]:hidden"
  >
    {#each items as item (key(item))}
      <!-- *:w-full: a card sizes to its content in a flex row, so a short title would draw a narrow card. -->
      <li class="flex shrink-0 snap-start *:w-full {itemClass}">{@render card(item)}</li>
    {/each}
  </ul>
</section>
