<script lang="ts">
  import type { Snippet } from 'svelte';
  import AdminPage from '#lib/components/admin/AdminPage.svelte';
  import CatalogDialog from '../components/CatalogDialog.svelte';
  import { buttonClass } from '#lib/components/ui/MAButton.svelte';
  import DataTable, { type DataColumn } from '#lib/components/admin/DataTable.svelte';
  import ListCard from '#lib/components/admin/ui/ListCard.svelte';
  import SegmentedFilter from '#lib/components/admin/SegmentedFilter.svelte';
  import type { KebabItem } from '#lib/components/ui/KebabMenu.svelte';
  import StatusBadge, { type Status } from '#lib/components/ui/StatusBadge.svelte';
  import UserText from '#lib/components/ui/UserText.svelte';
  import { m } from '#lib/paraglide/messages.js';
  import { getLocale } from '#lib/paraglide/runtime.js';

  let { data } = $props();

  const locale = getLocale();
  const number = new Intl.NumberFormat(locale);
  type Row = (typeof data.rows)[number];

  // A place's tag is used by places, every other entry by tables.
  const forPlaces = $derived(data.kind === 'placeTag');
  const columns: DataColumn[] = $derived([
    { id: 'name', header: m.admin_catalog_name(), sortable: true },
    { id: 'origin', header: m.admin_catalog_origin(), width: 'w-56' },
    {
      id: 'uses',
      header: forPlaces ? m.admin_catalog_uses_places() : m.admin_catalog_uses(),
      sortable: true,
      align: 'right',
      width: 'w-28',
    },
    { id: 'status', header: m.admin_catalog_status(), width: 'w-40' },
  ]);
  // A rejected entry is not shown as its own state: the admin sees it as disabled.
  const badge = (row: Row) =>
    `catalog:${row.status === 'rejected' ? 'disabled' : row.status}` as Status;
  const statuses = $derived([
    { value: 'all', label: m.admin_tables_all(), count: data.counts.all },
    { value: 'active', label: m.admin_catalog_status_approved(), count: data.counts.active },
    { value: 'disabled', label: m.admin_catalog_status_disabled(), count: data.counts.disabled },
  ]);

  // The row menu only picks; the dialog is mounted next to the table, so closing the menu does not
  // take it away.
  let chosen = $state<{ mode: 'merge' | 'disable' | 'rename'; row: Row } | null>(null);
  const menuOf = (row: Row): KebabItem[] => [
    {
      id: 'rename',
      label: m.admin_queue_rename(),
      icon: 'square-pen',
      onselect: () => (chosen = { mode: 'rename', row }),
    },
    {
      id: 'merge',
      label: m.admin_catalog_menu_merge(),
      icon: 'routing',
      onselect: () => (chosen = { mode: 'merge', row }),
    },
    ...(row.status === 'approved'
      ? [
          {
            id: 'disable',
            label: m.admin_catalog_menu_disable(),
            icon: 'trash' as const,
            destructive: true,
            onselect: () => (chosen = { mode: 'disable', row }),
          },
        ]
      : []),
  ];
  const tab = '-mb-px inline-flex h-11 items-center border-b-2 px-3 font-semibold';
  const sortLabel = $derived(
    data.sort?.id === 'uses'
      ? forPlaces
        ? m.admin_catalog_uses_places()
        : m.admin_catalog_uses()
      : m.admin_catalog_name(),
  );
</script>

<AdminPage title={m.admin_catalog_title()} lede={m.admin_catalog_lede()}>
  {#snippet actions()}
    {#if data.kind === 'system'}
      <a href="/admin/catalog/logos" class="{buttonClass('secondary', 'sm')} font-semibold">
        {m.admin_logos_tab()}
      </a>
    {/if}
    <!-- A different catalog needs new defaults; refetches within the same kind preserve drafts. -->
    {#key data.kind}
      <CatalogDialog
        mode="create"
        kind={data.kind}
        label={data.kind === 'platform'
          ? m.admin_catalog_new_platform()
          : data.kind === 'tag'
            ? m.admin_catalog_new_tag()
            : data.kind === 'placeTag'
              ? m.admin_catalog_new_place_tag()
              : m.admin_catalog_new_system()}
        triggerClass="btn h-11 rounded-lg preset-filled-primary-500 px-4 font-semibold"
      />
    {/key}
  {/snippet}

  <nav aria-label={m.admin_catalog_title()} class="mt-6 border-b border-surface-200-800">
    <ul class="flex gap-1">
      {#each [['platform', m.admin_catalog_tab_platforms()], ['tag', m.admin_catalog_tab_tags()], ['system', m.admin_catalog_tab_systems()], ['placeTag', m.admin_catalog_tab_place_tags()]] as const as [kind, label] (kind)}
        <li>
          <a
            href={`/admin/catalog?kind=${kind}`}
            aria-current={data.kind === kind ? 'page' : undefined}
            class="{tab} {data.kind === kind
              ? 'border-primary-500'
              : 'border-transparent text-muted hover:text-inherit'}"
          >
            {label}
          </a>
        </li>
      {/each}
    </ul>
  </nav>

  <DataTable
    rows={data.rows}
    {columns}
    rowId={(row: Row) => row.id}
    caption={m.admin_catalog_title()}
    total={data.total}
    totalLabel={m.admin_catalog_total({ count: data.total })}
    page={data.page}
    pageSize={data.pageSize}
    sort={data.sort}
    {sortLabel}
    search={{ value: data.query, label: m.admin_catalog_search(), maxlength: 40 }}
    filterKeys={['q', 'status', 'page']}
    filtered={!!data.query || data.status !== 'all'}
    empty={m.admin_catalog_empty()}
    menu={(row: Row) => ({ name: row.name, items: menuOf(row) })}
  >
    {#snippet segments()}
      <SegmentedFilter
        name="status"
        label={m.admin_catalog_status()}
        options={statuses}
        value={data.status}
      />
    {/snippet}
    {#snippet cell(row: Row, id: string)}
      {#if id === 'name'}
        <p class="font-semibold">{row.name}</p>
        <p class="text-muted">{row.slug}</p>
      {:else if id === 'origin'}
        {#if row.suggestedBy}<UserText
            text={m.admin_catalog_origin_suggestion({ username: row.suggestedBy })}
            username={row.suggestedBy}
          />{:else}{m.admin_catalog_origin_catalog()}{/if}
      {:else if id === 'uses'}
        {number.format(row.uses)}
      {:else if id === 'status'}
        <StatusBadge status={badge(row)} />
      {/if}
    {/snippet}
    {#snippet card(row: Row, action: Snippet | undefined)}
      <ListCard {action}>
        {#snippet title()}{row.name}{/snippet}
        {#snippet meta()}
          <p class="truncate">{row.slug}</p>
          <p>
            {#if row.suggestedBy}<UserText
                text={m.admin_catalog_origin_suggestion({ username: row.suggestedBy })}
                username={row.suggestedBy}
              />{:else}{m.admin_catalog_origin_catalog()}{/if}
          </p>
        {/snippet}
        {#snippet badges()}
          <StatusBadge status={badge(row)} />
          <span class="text-sm text-muted">
            {(forPlaces ? m.admin_catalog_uses_places_phone : m.admin_catalog_uses_phone)({
              count: number.format(row.uses),
            })}
          </span>
        {/snippet}
      </ListCard>
    {/snippet}
  </DataTable>

  {#if chosen}
    {#key `${chosen.mode}-${chosen.row.id}`}
      <CatalogDialog
        mode={chosen.mode}
        kind={data.kind}
        entry={chosen.row}
        candidates={data.approved}
        startOpen
        onclose={() => (chosen = null)}
      />
    {/key}
  {/if}
</AdminPage>
