<script lang="ts">
  import MAButton from '#lib/components/ui/MAButton.svelte';
  import Icon from '#lib/components/ui/Icon.svelte';
  import SelectMenu from '#lib/components/ui/SelectMenu.svelte';
  import SelectSheet from '#lib/components/ui/SelectSheet.svelte';
  import type { IconName } from '#lib/icons/names.js';
  // Every pick-from-a-list field, one or several picks; the picks are submitted as hidden inputs,
  // one per value. On a wide screen a long list (the ~700 RPG systems) is Skeleton's Combobox, its
  // input the search, and a short one a button over a list (SelectMenu). On a phone the field is a
  // button that opens a bottom sheet (SelectSheet), so a tap never raises the keyboard. Until the
  // page is interactive an inert box of the same size stands in.
  // With `suggestLabel`, a name the list lacks can be picked as it was typed:
  // it is submitted as `new:<name>` (see $lib/tables/catalog) for the server to take as a suggestion.
  import { Combobox, Portal, useListCollection } from '@skeletonlabs/skeleton-svelte';
  import { onMount } from 'svelte';
  import { MediaQuery } from 'svelte/reactivity';
  import { m } from '#lib/paraglide/messages.js';
  import {
    SEARCH_FROM,
    SelectState,
    WIDE,
    type SelectItem,
  } from '#lib/components/ui/select.svelte.js';

  let {
    id,
    name,
    label,
    items,
    value = $bindable([]),
    multiple = false,
    showPicks = true,
    compact = false,
    disabled = false,
    inDialog = false,
    icon,
    summary = false,
    active,
    placeholder,
    required = false,
    invalid = false,
    labelClass = 'font-semibold',
    class: rootClass = '',
    controlClass = '',
    onchange,
    suggestLabel,
    pendingLabel = '',
    search,
  }: {
    id: string;
    /** The form field: one value when single, the key repeated for each pick when multiple. */
    name: string;
    label: string;
    items: SelectItem[];
    value?: string[];
    multiple?: boolean;
    /** Several picks: show them as removable chips under the box. Off when the page shows them. */
    showPicks?: boolean;
    /** A shorter box (44px, the least a touch target takes), for a filter or a page size. */
    compact?: boolean;
    disabled?: boolean;
    /**
     * Inside a dialog: the list opens in place (a dialog keeps out whatever is drawn outside it) and
     * is positioned on the screen, so the dialog's own scrolling does not cut it.
     */
    inDialog?: boolean;
    /** Drawn at the start of the box. */
    icon?: IconName;
    /** Several picks, shown closed as the first one and "+N" ("Discord +1") instead of as chips. */
    summary?: boolean;
    /**
     * Whether the pick narrows the list, which a compact box shows with the primary border. By
     * default any pick does; an order, or the "Todos" a list opens on, passes false.
     */
    active?: boolean;
    placeholder: string;
    required?: boolean;
    invalid?: boolean;
    labelClass?: string;
    /** On the wrapper of the label, the control and the picks, to lay them out. */
    class?: string;
    /** On the box itself, to size it apart from its label ("Ordenar"). */
    controlClass?: string;
    /** After a pick is added or removed, once the hidden inputs are updated. */
    onchange?: (value: string[]) => void;
    /** The option that picks a name the list lacks ("Sugerir “x”"). Without it, none is offered. */
    suggestLabel?: (name: string) => string;
    /** Next to a pending entry and a suggested name: "em análise". */
    pendingLabel?: string;
    /** A search box over the list; by default only past 10 options or with `suggestLabel`. */
    search?: boolean;
  } = $props();

  let mounted = $state(false);
  onMount(() => (mounted = true));

  const wide = new MediaQuery(WIDE, true);
  const searchable = $derived(search ?? (items.length >= SEARCH_FROM || !!suggestLabel));

  const select = new SelectState(() => ({
    items,
    value,
    multiple,
    summary,
    suggestLabel,
    pendingLabel,
    set: (next) => (value = next),
    onchange,
  }));

  // The combobox's input is the search: it shows what is being typed, otherwise the picked name
  // (single), the summary of several, or nothing (several, whose picks are chips).
  // The list is built when it opens: a closed one would put an inline `style` on the page, which
  // the CSP refuses.
  let open = $state(false);
  const inputValue = $derived(
    select.typed ??
      (!value[0]
        ? ''
        : multiple
          ? summary && !open
            ? select.summarized
            : ''
          : select.nameOf(value[0])),
  );
  const collection = $derived(
    useListCollection({
      items: select.options,
      itemToString: (item) => item.name,
      itemToValue: (item) => item.slug,
    }),
  );

  // One box, like the other inputs. Skeleton gives the Combobox input its own `input` look and the
  // trigger a tonal button pinned inside the control; both are undone below so only this box draws.
  // A compact filter box with a pick that narrows the list takes the primary border; an empty one, or
  // an order, the quiet line. Form fields keep the muted-ink border of the other inputs.
  const border = $derived(
    invalid
      ? 'border-error-500'
      : (compact || summary) && (active ?? value.length > 0)
        ? 'border-primary-500'
        : compact
          ? 'border-surface-200-800'
          : 'border-ink-muted',
  );
  const control = $derived(
    `flex ${compact ? 'h-11' : 'h-11'} w-full items-center overflow-hidden rounded-lg border-control ${border} bg-panel focus-within:outline-4 focus-within:outline-offset-2 focus-within:outline-primary-500 ${controlClass}`,
  );
  const inputClass =
    'h-full min-w-0 flex-1 rounded-none! border-0! bg-transparent px-3 text-sm shadow-none! ring-0! outline-none focus:ring-0!';
  const triggerClass =
    'static flex h-full w-12 shrink-0 transform-none items-center justify-center rounded-none! border-0! bg-transparent text-muted hover:bg-surface-wash';
</script>

{#snippet extras()}
  {#if multiple && showPicks && value.length > 0}
    <ul
      class="mt-2 flex flex-wrap gap-2 md:col-start-2"
      aria-label={m.search_select_picked({ label })}
    >
      {#each value as slug (slug)}
        <li>
          <MAButton
            size="custom"
            type="button"
            class="inline-flex h-11 items-center gap-1 rounded-lg preset-filled-primary-500 pr-2 pl-3 text-sm font-semibold"
            aria-label={m.search_select_remove({ name: select.chipName(slug) })}
            onclick={() => select.remove(slug)}
          >
            {select.nameOf(slug)}{#if select.isPending(slug) && pendingLabel}<span
                class="text-xs font-normal opacity-80"
              >
                · {pendingLabel}
              </span>{/if}
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              aria-hidden="true"
            >
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </MAButton>
        </li>
      {/each}
    </ul>
  {/if}

  <div hidden>
    {#each value as slug (slug)}<input type="hidden" {name} value={slug} />{/each}
  </div>
{/snippet}

{#snippet list()}
  <Combobox.Positioner class="z-50!">
    <Combobox.Content
      class="max-h-72 overflow-y-auto card border border-surface-200-800 bg-surface-100-900 p-1 shadow-2xl"
    >
      {#each select.options as item (item.slug)}
        <Combobox.Item
          {item}
          class="flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-md p-2 text-sm data-highlighted:preset-tonal"
        >
          <Combobox.ItemText>
            {item.name}{#if item.pending && pendingLabel}
              <span class="text-xs font-normal text-muted">{pendingLabel}</span>{/if}
          </Combobox.ItemText>
          <Combobox.ItemIndicator class="shrink-0 text-primary-500">
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M5 12l5 5L20 7" />
            </svg>
          </Combobox.ItemIndicator>
        </Combobox.Item>
      {:else}
        <li class="p-2 text-sm text-muted">{m.search_select_none()}</li>
      {/each}
      {#if select.hidden > 0}
        <li class="p-2 text-sm text-muted" aria-hidden="true">
          {m.search_select_more({ count: select.hidden })}
        </li>
      {/if}
    </Combobox.Content>
  </Combobox.Positioner>
{/snippet}

{#if mounted && !wide.current}
  <SelectSheet
    {id}
    {label}
    {labelClass}
    {rootClass}
    controlClass={control}
    {placeholder}
    {icon}
    {invalid}
    {disabled}
    {multiple}
    {searchable}
    {pendingLabel}
    {select}
    {extras}
  />
{:else if mounted && !searchable}
  <SelectMenu
    {id}
    {label}
    {labelClass}
    {rootClass}
    controlClass={control}
    {placeholder}
    {icon}
    {invalid}
    {disabled}
    {multiple}
    {inDialog}
    {pendingLabel}
    {select}
    {extras}
  />
{:else if mounted}
  <Combobox
    class={rootClass}
    {collection}
    {open}
    {multiple}
    {value}
    {inputValue}
    {placeholder}
    {required}
    {invalid}
    {disabled}
    translations={{
      // Read out by screen readers. The library's own texts are in English, and it counts only the
      // options drawn.
      noResults: m.search_select_none(),
      resultsCount: (count) => m.search_select_results({ count: count + select.hidden }),
      highlightedItem: ({ label, selected }) =>
        selected ? m.search_select_chosen({ name: label }) : label,
    }}
    ids={{ input: id }}
    openOnClick
    closeOnSelect={!multiple}
    selectionBehavior={multiple ? 'clear' : 'replace'}
    inputBehavior="autohighlight"
    positioning={{ sameWidth: true, fitViewport: true, strategy: inDialog ? 'fixed' : 'absolute' }}
    onInputValueChange={(details) => {
      // Typing narrows the list; a pick or a clear shows it whole again.
      select.typed = details.reason === 'input-change' ? details.inputValue : null;
    }}
    onOpenChange={(details) => {
      open = details.open;
      if (!details.open) select.typed = null;
    }}
    onValueChange={(details) => select.commit(details.value)}
  >
    <Combobox.Label class={labelClass}>{label}</Combobox.Label>
    <Combobox.Control class={control}>
      {#if icon}<Icon name={icon} size={18} class="ml-3 text-muted" />{/if}
      <Combobox.Input class={inputClass} aria-invalid={invalid || undefined} />
      <Combobox.Trigger class={triggerClass} aria-label={m.search_select_open({ label })}>
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="M6 9l6 6 6-6" />
        </svg>
      </Combobox.Trigger>
    </Combobox.Control>
    {#if open}
      {#if inDialog}{@render list()}{:else}<Portal>{@render list()}</Portal>{/if}
    {/if}

    {@render extras()}
  </Combobox>
{:else}
  <!-- Until the page is interactive: the box as it will be, so nothing moves when it is. -->
  <div class={rootClass}>
    <span class="block {labelClass}">{label}</span>
    <div class={control} aria-hidden="true">
      {#if icon}<Icon name={icon} size={18} class="ml-3 text-muted" />{/if}
      <span class="min-w-0 flex-1 truncate px-3 text-sm {select.shown ? '' : 'text-muted'}">
        {select.shown || placeholder}
      </span>
    </div>
  </div>
{/if}
