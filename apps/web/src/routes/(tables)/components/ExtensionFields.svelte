<script lang="ts">
  // The fields an installed extension adds to a table's form, drawn by its own component. Its
  // controls are named `ext.<extension>.<field>`, and the save hands them to that extension. Fields
  // that fail to load are not sent, and a save without them changes nothing of theirs.
  import type { TableFieldsCard } from '@mesaaberta/core/server/extensions/contract';
  import { tableFields } from '#lib/extensions/panels.js';
  import type { TableFieldsProps } from '#lib/extensions/table-fields-types.js';

  let {
    ext,
    card,
    kind,
    error,
  }: {
    ext: string;
    card: TableFieldsCard;
    kind: TableFieldsProps['kind'];
    /** The code a field was refused with, by its whole name. */
    error: (name: string) => string | undefined;
  } = $props();

  const name = (field: string) => `ext.${ext}.${field}`;

  const component = $derived(
    Object.hasOwn(tableFields, card.kind)
      ? tableFields[card.kind]().then(
          (loaded) => loaded.default,
          async (failure: unknown) => {
            console.error('extension.load_failed', {
              resourceType: 'table_fields',
              resourceId: card.kind,
            });
            // `@sentry/core`, not the SDK: a dynamic import keeps every export (Replay too).
            const Sentry = await import('@sentry/core');
            Sentry.captureException(failure, {
              tags: { resourceType: 'table_fields', resourceId: card.kind },
            });
            return null;
          },
        )
      : Promise.resolve(null),
  );
</script>

{#await component then Fields}
  {#if Fields}<Fields {card} {name} {kind} error={(field) => error(name(field))} />{/if}
{/await}
