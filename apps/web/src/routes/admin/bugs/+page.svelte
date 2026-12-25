<script lang="ts">
  // The bugs people sent with "Relatar bug", apart from the reports about people and listings.
  // Several about the same problem are grouped into one row, which is then closed once.
  import type { Snippet } from 'svelte';
  import { SvelteSet } from 'svelte/reactivity';
  import AdminPage from '#lib/components/admin/AdminPage.svelte';
  import DataTable, { type DataColumn } from '#lib/components/admin/DataTable.svelte';
  import ListCard from '#lib/components/admin/ui/ListCard.svelte';
  import ModerationDialog from '#lib/components/admin/ModerationDialog.svelte';
  import SegmentedFilter from '#lib/components/admin/SegmentedFilter.svelte';
  import MAButton from '#lib/components/ui/MAButton.svelte';
  import MACheckbox from '#lib/components/ui/MACheckbox.svelte';
  import StatusBadge, { type Status } from '#lib/components/ui/StatusBadge.svelte';
  import UserLink from '#lib/components/ui/UserLink.svelte';
  import { dayLabel, timeLabel } from '#lib/admin/format.js';
  import { Target } from '#lib/target.svelte.js';
  import { toast } from '#lib/toaster.js';
  import { REPORT_FILTERS } from '@mesaaberta/core/admin/report-filters';
  import { groupBugsSchema } from '@mesaaberta/core/moderation/reports';
  import { atHandle } from '@mesaaberta/core/profile/handle';
  import type { AdminReports } from '@mesaaberta/core/server/moderation/admin';
  import { shownTimezone } from '#lib/time/shown-timezone.js';
  import { m } from '#lib/paraglide/messages.js';
  import { getLocale } from '#lib/paraglide/runtime.js';

  let { data }: { data: { bugs: AdminReports } } = $props();
  const bugs = $derived(data.bugs);
  type Bug = AdminReports['rows'][number];

  const locale = getLocale();
  const zone = $derived(shownTimezone('America/Sao_Paulo'));
  const columns: DataColumn[] = [
    { id: 'bug', header: m.admin_bug_title() },
    { id: 'reporter', header: m.admin_bugs_col_reporter(), width: 'w-36' },
    { id: 'filed', header: m.admin_bugs_col_filed(), sortable: true, width: 'w-40' },
    { id: 'status', header: m.admin_profile_status(), width: 'w-40' },
  ];
  const titleOf = (row: Bug) => row.details || m.admin_report_no_details();
  const contextOf = (row: Bug) =>
    [row.grouped > 1 && m.admin_bugs_grouped({ count: row.grouped }), row.bugContext?.page]
      .filter(Boolean)
      .join(' · ');
  const href = (row: Bug) => `/admin/bugs/${row.id}`;
  const badge = (row: Bug) => `bug:${row.status}` as Status;
  const labels = {
    waiting: m.admin_bugs_filter_waiting,
    resolved: m.admin_bugs_filter_resolved,
    dismissed: m.admin_bugs_filter_dismissed,
    all: m.admin_profile_all,
  };
  const options = $derived(
    REPORT_FILTERS.map((value) => ({ value, label: labels[value](), count: bugs.counts[value] })),
  );

  const waiting = (row: Bug) => row.status === 'open' || row.status === 'reviewing';
  const picked = new SvelteSet<string>();
  // With the count, so the row the others were grouped into is no longer the one that was picked.
  const key = (row: Bug) => `${row.id}:${row.grouped}`;
  // Only what is on the page and still waiting: a row that was grouped or closed drops out by itself.
  const selected = $derived(
    bugs.rows.filter((row) => waiting(row) && picked.has(key(row))).map((row) => row.id),
  );
  const canGroup = $derived(bugs.rows.filter(waiting).length > 1);
  const grouping = new Target<string[]>();
  const startGrouping = () => {
    if (selected.length < 2) toast.error(m.admin_bugs_group_few());
    else grouping.current = selected;
  };
</script>

{#snippet pick(row: Bug)}
  {#if canGroup && waiting(row)}
    <MACheckbox
      class="min-w-11 shrink-0 justify-center"
      checked={picked.has(key(row))}
      onchange={(event) =>
        event.currentTarget.checked ? picked.add(key(row)) : picked.delete(key(row))}
    >
      <span class="sr-only">{m.admin_bugs_select({ bug: titleOf(row) })}</span>
    </MACheckbox>
  {/if}
{/snippet}

<AdminPage title={m.admin_bugs_title()} lede={m.admin_bugs_lede()}>
  {#if canGroup}
    <div class="mt-6 flex flex-wrap items-center justify-between gap-3">
      <p class="text-sm text-muted" role="status">
        {selected.length > 0
          ? m.admin_bugs_selected({ count: selected.length })
          : m.admin_bugs_group_hint()}
      </p>
      <MAButton variant="secondary" class="font-semibold" onclick={startGrouping}>
        {m.admin_bugs_group()}
      </MAButton>
    </div>
  {/if}
  <DataTable
    rows={bugs.rows}
    {columns}
    rowId={(row: Bug) => row.id}
    caption={m.admin_bugs_title()}
    total={bugs.total}
    totalLabel={m.admin_bugs_total({ count: bugs.total })}
    page={bugs.page}
    pageSize={bugs.pageSize}
    sort={bugs.sort}
    sortLabel={m.admin_bugs_col_filed()}
    filterKeys={['status', 'page']}
    filtered={bugs.status !== 'waiting'}
    empty={m.admin_bugs_empty()}
  >
    {#snippet segments()}
      <SegmentedFilter
        name="status"
        label={m.admin_bugs_filter()}
        {options}
        value={bugs.status}
        fallback="waiting"
      />
    {/snippet}
    {#snippet cell(row: Bug, id: string)}
      {#if id === 'bug'}
        <div class="flex items-center gap-1">
          {@render pick(row)}
          <div class="min-w-0">
            <!-- Text the reporter typed: shown as text, never as markup. -->
            <a class="block truncate link-underline" href={href(row)}>{titleOf(row)}</a>
            <p class="truncate text-muted">{contextOf(row)}</p>
          </div>
        </div>
      {:else if id === 'reporter'}
        <UserLink username={row.reporter} />
      {:else if id === 'filed'}
        <p class="font-semibold">{dayLabel(row.createdAt, locale, zone)}</p>
        <p class="text-muted">{timeLabel(row.createdAt, locale, zone)}</p>
      {:else if id === 'status'}
        <StatusBadge status={badge(row)} />
      {/if}
    {/snippet}
    {#snippet card(row: Bug, _action: Snippet | undefined)}
      <ListCard>
        {#snippet title()}<a class="link-underline" href={href(row)}>{titleOf(row)}</a>{/snippet}
        {#snippet meta()}
          <p class="truncate">{contextOf(row)}</p>
          <p>
            {row.reporter ? atHandle(row.reporter) : m.admin_profile_no_username()} · {dayLabel(
              row.createdAt,
              locale,
              zone,
            )}
          </p>
        {/snippet}
        {#snippet badges()}<StatusBadge status={badge(row)} />{/snippet}
        {#snippet action()}{@render pick(row)}{/snippet}
      </ListCard>
    {/snippet}
  </DataTable>
  {#if grouping.current}
    {@const ids = grouping.current}
    <ModerationDialog
      bind:open={grouping.open}
      trigger={false}
      action="?/group"
      schema={groupBugsSchema}
      fields={{ ids: ids.join(',') }}
      label={m.admin_bugs_group()}
      title={m.admin_bugs_group_title({ count: ids.length })}
      text={m.admin_bugs_group_text()}
      confirm={m.admin_bugs_group()}
      success={m.admin_bugs_group_done()}
    />
  {/if}
</AdminPage>
