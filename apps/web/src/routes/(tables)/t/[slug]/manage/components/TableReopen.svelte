<script lang="ts">
  // A campaign or adventure its GM closed as not held: a new date opens it again, with its players.
  import { untrack } from 'svelte';
  import { actionForm } from '#lib/forms/action-form.svelte.js';
  import MAForm from '#lib/components/ui/MAForm.svelte';
  import MAButton from '#lib/components/ui/MAButton.svelte';
  import SessionPicker from '#lib/components/ui/SessionPicker.svelte';
  import { postponeSchema } from '#lib/tables/confirmation.js';
  import { m } from '#lib/paraglide/messages.js';
  import { toast } from '#lib/toaster.js';

  let {
    next,
    nextSession = null,
    timezone,
    durationHours,
  }: {
    next: string;
    /** The date the picker starts on (`YYYY-MM-DDTHH:mm`, the table's zone). */
    nextSession?: string | null;
    timezone: string;
    durationHours: number;
  } = $props();

  // svelte-ignore state_referenced_locally
  let startsAt = $state(nextSession ?? '');
  // svelte-ignore state_referenced_locally
  const reopen = actionForm({
    initial: { startsAtLocal: '', next },
    schema: postponeSchema,
    domain: 'table',
    errorMessage: m.manage_reopen_error,
    onSuccess: () => toast.success(m.toast_table_reopened()),
  });
  $effect(() => {
    const value = startsAt;
    untrack(() => reopen.change('startsAtLocal', value));
  });

  const error = $derived.by(() => {
    const code = reopen.errors.startsAtLocal?.[0];
    if (code === 'in_the_past') return m.manage_confirm_in_the_past();
    if (code === 'schedule_conflict') return m.manage_reopen_conflict();
    if (code) return m.manage_confirm_next_required();
    return reopen.errors._errors?.[0] && m.manage_reopen_error();
  });
</script>

<section
  aria-labelledby="table-reopen"
  class="mt-8 rounded-lg border border-surface-200-800 bg-surface-50-950 p-4 md:p-5"
>
  <h2 id="table-reopen" class="text-xl font-semibold">{m.manage_reopen_title()}</h2>
  <p class="mt-2 max-w-prose text-surface-700-300">{m.manage_reopen_text()}</p>
  <MAForm action="?/reopen" onsubmit={reopen.submit} class="mt-4">
    <input type="hidden" name="next" value={next} />
    <SessionPicker
      bind:startsAt
      duration={durationHours}
      {timezone}
      withDuration={false}
      name="startsAtLocal"
      label={m.manage_confirm_next_label()}
      invalid={!!error}
      describedby={error ? 'reopen-error' : undefined}
    />
    {#if error}
      <p id="reopen-error" role="alert" class="mt-3 text-sm font-semibold text-error-700-300">
        {error}
      </p>
    {/if}
    <MAButton type="submit" variant="primary" controller={reopen} class="mt-5 font-semibold">
      {m.manage_reopen_submit()}
    </MAButton>
  </MAForm>
</section>
