<script lang="ts">
  import { Progress } from '@skeletonlabs/skeleton-svelte';
  import type { AdminBadgeProgress } from '@mesaaberta/core/server/badges/admin';
  import BadgeMedal from '#lib/components/ui/BadgeMedal.svelte';
  import Icon from '#lib/components/ui/Icon.svelte';
  import { presentationOf } from '#lib/badges/presentation.js';
  import { lookWithRule } from '#lib/badges/rule-texts.js';
  import { getLocale } from '#lib/paraglide/runtime.js';
  import { m } from '#lib/paraglide/messages.js';

  // What the rules count for the person toward each badge they do not hold, and what keeps it away.
  let {
    progress,
    timezone,
  }: { progress: readonly AdminBadgeProgress[]; timezone: string | undefined } = $props();

  const date = (value: Date) =>
    new Intl.DateTimeFormat(getLocale(), { dateStyle: 'medium', timeZone: timezone }).format(value);
  // Rounded down: 4,46 must not read as the 4,5 the rule asks for.
  const score = new Intl.NumberFormat(getLocale(), {
    maximumFractionDigits: 1,
    roundingMode: 'floor',
  });
  // A badge with no artwork yet is not shown, as on the profile.
  const rows = $derived(
    progress.flatMap((row) => {
      const look = presentationOf(row.badgeId);
      if (!look) return [];
      const current = Math.min(row.current, row.goal);
      return [{ ...row, look: lookWithRule(look, row.rule), current }];
    }),
  );

  const amount = ({ rating, look, current, goal }: (typeof rows)[number]) => {
    if (!rating) return look.progress?.({ current }) ?? `${current}/${goal}`;
    return rating.score === null
      ? m.admin_user_progress_no_score({ count: current, goal })
      : m.admin_user_progress_score({ score: score.format(rating.score), count: current, goal });
  };
  const blocked = (blocker: NonNullable<AdminBadgeProgress['blocker']>) =>
    blocker.reason === 'revoked'
      ? m.admin_user_blocked_revoked({ date: date(blocker.at) })
      : (blocker.reason === 'removed'
          ? m.admin_user_blocked_removed
          : m.admin_user_blocked_no_show)({ date: date(blocker.at), until: date(blocker.until) });
</script>

<ul class="mt-3 divide-y divide-surface-200-800">
  {#each rows as row (row.badgeId)}
    <li class="flex items-start gap-3 py-3">
      <BadgeMedal icon={row.look.icon} mark={row.look.mark} size={40} locked />
      <div class="grid min-w-0 flex-1 gap-2 md:grid-cols-[1fr_16rem] md:items-center md:gap-4">
        <div class="min-w-0">
          <a href={`/admin/badges/${row.badgeId}`} class="link-underline font-semibold"
            >{row.look.name()}</a
          >
          <p class="text-sm text-muted">{row.look.goal?.() ?? row.look.description()}</p>
          {#if row.paused}
            <p class="mt-1 text-sm">{m.admin_badge_paused()}. {m.admin_badge_paused_text()}</p>
          {/if}
          {#if row.blocker}
            <p class="mt-1 flex items-start gap-2 text-sm">
              <Icon name="lock" size={18} class="mt-0.5 shrink-0" />{blocked(row.blocker)}
            </p>
          {/if}
        </div>
        <Progress value={row.current} max={row.goal} class="grid gap-1">
          <Progress.Label class="text-sm font-semibold tabular-nums">{amount(row)}</Progress.Label>
          <Progress.Track class="h-2" aria-label={amount(row)}>
            <Progress.Range class={row.blocker ? 'bg-surface-500' : 'bg-primary-500'} />
          </Progress.Track>
        </Progress>
      </div>
    </li>
  {/each}
</ul>
