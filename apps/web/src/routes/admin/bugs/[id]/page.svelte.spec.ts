import '../../../layout.css';
import { page } from 'vitest/browser';
import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import Page from './+page.svelte';

const row = (id: string) => ({
  id,
  details: `Relato ${id}`,
  bugContext: { page: '/t/mesa', browser: 'Firefox' },
  createdAt: new Date('2026-12-25T12:00:00Z'),
  reporter: { id: 'ana', username: 'ana' },
});
const data = (id: string, grouped: string[] = []) =>
  ({
    viewer: { timezone: 'America/Sao_Paulo' },
    report: {
      report: { ...row(id), targetType: 'bug', status: 'open', resolvedAt: null },
      bugReports: [id, ...grouped].map(row),
      can: { review: true, close: true },
    },
  }) as never;

describe('a bug', () => {
  it('lists every report, and separates any but the first', async () => {
    await render(Page, { data: data('a', ['b', 'c']) });

    await expect.element(page.getByText('Relato a')).toBeVisible();
    await expect.element(page.getByText('Relato c')).toBeVisible();
    expect(page.getByRole('button', { name: 'Separar' }).elements()).toHaveLength(2);
  });

  it('decides on the bug it shows when the page is reused for another', async () => {
    const screen = await render(Page, { data: data('a') });
    await screen.rerender({ data: data('b') });

    await page.getByRole('button', { name: 'Marcar como resolvido' }).click();
    await expect.element(page.getByRole('dialog')).toBeVisible();
    expect(document.querySelector<HTMLInputElement>('input[name="id"]')?.value).toBe('b');
  });
});
