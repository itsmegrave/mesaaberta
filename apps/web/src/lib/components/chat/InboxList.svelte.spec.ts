import '../../../routes/layout.css';
import { render } from 'vitest-browser-svelte';
import { describe, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import InboxList, { type InboxItem } from './InboxList.svelte';

const decorated = vi.hoisted(() => vi.fn<(username: string | null | undefined) => void>());
vi.mock('#lib/components/decorations.svelte', () => ({
  personDecorations: (username: () => string | null | undefined) => {
    decorated(username());
    return { current: undefined };
  },
}));

const direct: InboxItem = {
  id: 'chat-ana',
  kind: 'direct',
  title: 'ana',
  tableSlug: null,
  imageUrl: null,
  avatarUrl: null,
  lastMessageAt: new Date(),
  preview: { body: 'Olá!', own: false, sender: 'ana' },
  unread: 0,
  muted: false,
};

describe('inbox profile links', () => {
  it('opens the profile independently of selecting the conversation', async () => {
    const onselect = vi.fn();
    render(InboxList, { items: [direct], page: 1, pages: 1, onselect });
    const profile = page.getByRole('link', { name: '@ana', exact: true });
    await expect.element(profile).toHaveAttribute('href', '/u/ana');
    expect(document.querySelector('a a')).toBeNull();
    document
      .querySelector('a[href="/u/ana"]')!
      .addEventListener('click', (event) => event.preventDefault(), { once: true });
    await profile.click();
    expect(onselect).not.toHaveBeenCalled();
    await page.getByRole('link', { name: '@ana Olá!', exact: true }).click();
    expect(onselect).toHaveBeenCalledWith('chat-ana');
  });

  it("asks for the person's decoration, and for none on a table named like a person", async () => {
    decorated.mockClear();
    const table: InboxItem = { ...direct, id: 'chat-table', kind: 'table', tableSlug: 'ana' };
    render(InboxList, { items: [direct, table], page: 1, pages: 1 });
    await expect.element(page.getByRole('link', { name: 'ana @ana: Olá!' })).toBeInTheDocument();
    expect(decorated.mock.calls).toEqual([['ana'], [null]]);
  });

  it('links the sender in a table preview', async () => {
    render(InboxList, {
      items: [{ ...direct, kind: 'table', title: 'Aventura' }],
      page: 1,
      pages: 1,
    });
    await expect
      .element(page.getByRole('link', { name: '@ana', exact: true }))
      .toHaveAttribute('href', '/u/ana');
    await expect
      .element(page.getByRole('link', { name: 'Aventura @ana: Olá!', exact: true }))
      .toHaveAttribute('href', '/m/chat-ana');
  });

  it('labels an admin conversation "[Admin] @username"', async () => {
    render(InboxList, { items: [{ ...direct, admin: true }], page: 1, pages: 1 });
    await expect
      .element(page.getByRole('link', { name: '[Admin] @ana Olá!', exact: true }))
      .toHaveAttribute('href', '/m/chat-ana');
  });
});
