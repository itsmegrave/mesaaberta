<script lang="ts">
  // What an extension says about a table (`TableNote`): a gold badge on its card, or the block above
  // the join button on its page. The words are plain text; an icon the app does not have is left out.
  import type { TableNote } from '@mesaaberta/core/server/extensions/contract';
  import Icon from '#lib/components/ui/Icon.svelte';
  import type { IconName } from '#lib/icons/names.js';
  import { ICON_NAMES } from '#lib/icons/sprite.generated.js';

  let {
    note,
    variant,
    class: className = '',
  }: { note: TableNote; variant: 'badge' | 'block'; class?: string } = $props();

  const known = (name: string): name is IconName => ICON_NAMES.has(name);
</script>

{#if variant === 'badge'}
  <p
    data-table-note
    class="flex min-h-9 flex-wrap items-center gap-x-4 gap-y-1 bg-warning-500 px-4 py-1.5 text-sm leading-tight font-bold text-surface-950 {className}"
  >
    {#each note.badge as part, i (i)}
      <span class="inline-flex items-center gap-1.5">
        {#if known(part.icon)}<Icon name={part.icon} size={18} />{/if}
        {part.text}
      </span>
    {/each}
  </p>
{:else}
  <div
    data-table-note
    class="grid gap-1 rounded-lg border border-lamp bg-lamp-wash p-3 md:gap-2 md:p-4 {className}"
  >
    {#each note.lines as line, i (i)}
      <p class="flex gap-2 {i === 0 ? 'items-center text-lg leading-tight font-bold' : 'text-sm'}">
        {#if known(line.icon)}
          <Icon name={line.icon} size={i === 0 ? 24 : 18} class="text-lamp" />
        {/if}
        <span class="min-w-0">{line.text}</span>
      </p>
    {/each}
  </div>
{/if}
