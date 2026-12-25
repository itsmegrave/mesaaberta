<script lang="ts">
  import AdminPage from '#lib/components/admin/AdminPage.svelte';
  import ModerationDialog from '#lib/components/admin/ModerationDialog.svelte';
  import AdminPersonLink from '#lib/components/admin/ui/AdminPersonLink.svelte';
  import DetailList from '#lib/components/ui/DetailList.svelte';
  import DetailRow from '#lib/components/ui/DetailRow.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import StatusBadge, { type Status } from '#lib/components/ui/StatusBadge.svelte';
  import {
    closeReportSchema,
    reportIdSchema,
    RESOLUTION_NOTE_MAX,
  } from '@mesaaberta/core/moderation/reports';
  import { m } from '#lib/paraglide/messages.js';
  import { getLocale } from '#lib/paraglide/runtime.js';

  let { data } = $props();
  const { report: bug, bugReports, can } = $derived(data.report);
  const locale = getLocale();
  const when = (value: Date) =>
    new Intl.DateTimeFormat(locale, {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: data.viewer.timezone,
    }).format(value);
  const fields = $derived({ id: bug.id });
  const note = {
    name: 'note' as const,
    label: m.moderation_note(),
    hint: m.admin_bug_note_hint({ max: RESOLUTION_NOTE_MAX }),
  };
  const ghost = 'btn h-11 w-full rounded-lg btn-secondary px-4 font-semibold';
  const primary = 'btn h-11 w-full rounded-lg preset-filled-primary-500 px-4 font-semibold';
</script>

<AdminPage
  title={m.admin_bug_title()}
  eyebrow={m.admin_bug_eyebrow({ date: when(bug.createdAt) })}
  crumbs={[
    { label: m.nav_admin(), href: '/admin' },
    { label: m.admin_bugs_title(), href: '/admin/bugs' },
    { label: m.admin_bug_title() },
  ]}
>
  {#snippet status()}
    <p class="flex flex-wrap items-center gap-3">
      <StatusBadge status={`bug:${bug.status}` as Status} />
      {#if bugReports.length > 1}
        <span class="text-sm text-muted">{m.admin_bugs_grouped({ count: bugReports.length })}</span>
      {/if}
    </p>
  {/snippet}

  <div class="mt-8 grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
    <Panel title={m.admin_bug_reports()}>
      <ol class="mt-4 divide-y divide-surface-200-800 border-y border-surface-200-800">
        {#each bugReports as report (report.id)}
          <li class="py-4">
            <!-- Text the reporter typed: shown as text, never as markup. -->
            <p class="wrap-break-word whitespace-pre-line">
              {report.details || m.admin_report_no_details()}
            </p>
            <DetailList layout="label" class="mt-2">
              <DetailRow label={m.admin_bugs_col_reporter()}>
                <AdminPersonLink person={report.reporter} />
              </DetailRow>
              <DetailRow label={m.admin_bugs_col_filed()}>{when(report.createdAt)}</DetailRow>
              {#if report.bugContext}
                <DetailRow label={m.admin_bug_page()}>
                  <a class="anchor font-semibold break-all" href={report.bugContext.page}>
                    {report.bugContext.page}
                  </a>
                </DetailRow>
                <DetailRow label={m.admin_bug_browser()} class="wrap-anywhere">
                  {report.bugContext.browser}
                </DetailRow>
              {/if}
            </DetailList>
            {#if can.close && report.id !== bug.id}
              <ModerationDialog
                action="?/ungroup"
                schema={reportIdSchema}
                fields={{ id: report.id }}
                label={m.admin_bug_ungroup()}
                title={m.admin_bug_ungroup_title()}
                text={m.admin_bug_ungroup_text()}
                confirm={m.admin_bug_ungroup()}
                success={m.admin_bug_ungroup_done()}
                triggerClass="btn mt-2 h-11 rounded-lg btn-secondary px-4 font-semibold"
              />
            {/if}
          </li>
        {/each}
      </ol>
    </Panel>

    <Panel
      as="aside"
      title={m.admin_report_decision()}
      class="grid h-fit content-start gap-3 p-5 xl:sticky xl:top-6"
    >
      {#if can.close}
        <p class="text-sm text-muted">{m.admin_bug_decision_note()}</p>
      {:else}
        <p class="text-muted">{m.admin_bug_nothing_left()}</p>
        {#if bug.resolvedAt}
          <p>{m.admin_bug_closed()} {when(bug.resolvedAt)}</p>
        {/if}
        {#if bug.resolutionNote}
          <p class="wrap-break-word whitespace-pre-line text-muted">{bug.resolutionNote}</p>
        {/if}
      {/if}
      {#if can.review}
        <ModerationDialog
          action="?/review"
          schema={reportIdSchema}
          {fields}
          label={m.admin_report_review()}
          title={m.admin_report_review()}
          text={m.admin_bug_review_text()}
          confirm={m.admin_report_review()}
          success={m.admin_bug_review_done()}
          triggerClass={ghost}
        />
      {/if}
      {#if can.close}
        <ModerationDialog
          action="?/accept"
          schema={closeReportSchema}
          {fields}
          write={note}
          label={m.admin_bug_resolve()}
          title={m.admin_bug_resolve()}
          text={m.admin_bug_resolve_text()}
          confirm={m.admin_bug_resolve()}
          success={m.admin_bug_resolve_done()}
          triggerClass={primary}
        />
        <ModerationDialog
          action="?/dismiss"
          schema={closeReportSchema}
          {fields}
          write={note}
          label={m.admin_report_dismiss()}
          title={m.admin_report_dismiss()}
          text={m.admin_bug_dismiss_text()}
          confirm={m.admin_report_dismiss()}
          success={m.admin_bug_dismiss_done()}
          triggerClass={ghost}
        />
      {/if}
    </Panel>
  </div>
</AdminPage>
