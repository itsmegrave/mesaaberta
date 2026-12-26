import { page } from 'vitest/browser';
import { describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import ChatHeader from './ChatHeader.svelte';

const decorated = vi.hoisted(() => vi.fn<(username: string | null | undefined) => void>());
vi.mock('#lib/components/decorations.svelte', () => ({
  personDecorations: (username: () => string | null | undefined) => {
    decorated(username());
    return { current: undefined };
  },
}));

const direct = {
  kind: 'direct' as const,
  table: null,
  other: { username: 'bruno', avatarUrl: null },
  muted: false,
};
const trail = () => page.getByRole('navigation', { name: 'Trilha de navegação' });

describe('ChatHeader', () => {
  it('in the drawer, is the trail "Mensagens › name": the first crumb shows the list again', async () => {
    const onback = vi.fn();
    render(ChatHeader, { conversation: direct, onback });

    await trail().getByRole('button', { name: 'Mensagens' }).click();

    expect(onback).toHaveBeenCalledOnce();
    await expect
      .element(trail().getByRole('link', { name: '@bruno' }))
      .toHaveAttribute('aria-current', 'page');
  });

  it('has no back arrow or "Voltar" button', async () => {
    render(ChatHeader, { conversation: direct, onback: () => {} });

    expect(page.getByRole('button', { name: /voltar/i }).elements()).toHaveLength(0);
    expect(page.getByRole('link', { name: /voltar/i }).elements()).toHaveLength(0);
  });

  it('on a page, is the shared trail from "Início" through "Mensagens"', async () => {
    render(ChatHeader, { conversation: direct });

    await expect
      .element(trail().getByRole('link', { name: 'Início' }))
      .toHaveAttribute('href', '/');
    await expect
      .element(trail().getByRole('link', { name: 'Mensagens' }))
      .toHaveAttribute('href', '/messages');
    await expect.element(trail().getByText('@bruno')).toHaveAttribute('aria-current', 'page');
  });

  it('names a table conversation after the table and links to it', async () => {
    render(ChatHeader, {
      conversation: {
        kind: 'table',
        table: { slug: 'a-torre', title: 'A Torre', imageUrl: null },
        other: null,
        muted: false,
      },
      onback: () => {},
    });

    await expect
      .element(trail().getByRole('link', { name: 'A Torre' }))
      .toHaveAttribute('href', '/t/a-torre');
  });

  it("asks for the person's decoration, and for none on a table", async () => {
    decorated.mockClear();
    const onback = () => {};
    render(ChatHeader, { conversation: direct, onback });
    render(ChatHeader, {
      onback,
      conversation: {
        kind: 'table',
        table: { slug: 'bruno', title: 'bruno', imageUrl: null },
        other: null,
        muted: false,
      },
    });
    await expect.element(trail().first()).toBeInTheDocument();
    expect(decorated.mock.calls).toEqual([['bruno'], [null]]);
  });

  it('offers reporting and blocking the person only when the thread passes them', async () => {
    const onreport = vi.fn();
    const onblock = vi.fn();
    render(ChatHeader, { conversation: direct, onreport, onblock });

    await page.getByRole('button', { name: 'Mais ações: @bruno' }).click();
    await page.getByRole('menuitem', { name: 'Bloquear @bruno…' }).click();
    expect(onblock).toHaveBeenCalledOnce();
    expect(onreport).not.toHaveBeenCalled();
  });

  it('has no ⋮ without them', async () => {
    render(ChatHeader, { conversation: direct });
    expect(page.getByRole('button', { name: /Mais ações/ }).elements()).toHaveLength(0);
  });

  it('has no "Bloquear" for someone already blocked', async () => {
    render(ChatHeader, {
      conversation: { ...direct, blocked: true },
      onreport: () => {},
      onblock: () => {},
    });
    await page.getByRole('button', { name: 'Mais ações: @bruno' }).click();
    await expect.element(page.getByRole('menuitem', { name: 'Denunciar @bruno…' })).toBeVisible();
    expect(page.getByRole('menuitem', { name: /Bloquear/ }).elements()).toHaveLength(0);
  });

  it('titles an admin conversation "[Admin] @username" and offers no block', async () => {
    render(ChatHeader, {
      conversation: { ...direct, admin: true },
      onreport: () => {},
      onblock: () => {},
    });

    await expect
      .element(trail().getByText('[Admin] @bruno'))
      .toHaveAttribute('aria-current', 'page');
    await page.getByRole('button', { name: /Mais ações/ }).click();
    await expect.element(page.getByRole('menuitem', { name: /Denunciar/ })).toBeVisible();
    expect(page.getByRole('menuitem', { name: /Bloquear/ }).elements()).toHaveLength(0);
  });
});
