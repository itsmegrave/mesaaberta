import '../../layout.css';
import { page } from 'vitest/browser';
import { beforeEach, describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import Page from './+page.svelte';

const bug = (n: number, over = {}) => ({
  id: `00000000-0000-4000-8000-00000000000${n}`,
  targetType: 'bug',
  status: 'open',
  details: `Bug número ${n}`,
  bugContext: { page: '/t/mesa', browser: 'Firefox' },
  grouped: 1,
  reporter: 'ana',
  createdAt: new Date('2026-12-25T12:00:00Z'),
  ...over,
});
const show = (rows: object[]) =>
  render(Page, {
    data: {
      bugs: {
        rows,
        total: rows.length,
        pages: 1,
        page: 1,
        pageSize: 20,
        status: 'waiting',
        target: 'all',
        sort: { id: 'filed', dir: 'desc' },
        counts: { waiting: rows.length, resolved: 0, dismissed: 0, all: rows.length },
      },
    } as never,
  });

describe('the bugs list', () => {
  beforeEach(async () => {
    await page.viewport(1280, 900);
  });

  it('groups the chosen bugs, once there are two', async () => {
    await show([bug(1), bug(2), bug(3, { grouped: 4 })]);
    const group = page.getByRole('button', { name: 'Agrupar' });
    await expect.element(page.getByRole('table').getByText('4 relatos · /t/mesa')).toBeVisible();

    await page.getByRole('checkbox', { name: 'Selecionar bug: Bug número 1' }).click();
    await group.click();
    expect(page.getByRole('dialog').elements()).toHaveLength(0);

    await page.getByRole('checkbox', { name: 'Selecionar bug: Bug número 3' }).click();
    await group.click();
    await expect
      .element(page.getByRole('dialog', { name: 'Agrupar 2 bugs em um só?' }))
      .toBeVisible();
    expect(document.querySelector<HTMLInputElement>('input[name="ids"]')?.value).toBe(
      [bug(1).id, bug(3).id].join(','),
    );
  });

  it('offers no grouping when only one bug is waiting', async () => {
    await show([bug(1), bug(2, { status: 'resolved' })]);

    await expect.element(page.getByRole('link', { name: 'Bug número 1' })).toBeVisible();
    expect(page.getByRole('checkbox').elements()).toHaveLength(0);
    expect(page.getByRole('button', { name: 'Agrupar' }).elements()).toHaveLength(0);
  });
});
