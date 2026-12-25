<script lang="ts">
  // The page numbers under a list: previous, the first, the last and the ones around the current
  // (with "…" where numbers are left out), next. Plain links, so every page has an address.
  // `compact` is the member pages' shorter form: previous, "Página 2 de 5", next.
  import Icon from '#lib/components/ui/Icon.svelte';
  import { pageWindow } from '@mesaaberta/core/admin/list';
  import { m } from '#lib/paraglide/messages.js';

  let {
    page,
    pages,
    href,
    compact = false,
    class: className = '',
  }: {
    page: number;
    pages: number;
    /** The address of a page, already canonical, keeping the list's filters. */
    href: (page: number) => string;
    compact?: boolean;
    /** The spacing around it. */
    class?: string;
  } = $props();

  const numbers = $derived(pageWindow(page, pages));
  // As on the admin boards: each page is its own 44px box with the quiet line.
  const box =
    'inline-flex h-11 min-w-11 items-center justify-center rounded-lg border-control border-surface-200-800 px-2 font-semibold tabular-nums no-underline';
  const step =
    'btn size-11 rounded-lg border-control border-surface-200-800 p-0 text-surface-950-50';
</script>

<!-- eslint-disable svelte/no-navigation-without-resolve -- the hrefs arrive already canonical -->
{#if pages > 1 && compact}
  <nav
    aria-label={m.admin_pagination()}
    class="{className} flex flex-wrap items-center justify-center gap-3"
  >
    {#if page > 1}
      <a
        class={step}
        href={href(page - 1)}
        aria-label={m.admin_profile_previous()}
        title={m.admin_profile_previous()}
      >
        <Icon name="chevron-left" />
      </a>
    {/if}
    <span class="font-semibold">{m.admin_profile_page({ page, pages })}</span>
    {#if page < pages}
      <a
        class={step}
        href={href(page + 1)}
        aria-label={m.admin_profile_next()}
        title={m.admin_profile_next()}
      >
        <Icon name="chevron-right" />
      </a>
    {/if}
  </nav>
{:else if pages > 1}
  <nav aria-label={m.admin_pagination()} class="{className} flex flex-wrap items-center gap-1.5">
    {#if page > 1}
      <a
        class="{box} hover:preset-tonal"
        href={href(page - 1)}
        rel="prev"
        aria-label={m.admin_profile_previous()}
        title={m.admin_profile_previous()}
      >
        <Icon name="chevron-left" size={18} />
      </a>
    {:else}
      <span class="{box} opacity-40" aria-hidden="true">
        <Icon name="chevron-left" size={18} />
      </span>
    {/if}
    {#each numbers as number, index (number ?? `gap-${index}`)}
      {#if number === null}
        <span class="{box} border-transparent text-muted" aria-hidden="true">…</span>
      {:else}
        <a
          class="{box} {number === page
            ? 'border-primary-500 preset-filled-primary-500'
            : 'hover:preset-tonal'}"
          href={href(number)}
          aria-current={number === page ? 'page' : undefined}
          aria-label={m.admin_pager_page({ page: number })}
        >
          {number}
        </a>
      {/if}
    {/each}
    {#if page < pages}
      <a
        class="{box} hover:preset-tonal"
        href={href(page + 1)}
        rel="next"
        aria-label={m.admin_profile_next()}
        title={m.admin_profile_next()}
      >
        <Icon name="chevron-right" size={18} />
      </a>
    {:else}
      <span class="{box} opacity-40" aria-hidden="true">
        <Icon name="chevron-right" size={18} />
      </span>
    {/if}
  </nav>
{/if}
