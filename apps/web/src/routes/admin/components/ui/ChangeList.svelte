<script lang="ts">
  import { dayLabel, timeLabel } from '#lib/admin/format.js';
  import type { Changes } from '@mesaaberta/core/server/events/types';
  import { m } from '#lib/paraglide/messages.js';
  import { getLocale } from '#lib/paraglide/runtime.js';

  /** What an edit changed, field by field, from and to. Private fields say only that they changed. */
  let {
    changes,
    zone,
    class: className = '',
  }: { changes: Changes; zone: string; class?: string } = $props();

  const locale = getLocale();

  const FIELDS: Record<string, () => string> = {
    title: m.history_field_title,
    description: m.history_field_description,
    extraInfo: m.history_field_extraInfo,
    welcomeMessage: m.history_field_welcomeMessage,
    kind: m.history_field_kind,
    capacity: m.history_field_capacity,
    minPlayers: m.history_field_minPlayers,
    plannedSessions: m.history_field_plannedSessions,
    safetyTools: m.history_field_safetyTools,
    contentRating: m.history_field_contentRating,
    sessionSize: m.history_field_sessionSize,
    status: m.history_field_status,
    startsAt: m.history_field_startsAt,
    durationMinutes: m.history_field_durationMinutes,
    timezone: m.history_field_timezone,
    recurrence: m.history_field_recurrence,
    until: m.history_field_until,
    joinMode: m.history_field_joinMode,
    modality: m.history_field_modality,
    locationArea: m.history_field_locationArea,
    joinDetails: m.history_field_joinDetails,
    postalCode: m.history_field_postalCode,
    locationNeighbourhood: m.history_field_locationNeighbourhood,
    locationCity: m.history_field_locationCity,
    locationState: m.history_field_locationState,
    system: m.history_field_system,
    platforms: m.history_field_platforms,
    tags: m.history_field_tags,
    image: m.history_field_image,
    username: m.history_field_username,
    name: m.history_field_name,
    ageRange: m.history_field_ageRange,
    gender: m.history_field_gender,
    genderOther: m.history_field_genderOther,
    city: m.history_field_city,
    links: m.history_field_links,
  };
  const fieldLabel = (field: string) => FIELDS[field]?.() ?? field;

  /** The words for the few values the record keeps as codes. */
  const WORDS: Record<string, Record<string, () => string>> = {
    kind: {
      campaign: m.table_kind_campaign,
      one_shot: m.table_kind_one_shot,
      adventure: m.table_kind_adventure,
      open: m.table_kind_open,
    },
    status: { active: m.status_table_active, not_held: m.status_table_not_held },
    modality: { online: m.table_modality_online, in_person: m.table_modality_in_person },
    joinMode: { auto: m.history_value_join_auto, approval: m.history_value_join_approval },
  };

  // The page loaders revive ISO strings into Dates, so a date arrives as either.
  function show(field: string, value: string | number | boolean | Date | null) {
    if (value === null) return m.history_value_empty();
    if (
      (field === 'startsAt' || field === 'until') &&
      (typeof value === 'string' || value instanceof Date)
    ) {
      const date = new Date(value);
      return `${dayLabel(date, locale, zone)}, ${timeLabel(date, locale, zone)}`;
    }
    return WORDS[field]?.[String(value)]?.() ?? String(value);
  }
</script>

<dl class="grid gap-1 text-sm {className}">
  {#each Object.entries(changes) as [field, change] (field)}
    <div class="flex flex-wrap gap-x-2">
      <dt class="font-semibold">{fieldLabel(field)}:</dt>
      <dd class="min-w-0 wrap-break-word text-muted">
        {#if 'redacted' in change}
          {m.history_changed_hidden()}
        {:else}
          {m.history_arrow({
            from: show(field, change.from),
            to: show(field, change.to),
          })}
        {/if}
      </dd>
    </div>
  {/each}
</dl>
