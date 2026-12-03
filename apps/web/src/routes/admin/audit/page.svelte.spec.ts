import '../../layout.css';
import { page } from 'vitest/browser';
import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import Page from './+page.svelte';

const row = (over = {}) => ({
  id: crypto.randomUUID(),
  type: 'TableEdited',
  at: new Date('2026-12-02T15:30:00Z'),
  by: 'joao',
  table: 'O Rei do Gado',
  subject: null,
  name: null,
  title: 'O Rei do Gado',
  reportId: null,
  eventType: null,
  section: null,
  badgeId: null,
  changes: null,
  ...over,
});
const show = (rows: ReturnType<typeof row>[]) =>
  render(Page, {
    data: {
      log: { rows, total: rows.length, pages: 1, page: 1, pageSize: 50, kind: 'all', query: '' },
      viewer: { timezone: 'America/Sao_Paulo' },
    } as never,
  });

describe('admin audit log', () => {
  it('shows what a table edit changed, and only that a private field changed', async () => {
    show([
      row({
        changes: { capacity: { from: 4, to: 5 }, joinDetails: { redacted: true } },
      }),
    ]);
    await expect.element(page.getByText('4 → 5')).toBeVisible();
    await expect.element(page.getByText('alterado (o valor não é guardado)')).toBeVisible();
  });

  it('shows a new date in the viewer zone, as the loader revives it', async () => {
    show([
      row({
        type: 'TableUpdated',
        changes: {
          startsAt: {
            from: new Date('2026-12-05T22:00:00Z'),
            to: new Date('2026-12-06T22:00:00Z'),
          },
        },
      }),
    ]);
    expect(document.body.textContent).not.toMatch(/Coordinated Universal Time|GMT\+0000/);
    await expect.element(page.getByText(/19:00.*→.*19:00/)).toBeVisible();
  });

  it('gives a decision that is not an edit no change list', async () => {
    show([row({ type: 'AccountBanned', table: null, title: null })]);
    expect(document.body.textContent).not.toMatch(/sem detalhes/);
  });

  it('says an edit recorded before the log kept changes has no details', async () => {
    show([row()]);
    await expect.element(page.getByText('sem detalhes (registro anterior)')).toBeVisible();
  });
});
