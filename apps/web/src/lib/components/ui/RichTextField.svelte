<script lang="ts">
  import TextInput from '#lib/components/ui/TextInput.svelte';
  import MATextArea from '#lib/components/ui/MATextArea.svelte';
  import MAButton from '#lib/components/ui/MAButton.svelte';
  import { onMount } from 'svelte';
  import type { Editor } from '@tiptap/core';
  import Icon from './Icon.svelte';
  import type { IconName } from '#lib/icons/names.js';
  import { m } from '#lib/paraglide/messages.js';
  import { cleanRichHtml, richTextLength, toPlainText } from '@mesaaberta/core/text/rich';
  import '../rich-text.css';

  // A WYSIWYG multiline field. `value` is the HTML subset of `#lib/text/rich`. Until the editor has
  // loaded (or without JavaScript) a plain <textarea> with the same `name` stands in for it: the
  // server turns plain text into paragraphs, so a native POST still saves.
  let {
    id,
    name,
    value = $bindable(),
    maxlength,
    rows = 4,
    invalid,
    describedby,
  }: {
    id: string;
    name: string;
    value?: string;
    /** What a reader sees, in characters; the server decides, this only warns. */
    maxlength: number;
    rows?: 3 | 4 | 5;
    invalid?: boolean | 'true';
    describedby?: string;
  } = $props();

  // Whole class names, so Tailwind sees them; an inline `style` would be blocked by the CSP.
  const MIN_HEIGHT = { 3: 'min-h-24', 4: 'min-h-32', 5: 'min-h-40' } as const;

  let host = $state<HTMLDivElement>();
  let toolbar = $state<HTMLDivElement>();
  let linkInput = $state<HTMLInputElement>();
  let editor = $state<Editor>();
  let ready = $state(false);
  // Bumped on every editor transaction, so the toolbar's pressed states are read again.
  let tick = $state(0);
  let linkOpen = $state(false);
  let linkUrl = $state('');
  let linkInvalid = $state(false);
  // The last HTML this component wrote to `value`, to tell an outside change from its own.
  let emitted = value ?? '';
  let stop = false;

  // A form that has not set the field yet passes nothing: it starts empty, as a bound <textarea> does.
  if (value === undefined) value = '';
  const html = $derived(value ?? '');
  const over = $derived(richTextLength(html) > maxlength);

  // Reading `tick` makes the toolbar's states follow the editor.
  const pressedOf = (tool: Tool) => {
    void tick;
    return Boolean(editor && tool.active?.(editor));
  };
  const disabledOf = (tool: Tool) => {
    void tick;
    return Boolean(editor && tool.disabled?.(editor));
  };

  type Tool = {
    id: string;
    /** The icon set has none for strikethrough, headings or numbered lists: those draw a text `glyph`. */
    icon?: IconName;
    glyph?: { text: string; class?: string };
    label: () => string;
    active?: (e: Editor) => boolean;
    run: (e: Editor) => void;
    disabled?: (e: Editor) => boolean;
  };

  const TOOLS: Tool[][] = [
    [
      {
        id: 'bold',
        icon: 'bold',
        label: () => m.rich_text_bold(),
        active: (e) => e.isActive('bold'),
        run: (e) => e.chain().focus().toggleBold().run(),
      },
      {
        id: 'italic',
        icon: 'italic',
        label: () => m.rich_text_italic(),
        active: (e) => e.isActive('italic'),
        run: (e) => e.chain().focus().toggleItalic().run(),
      },
      {
        id: 'underline',
        icon: 'underline',
        label: () => m.rich_text_underline(),
        active: (e) => e.isActive('underline'),
        run: (e) => e.chain().focus().toggleUnderline().run(),
      },
      {
        id: 'strikethrough',
        glyph: { text: 'S', class: 'line-through' },
        label: () => m.rich_text_strike(),
        active: (e) => e.isActive('strike'),
        run: (e) => e.chain().focus().toggleStrike().run(),
      },
    ],
    [
      {
        id: 'heading-2',
        glyph: { text: 'H2' },
        label: () => m.rich_text_heading_2(),
        active: (e) => e.isActive('heading', { level: 2 }),
        run: (e) => e.chain().focus().toggleHeading({ level: 2 }).run(),
      },
      {
        id: 'heading-3',
        glyph: { text: 'H3' },
        label: () => m.rich_text_heading_3(),
        active: (e) => e.isActive('heading', { level: 3 }),
        run: (e) => e.chain().focus().toggleHeading({ level: 3 }).run(),
      },
    ],
    [
      {
        id: 'list',
        icon: 'list',
        label: () => m.rich_text_bullet_list(),
        active: (e) => e.isActive('bulletList'),
        run: (e) => e.chain().focus().toggleBulletList().run(),
      },
      {
        id: 'list-ordered',
        glyph: { text: '1.' },
        label: () => m.rich_text_ordered_list(),
        active: (e) => e.isActive('orderedList'),
        run: (e) => e.chain().focus().toggleOrderedList().run(),
      },
      {
        id: 'quote',
        icon: 'quote',
        label: () => m.rich_text_quote(),
        active: (e) => e.isActive('blockquote'),
        run: (e) => e.chain().focus().toggleBlockquote().run(),
      },
      {
        id: 'code',
        icon: 'code',
        label: () => m.rich_text_code(),
        active: (e) => e.isActive('code') || e.isActive('codeBlock'),
        // Some text inside one block is code in a line; an empty cursor or several blocks, a code block.
        run: (e) => {
          const { empty, $from: start, $to: end } = e.state.selection;
          if (!empty && start.sameParent(end)) e.chain().focus().toggleCode().run();
          else e.chain().focus().toggleCodeBlock().run();
        },
      },
      {
        id: 'minus',
        icon: 'minus',
        label: () => m.rich_text_rule(),
        run: (e) => e.chain().focus().setHorizontalRule().run(),
      },
    ],
    [
      {
        id: 'link',
        icon: 'link',
        label: () => m.rich_text_link(),
        active: (e) => e.isActive('link'),
        run: (e) => openLink(e),
      },
    ],
    [
      {
        id: 'undo-2',
        icon: 'undo-2',
        label: () => m.rich_text_undo(),
        run: (e) => e.chain().focus().undo().run(),
        disabled: (e) => !e.can().undo(),
      },
      {
        id: 'redo-2',
        icon: 'redo-2',
        label: () => m.rich_text_redo(),
        run: (e) => e.chain().focus().redo().run(),
        disabled: (e) => !e.can().redo(),
      },
    ],
  ];

  function openLink(e: Editor) {
    linkUrl = (e.getAttributes('link').href as string | undefined) ?? '';
    linkInvalid = false;
    linkOpen = true;
    queueMicrotask(() => linkInput?.focus());
  }

  function applyLink() {
    if (!editor) return;
    const raw = linkUrl.trim();
    if (!raw) return removeLink();
    // A bare address ("exemplo.com") or e-mail is completed, as people type them.
    const href = /^[a-z][a-z0-9+.-]*:/i.test(raw)
      ? raw
      : raw.includes('@') && !raw.includes('/')
        ? `mailto:${raw}`
        : `https://${raw}`;
    if (!/^(https?:\/\/|mailto:)\S+$/i.test(href)) {
      linkInvalid = true;
      return;
    }
    editor.chain().focus().extendMarkRange('link').setLink({ href }).run();
    linkOpen = false;
  }

  function removeLink() {
    editor?.chain().focus().extendMarkRange('link').unsetLink().run();
    linkOpen = false;
  }

  function closeLink() {
    linkOpen = false;
    editor?.commands.focus();
  }

  // Arrow keys move along the toolbar and Tab leaves it: one stop in the page's tab order.
  function toolbarKeys(event: KeyboardEvent) {
    const keys = ['ArrowRight', 'ArrowLeft', 'Home', 'End'];
    if (!keys.includes(event.key) || !toolbar) return;
    const buttons = [...toolbar.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (at < 0) return;
    event.preventDefault();
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? buttons.length - 1
          : (at + (event.key === 'ArrowRight' ? 1 : -1) + buttons.length) % buttons.length;
    for (const button of buttons) button.tabIndex = -1;
    buttons[next].tabIndex = 0;
    buttons[next].focus();
  }

  onMount(() => {
    void (async () => {
      // Loaded on demand: the editor is a sizeable chunk and most pages never show one.
      const [{ Editor }, { StarterKit }] = await Promise.all([
        import('@tiptap/core'),
        import('@tiptap/starter-kit'),
      ]);
      if (stop || !host) return;
      const instance = new Editor({
        element: host,
        // The stylesheet is imported (rich-text.css); the CSP does not allow the style tag Tiptap would add.
        injectCSS: false,
        content: cleanRichHtml(html),
        extensions: [
          StarterKit.configure({
            heading: { levels: [2, 3] },
            link: { openOnClick: false, autolink: true, defaultProtocol: 'https' },
            dropcursor: false,
            gapcursor: false,
          }),
        ],
        editorProps: {
          attributes: {
            id,
            role: 'textbox',
            'aria-multiline': 'true',
            'aria-labelledby': `${id}-label`,
            class: `rich-text ${MIN_HEIGHT[rows]} p-3 outline-none`,
          },
        },
        onTransaction: () => {
          tick += 1;
        },
        onUpdate: ({ editor: updated }) => {
          emitted = updated.isEmpty ? '' : updated.getHTML();
          value = emitted;
        },
      });
      editor = instance;
      ready = true;
    })();
    return () => {
      stop = true;
      editor?.destroy();
    };
  });

  // A change from outside (a draft restored, the form reset) goes into the editor.
  $effect(() => {
    const next = html;
    if (!editor || next === emitted) return;
    emitted = next;
    editor.commands.setContent(cleanRichHtml(next), { emitUpdate: false });
  });

  $effect(() => {
    const dom = editor?.view.dom;
    if (!dom) return;
    if (invalid || over) dom.setAttribute('aria-invalid', 'true');
    else dom.removeAttribute('aria-invalid');
    if (describedby) dom.setAttribute('aria-describedby', describedby);
    else dom.removeAttribute('aria-describedby');
  });
</script>

<!-- Until the editor is ready (and without JavaScript) a plain textarea stands in: it is what a native
     POST submits, and the server makes paragraphs of it. Once the editor is ready the textarea is gone,
     so the label has one control, and a hidden input keeps the field's `name` with the HTML. -->
{#if ready}
  <input type="hidden" {name} value={html} />
{:else}
  <MATextArea
    {id}
    {name}
    {rows}
    value={toPlainText(html)}
    oninput={(event) => (value = event.currentTarget.value)}
    class="textarea w-full rounded-lg border-surface-200-800 bg-panel p-3"
    aria-invalid={invalid ? 'true' : undefined}
    aria-describedby={describedby}
  ></MATextArea>
{/if}

<!-- Always in the page, so the editor has an element to mount in; shown once it is ready. -->
<div
  hidden={!ready}
  class="rounded-lg border border-surface-200-800 bg-panel focus-within:outline-4 focus-within:outline-offset-2 focus-within:outline-primary-500 {invalid ||
  over
    ? 'border-error-500'
    : ''}"
>
  <div
    bind:this={toolbar}
    role="toolbar"
    tabindex="-1"
    aria-label={m.rich_text_toolbar()}
    onkeydown={toolbarKeys}
    class="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-surface-200-800 p-1"
  >
    <!-- Each group of tools stays together: a narrow field wraps between groups, and no rule is
         left dangling at the end of a line. -->
    {#each TOOLS as group, groupIndex (groupIndex)}
      <span class="flex items-center gap-1">
        {#each group as tool (tool.id)}
          {@const pressed = pressedOf(tool)}
          {@const disabled = disabledOf(tool)}
          <MAButton
            size="custom"
            type="button"
            title={tool.label()}
            aria-label={tool.label()}
            aria-pressed={tool.active ? pressed : undefined}
            {disabled}
            tabindex={groupIndex === 0 && tool.id === 'bold' ? 0 : -1}
            onmousedown={(event) => event.preventDefault()}
            onclick={() => editor && tool.run(editor)}
            class="btn-icon size-11 rounded-md hover:preset-tonal disabled:opacity-40 {pressed
              ? 'preset-tonal-primary'
              : ''}"
          >
            {#if tool.icon}
              <Icon name={tool.icon} size={18} />
            {:else if tool.glyph}
              <span aria-hidden="true" class="text-sm font-bold {tool.glyph.class ?? ''}">
                {tool.glyph.text}
              </span>
            {/if}
          </MAButton>
        {/each}
      </span>
    {/each}
  </div>

  {#if linkOpen}
    <div class="flex flex-wrap items-center gap-2 border-b border-surface-200-800 p-2">
      <label class="sr-only" for="{id}-link">{m.rich_text_link_url()}</label>
      <TextInput
        id="{id}-link"
        bind:element={linkInput}
        bind:value={linkUrl}
        type="text"
        inputmode="url"
        autocomplete="off"
        placeholder="https://"
        aria-invalid={linkInvalid ? 'true' : undefined}
        aria-describedby={linkInvalid ? `${id}-link-error` : undefined}
        onkeydown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            applyLink();
          } else if (event.key === 'Escape') {
            event.preventDefault();
            closeLink();
          }
        }}
        class="input h-11 min-w-0 flex-1 rounded-lg border-surface-200-800 px-3"
      />
      <MAButton
        size="custom"
        type="button"
        class="btn preset-filled-primary-500 btn-sm"
        onclick={applyLink}
      >
        {m.rich_text_link_apply()}
      </MAButton>
      {#if editor?.isActive('link')}
        <MAButton
          size="custom"
          type="button"
          class="btn btn-sm hover:preset-tonal"
          onclick={removeLink}
        >
          {m.rich_text_link_remove()}
        </MAButton>
      {/if}
      <MAButton
        size="custom"
        type="button"
        class="btn btn-sm hover:preset-tonal"
        onclick={closeLink}
      >
        {m.rich_text_link_cancel()}
      </MAButton>
      {#if linkInvalid}
        <p
          id="{id}-link-error"
          role="alert"
          class="w-full text-sm font-semibold text-error-700-300"
        >
          {m.rich_text_link_invalid()}
        </p>
      {/if}
    </div>
  {/if}

  <div bind:this={host}></div>
</div>
<p
  hidden={!ready}
  class="mt-1 text-right text-sm {over ? 'font-semibold text-error-700-300' : 'text-muted'}"
>
  {m.rich_text_count({ count: richTextLength(html), max: maxlength })}
</p>
