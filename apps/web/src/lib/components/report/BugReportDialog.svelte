<script lang="ts">
  // "Relatar bug", from any page: what went wrong, sent with the page the person is on. It joins the
  // admins' report queue. Posts to the home page's action, so every page can use it.
  import { page } from '$app/state';
  import DialogActions from '#lib/components/ui/DialogActions.svelte';
  import DialogShell from '#lib/components/ui/DialogShell.svelte';
  import FormField from '#lib/components/ui/FormField.svelte';
  import MAForm from '#lib/components/ui/MAForm.svelte';
  import MATextArea from '#lib/components/ui/MATextArea.svelte';
  import { actionForm } from '#lib/forms/action-form.svelte.js';
  import { m } from '#lib/paraglide/messages.js';
  import { toast } from '#lib/toaster.js';
  import {
    BUG_CONTEXT_MAX,
    bugReportSchema,
    REPORT_DETAILS_MAX,
  } from '@mesaaberta/core/moderation/reports';

  let { open = $bindable(false) }: { open?: boolean } = $props();

  const form = actionForm({
    initial: { details: '', page: '/' },
    schema: bugReportSchema,
    refresh: false,
    errorMessage: m.bug_report_error,
    // A redirect (the session ended) or an error page means nothing was saved: say so here and keep
    // the text, instead of thanking the person or swapping the page behind the dialog.
    onResult: ({ type }) => {
      if (type === 'redirect' || type === 'error') throw new Error(type);
    },
    onSuccess: () => {
      open = false;
      form.reset();
      toast.success(m.bug_report_sent());
    },
  });
  // The path only: a query can hold a search or a one-time code.
  $effect(() => {
    if (open) form.change('page', page.url.pathname.slice(0, BUG_CONTEXT_MAX));
  });

  const codes: Record<string, () => string> = {
    too_small: m.bug_report_err_details,
    too_big: () => m.report_err_details({ max: REPORT_DETAILS_MAX }),
    rate_limited: m.bug_report_err_rate_limited,
  };
  const say = (code?: string) => (code ? (codes[code] ?? m.bug_report_error)() : undefined);
  const detailsError = $derived(say(form.errors.details?.[0]));
  const formError = $derived(say(form.errors._errors?.[0] ?? form.errors.page?.[0]));
</script>

<DialogShell
  bind:open
  size="lg"
  scroll
  sheet
  title={m.bug_report_title()}
  description={m.bug_report_lede()}
>
  <MAForm method="POST" action="/?/reportBug" onsubmit={form.submit} class="mt-4 grid gap-4">
    <input type="hidden" name="page" value={form.values.page} />
    <FormField
      id="bug-report-details"
      label={m.bug_report_details()}
      hint={m.bug_report_details_hint({ max: REPORT_DETAILS_MAX })}
      error={detailsError}
    >
      <MATextArea
        id="bug-report-details"
        name="details"
        rows={5}
        maxlength={REPORT_DETAILS_MAX}
        class="textarea rounded-lg border-control border-ink-muted bg-panel p-3"
        value={form.values.details}
        oninput={(event) => form.change('details', event.currentTarget.value)}
        aria-invalid={detailsError ? 'true' : undefined}
        aria-describedby="bug-report-details-hint{detailsError ? ' bug-report-details-error' : ''}"
      ></MATextArea>
    </FormField>
    {#if formError}
      <p role="alert" class="text-sm font-semibold text-error-700-300">{formError}</p>
    {/if}
    <DialogActions
      cancel={m.admin_dialog_cancel()}
      controller={form}
      confirm={m.bug_report_submit()}
    />
  </MAForm>
</DialogShell>
