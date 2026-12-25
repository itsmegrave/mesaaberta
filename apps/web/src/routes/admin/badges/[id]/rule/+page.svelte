<script lang="ts">
  import { browser } from '$app/env';
  import { goto } from '$app/navigation';
  import { createQuery } from '@tanstack/svelte-query';
  import {
    badgeRuleActionSchema,
    badgeRuleSchema,
    countOf,
    goalMin,
    RULE_GOAL_MAX,
    RULE_KINDS,
    RULE_MODALITIES,
    saveBadgeRuleSchema,
    type CountName,
  } from '@mesaaberta/core/badges/rule';
  import { BADGE_REASON_MAX } from '@mesaaberta/core/badges/grants';
  import AdminPage from '#lib/components/admin/AdminPage.svelte';
  import ModerationDialog from '#lib/components/admin/ModerationDialog.svelte';
  import BadgeMedal from '#lib/components/ui/BadgeMedal.svelte';
  import FieldError from '#lib/components/ui/FieldError.svelte';
  import FormField from '#lib/components/ui/FormField.svelte';
  import MAButton from '#lib/components/ui/MAButton.svelte';
  import MAForm from '#lib/components/ui/MAForm.svelte';
  import MATextArea from '#lib/components/ui/MATextArea.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import Pill from '#lib/components/ui/Pill.svelte';
  import SearchSelect from '#lib/components/ui/SearchSelect.svelte';
  import SegmentedChoice from '#lib/components/ui/SegmentedChoice.svelte';
  import TextInput from '#lib/components/ui/TextInput.svelte';
  import { apiRead } from '#lib/api/http.js';
  import { presentationOf } from '#lib/badges/presentation.js';
  import { goalText } from '#lib/badges/rule-texts.js';
  import { actionForm } from '#lib/forms/action-form.svelte.js';
  import { queryClient } from '#lib/query/context.js';
  import { kindLabel } from '#lib/tables/format.js';
  import { toast } from '#lib/toaster.js';
  import { m } from '#lib/paraglide/messages.js';
  import { actionOf, BY_AMOUNT, BY_EVENT } from './choices.js';

  // Builds a badge's rule from lists: what is counted, how many, at which tables. The sentence and
  // the preview follow the fields; nothing changes until it is saved, with a reason.
  let { data } = $props();
  const badge = $derived(data.badge);
  const look = $derived(presentationOf(badge.badgeId));
  const name = $derived(look?.name() ?? badge.badgeId);
  const page = $derived(`/admin/badges/${badge.badgeId}`);
  // A rule of its own (a score, a streak): only the number changes.
  const own = $derived(!!countOf(badge.rule.count).only);

  const saved = () => ({
    badgeId: data.badge.badgeId,
    count: data.badge.rule.count as string,
    kind: (data.badge.rule.kind ?? '') as string,
    modality: (data.badge.rule.modality ?? '') as string,
    goal: String(data.badge.rule.goal),
    reason: '',
  });
  const form = actionForm({
    initial: saved(),
    schema: saveBadgeRuleSchema,
    errorMessage: m.admin_dialog_error,
    onSuccess: () => {
      toast.success(m.admin_badge_rule_saved());
      void goto(page);
    },
  });
  // Going back to the default rule changes it under the form; pausing does not.
  let shown = JSON.stringify(saved());
  $effect(() => {
    const now = saved();
    if (JSON.stringify(now) === shown) return;
    shown = JSON.stringify(now);
    form.reset(now);
  });
  const values = $derived(form.values);
  const action = $derived(actionOf(values.count));

  function pick(count: string | undefined) {
    if (!count) return;
    form.change('count', count);
    const least = goalMin(count as CountName);
    if (Number(values.goal) < least) form.change('goal', String(least));
    if (countOf(count as CountName).filters) return;
    form.change('kind', '');
    form.change('modality', '');
  }

  const rule = $derived.by(() => {
    const parsed = badgeRuleSchema.safeParse(values);
    return parsed.success ? parsed.data : null;
  });

  const client = queryClient();
  const wanted = $derived(
    rule
      ? new URLSearchParams({
          badgeId: badge.badgeId,
          count: rule.count,
          goal: String(rule.goal),
          kind: rule.kind ?? '',
          modality: rule.modality ?? '',
        }).toString()
      : null,
  );
  // It counts over every member, so it waits for the admin to stop typing.
  let asked = $state<string | null>(null);
  $effect(() => {
    const next = wanted;
    const timer = setTimeout(() => (asked = next), 500);
    return () => clearTimeout(timer);
  });
  const preview = createQuery(
    () => ({
      queryKey: ['api', 'admin', 'badge-rule', asked],
      queryFn: ({ signal }) => apiRead<{ gain: number }>(`/api/admin/badge-rule?${asked}`, signal),
      enabled: browser && !!asked && asked === wanted,
      refetchOnWindowFocus: false,
      retry: false,
    }),
    () => client,
  );

  const min = $derived(goalMin(values.count as CountName));
  const goalError = $derived(
    form.errors.goal
      ? form.errors.goal[0] === 'ladder_order'
        ? m.admin_badge_rule_err_ladder()
        : m.admin_badge_rule_err_goal({ min, max: RULE_GOAL_MAX })
      : undefined,
  );
  const reasonError = $derived(
    form.errors.reason ? m.admin_badge_rule_err_reason({ max: BADGE_REASON_MAX }) : undefined,
  );
  const formError = $derived.by(() => {
    const other = Object.entries(form.errors).find(
      ([field, codes]) => field !== 'goal' && field !== 'reason' && codes?.length,
    );
    if (!other) return undefined;
    return other[1]?.[0] === 'unchanged'
      ? m.admin_badge_rule_err_unchanged()
      : m.admin_dialog_error();
  });

  const field = 'grid content-start gap-1';
  const label = 'label-text block font-semibold';
  const kinds = [
    { slug: 'any', name: m.admin_badge_rule_any_kind() },
    ...RULE_KINDS.map((kind) => ({ slug: kind as string, name: kindLabel(kind) })),
  ];
  const modalities = [
    { slug: 'any', name: m.admin_badge_rule_any_modality() },
    ...RULE_MODALITIES.map((modality) => ({
      slug: modality as string,
      name: { online: m.table_modality_online, in_person: m.table_modality_in_person }[modality](),
    })),
  ];
  const write = {
    name: 'reason' as const,
    label: m.admin_badge_reason(),
    hint: m.admin_badge_rule_reason_hint(),
    required: true,
  };
</script>

{#snippet number(text: string)}
  <FormField id="goal" label={text} error={goalError}>
    {#snippet children(control)}
      <TextInput
        {...control}
        id="goal"
        name="goal"
        type="number"
        inputmode="numeric"
        {min}
        max={RULE_GOAL_MAX}
        step="1"
        required
        bind:value={
          () => values.goal,
          (value: string | number | null | undefined) => form.change('goal', String(value ?? ''))
        }
      />
    {/snippet}
  </FormField>
{/snippet}

<AdminPage
  title={m.admin_badge_rule_edit()}
  tabTitle={m.admin_badge_rule_edit_tab({ badge: name })}
  eyebrow={name}
  crumbs={[
    { label: m.nav_admin(), href: '/admin' },
    { label: m.admin_badges_title(), href: '/admin/badges' },
    { label: name, href: page },
    { label: m.admin_badge_rule_edit() },
  ]}
>
  {#snippet lead()}
    {#if look}<BadgeMedal icon={look.icon} mark={look.mark} size={56} />{/if}
  {/snippet}
  {#snippet status()}
    {#if badge.paused}
      <p class="mt-3"><Pill tone="warning">{m.admin_badge_paused()}</Pill></p>
    {/if}
  {/snippet}

  <MAForm method="POST" action="?/save" onsubmit={form.submit} class="mt-6 grid gap-6">
    <input type="hidden" name="badgeId" value={badge.badgeId} />
    <input type="hidden" name="count" value={values.count} />
    <input type="hidden" name="kind" value={values.kind} />
    <input type="hidden" name="modality" value={values.modality} />

    <Panel title={m.admin_badge_rule()} class="grid gap-5 p-5">
      {#if own}
        <p class="text-sm text-muted">{m.admin_badge_rule_own()}</p>
        <div class="max-w-48">{@render number(m.admin_badge_rule_amount())}</div>
      {:else}
        <SegmentedChoice
          name="shape"
          legend={m.admin_badge_rule_shape()}
          options={[
            { value: 'amount', label: m.admin_badge_rule_by_amount() },
            { value: 'event', label: m.admin_badge_rule_by_event() },
          ]}
          value={action ? 'amount' : 'event'}
          onchange={(shape) =>
            pick(shape === 'amount' ? BY_AMOUNT[0].counts[0].count : BY_EVENT[0].count)}
        />
        {#if action}
          <!-- `does`, not `action`: a field of that name would hide the form's own `action`. -->
          <!-- The number stays narrow between the two lists. -->
          <div class="grid gap-4 md:grid-cols-[1fr_9rem_1fr]">
            <SearchSelect
              id="does"
              name="does"
              label={m.admin_badge_rule_after()}
              placeholder={m.admin_badge_rule_after()}
              labelClass={label}
              class={field}
              items={BY_AMOUNT.map((entry) => ({ slug: entry.slug, name: entry.label() }))}
              value={[action.slug]}
              onchange={([slug]) =>
                pick(BY_AMOUNT.find((entry) => entry.slug === slug)?.counts[0].count)}
            />
            {@render number(m.admin_badge_rule_amount())}
            <SearchSelect
              id="object"
              name="object"
              label={m.admin_badge_rule_object()}
              placeholder={m.admin_badge_rule_object()}
              labelClass={label}
              class={field}
              items={action.counts.map((entry) => ({ slug: entry.count, name: entry.label() }))}
              value={[values.count]}
              onchange={([count]) => pick(count)}
            />
          </div>
          <div class="grid gap-4 md:grid-cols-2">
            <SearchSelect
              id="kind"
              name="kindPick"
              label={m.admin_badge_rule_kind()}
              placeholder={m.admin_badge_rule_kind()}
              labelClass={label}
              class={field}
              items={kinds}
              value={[values.kind || 'any']}
              onchange={([kind]) => form.change('kind', !kind || kind === 'any' ? '' : kind)}
            />
            <SearchSelect
              id="modality"
              name="modalityPick"
              label={m.admin_badge_rule_modality()}
              placeholder={m.admin_badge_rule_modality()}
              labelClass={label}
              class={field}
              items={modalities}
              value={[values.modality || 'any']}
              onchange={([modality]) =>
                form.change('modality', !modality || modality === 'any' ? '' : modality)}
            />
          </div>
        {:else}
          <div class="grid gap-4 md:grid-cols-[1fr_9rem]">
            <SearchSelect
              id="event"
              name="event"
              label={m.admin_badge_rule_after()}
              placeholder={m.admin_badge_rule_after()}
              labelClass={label}
              class={field}
              items={BY_EVENT.map((entry) => ({ slug: entry.count, name: entry.label() }))}
              value={[values.count]}
              onchange={([count]) => pick(count)}
            />
            {@render number(m.admin_badge_rule_times())}
          </div>
        {/if}
      {/if}
      <div class="rounded-lg bg-surface-wash p-4">
        <p class="text-sm font-semibold text-muted">{m.admin_badge_rule_result()}</p>
        <p class="mt-1 text-xl font-semibold">{rule ? goalText(rule) : '…'}</p>
      </div>
    </Panel>

    <Panel title={m.admin_badge_rule_preview()} class="p-5">
      <p class="mt-3" role="status">
        {#if !rule}{m.admin_badge_rule_preview_invalid()}
        {:else if asked !== wanted || preview.isFetching}{m.admin_badge_rule_preview_pending()}
        {:else if preview.isError || !preview.data}{m.admin_badge_rule_preview_error()}
        {:else}<strong
            >{(badge.paused ? m.admin_badge_rule_preview_paused : m.admin_badge_rule_preview_gain)({
              count: preview.data.gain,
            })}</strong
          >
          {m.admin_badge_rule_preview_note()}{/if}
      </p>
    </Panel>

    <FormField
      id="reason"
      label={m.admin_badge_reason()}
      hint={m.admin_badge_rule_reason_hint()}
      error={reasonError}
    >
      {#snippet children(control)}
        <MATextArea
          {...control}
          id="reason"
          name="reason"
          rows={3}
          maxlength={BADGE_REASON_MAX}
          required
          class="textarea rounded-lg border-control border-ink-muted bg-panel p-3"
          value={values.reason}
          oninput={(event) => form.change('reason', event.currentTarget.value)}
        ></MATextArea>
      {/snippet}
    </FormField>

    <FieldError id="rule" message={formError} />
    <MAButton type="submit" variant="primary" controller={form} class="w-full md:w-fit"
      >{m.admin_badge_rule_save()}</MAButton
    >
  </MAForm>

  <div class="mt-3 grid gap-3 md:flex md:flex-wrap">
    {#key badge.paused}
      <ModerationDialog
        action={badge.paused ? '?/resume' : '?/pause'}
        schema={badgeRuleActionSchema}
        fields={{ badgeId: badge.badgeId }}
        {write}
        triggerClass="btn h-11 rounded-lg btn-secondary px-4 font-semibold"
        {...badge.paused
          ? {
              title: m.admin_badge_rule_resume_title({ badge: name }),
              text: m.admin_badge_rule_resume_text(),
              label: m.admin_badge_rule_resume(),
              confirm: m.admin_badge_rule_resume(),
              success: m.admin_badge_rule_resume_done(),
            }
          : {
              title: m.admin_badge_rule_pause_title({ badge: name }),
              text: m.admin_badge_rule_pause_text(),
              label: m.admin_badge_rule_pause(),
              confirm: m.admin_badge_rule_pause(),
              success: m.admin_badge_rule_pause_done(),
            }}
      />
    {/key}
    {#if badge.saved}
      <ModerationDialog
        action="?/reset"
        schema={badgeRuleActionSchema}
        fields={{ badgeId: badge.badgeId }}
        {write}
        triggerClass="btn h-11 rounded-lg px-4 font-semibold hover:preset-tonal"
        title={m.admin_badge_rule_reset_title({ badge: name })}
        text={m.admin_badge_rule_reset_text()}
        label={m.admin_badge_rule_reset()}
        confirm={m.admin_badge_rule_reset()}
        success={m.admin_badge_rule_reset_done()}
      />
    {/if}
  </div>
</AdminPage>
