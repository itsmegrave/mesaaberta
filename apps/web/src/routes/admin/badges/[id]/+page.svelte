<script lang="ts">
  import type { Snippet } from 'svelte';
  import AdminPage from '#lib/components/admin/AdminPage.svelte';
  import DataTable, { type DataColumn } from '#lib/components/admin/DataTable.svelte';
  import ListCard from '#lib/components/admin/ui/ListCard.svelte';
  import BadgeMedal from '#lib/components/ui/BadgeMedal.svelte';
  import DetailList from '#lib/components/ui/DetailList.svelte';
  import DetailRow from '#lib/components/ui/DetailRow.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import Pill from '#lib/components/ui/Pill.svelte';
  import { presentationOf } from '#lib/badges/presentation.js';
  import { goalText, tablesOf } from '#lib/badges/rule-texts.js';
  import { checkedWhen, ruleWords } from '#lib/badges/rule-words.js';
  import { buttonClass } from '#lib/components/ui/MAButton.svelte';
  import { atHandle } from '@mesaaberta/core/profile/handle';
  import { getLocale } from '#lib/paraglide/runtime.js';
  import { m } from '#lib/paraglide/messages.js';

  let { data } = $props();
  const badge = $derived(data.badge);
  const look = $derived(presentationOf(badge.badgeId));
  const name = $derived(look?.name() ?? badge.badgeId);
  const words = $derived(ruleWords(badge.badgeId, badge.rule));

  const number = new Intl.NumberFormat(getLocale());
  const date = (value: Date) =>
    new Intl.DateTimeFormat(getLocale(), {
      dateStyle: 'medium',
      timeZone: data.viewer.timezone,
    }).format(value);

  type Row = (typeof badge.holders)[number];
  const columns: DataColumn[] = [
    { id: 'person', header: m.admin_badge_holder() },
    { id: 'since', header: m.admin_badge_holder_since(), width: 'w-48' },
    { id: 'source', header: m.admin_badge_holder_source(), width: 'w-56' },
  ];
  const kindLabel = $derived(
    {
      rule: m.admin_badges_kind_rule,
      backfill: m.admin_badges_kind_backfill,
      manual: m.admin_badges_kind_manual,
    }[badge.kind](),
  );
  const sourceLabel = (source: Row['source']) =>
    ({
      rule: m.admin_badge_source_rule,
      backfill: m.admin_badge_source_backfill,
      grant: m.admin_badge_source_grant,
    })[source]();
</script>

{#snippet person(row: Row)}
  <a href={`/admin/users/${row.id}`} class="link-underline font-semibold"
    >{row.username ? atHandle(row.username) : m.admin_profile_no_username()}</a
  >
{/snippet}

<AdminPage
  title={name}
  tabTitle={m.admin_badge_page_title({ badge: name })}
  eyebrow={m.admin_badges_badge()}
  crumbs={[
    { label: m.nav_admin(), href: '/admin' },
    { label: m.admin_badges_title(), href: '/admin/badges' },
    { label: name },
  ]}
>
  {#snippet lead()}
    {#if look}<BadgeMedal icon={look.icon} mark={look.mark} size={56} />{/if}
  {/snippet}
  {#snippet status()}
    <p class="mt-3 flex flex-wrap gap-2">
      <Pill tone="outline">{kindLabel}</Pill>
      {#if badge.saved}<Pill tone="outline">{m.admin_badge_rule_edited()}</Pill>{/if}
      {#if badge.paused}<Pill tone="warning">{m.admin_badge_paused()}</Pill>{/if}
    </p>
  {/snippet}

  <Panel title={m.admin_badge_rule()} class="mt-6 p-5">
    {#if look}
      <p class="mt-3 text-xl font-semibold">
        {badge.saved && badge.rule ? goalText(badge.rule) : (look.goal?.() ?? look.description())}
      </p>
    {/if}
    <DetailList layout="label" class="mt-3">
      {#if words}
        <DetailRow label={m.admin_badge_rule_counts()}>{words.counts()}</DetailRow>
        {#if words.excludes}
          <DetailRow label={m.admin_badge_rule_excludes()}>{words.excludes()}</DetailRow>
        {/if}
      {/if}
      {#if badge.rule?.kind || badge.rule?.modality}
        <DetailRow label={m.admin_badge_rule_where()}>{tablesOf(badge.rule)}</DetailRow>
      {/if}
      <DetailRow label={m.admin_badge_rule_checked()}
        >{checkedWhen(badge.kind, badge.triggers)}</DetailRow
      >
      <DetailRow label={m.admin_badge_rule_kept()}>{m.admin_badge_rule_kept_text()}</DetailRow>
    </DetailList>
    {#if badge.ladder.length > 0}
      <h3 class="mt-3 text-sm font-semibold text-muted">{m.admin_badge_ladder()}</h3>
      <ul class="mt-2 grid gap-2 sm:grid-cols-3">
        {#each badge.ladder as rung (rung.badgeId)}
          {@const here = rung.badgeId === badge.badgeId}
          <li>
            <a
              href={`/admin/badges/${rung.badgeId}`}
              aria-current={here ? 'page' : undefined}
              class="block rounded-lg border p-3 hover:bg-surface-wash {here
                ? 'border-primary-500'
                : 'border-surface-200-800'}"
            >
              <span class="block font-semibold"
                >{presentationOf(rung.badgeId)?.name() ?? rung.badgeId}</span
              >
              <span class="block text-sm text-muted"
                >{m.admin_badge_ladder_goal({
                  goal: number.format(rung.goal),
                  holders: number.format(rung.holders),
                })}</span
              >
            </a>
          </li>
        {/each}
      </ul>
    {/if}
    {#if badge.rule}
      <a href={`/admin/badges/${badge.badgeId}/rule`} class="{buttonClass('secondary', 'md')} mt-4"
        >{m.admin_badge_rule_edit()}</a
      >
    {/if}
  </Panel>

  <h2 class="mt-8 text-lg font-semibold">{m.admin_badge_holders()}</h2>
  <p class="mt-1 text-sm text-muted">
    {m.admin_badges_holders_phone({
      count: number.format(badge.total),
      revoked: number.format(badge.revoked),
    })}
  </p>
  <DataTable
    rows={badge.holders}
    {columns}
    rowId={(row: Row) => row.id}
    caption={m.admin_badge_holders()}
    total={badge.total}
    totalLabel={m.admin_badge_holders_total({ count: number.format(badge.total) })}
    page={badge.page}
    pageSize={badge.pageSize}
    sizes={false}
    empty={m.admin_badge_holders_empty()}
  >
    {#snippet cell(row: Row, id: string)}
      {#if id === 'person'}
        {@render person(row)}
      {:else if id === 'since'}
        {date(row.awardedAt)}
      {:else if id === 'source'}
        {sourceLabel(row.source)}
      {/if}
    {/snippet}
    {#snippet card(row: Row, action: Snippet | undefined)}
      <ListCard {action}>
        {#snippet title()}{@render person(row)}{/snippet}
        {#snippet meta()}{date(row.awardedAt)} · {sourceLabel(row.source)}{/snippet}
      </ListCard>
    {/snippet}
  </DataTable>
</AdminPage>
