import '../../../layout.css';
import { page } from 'vitest/browser';
import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import Page from './+page.svelte';

const badge = {
  badgeId: 'regular-player-2',
  kind: 'rule',
  goal: 25,
  rule: { count: 'sessions_played', goal: 25 },
  saved: false,
  paused: false,
  triggers: ['TableConcluded', 'TableSessionHeld'],
  ladder: [
    { badgeId: 'regular-player-1', goal: 5, holders: 268 },
    { badgeId: 'regular-player-2', goal: 25, holders: 2 },
    { badgeId: 'regular-player-3', goal: 100, holders: 0 },
  ],
  total: 2,
  revoked: 1,
  page: 1,
  pageSize: 20,
  holders: [
    { id: 'a', username: 'ana', awardedAt: new Date('2026-12-24T12:00:00Z'), source: 'rule' },
    { id: 'b', username: 'bia', awardedAt: new Date('2026-10-26T12:00:00Z'), source: 'backfill' },
  ],
};
const show = (changes = {}) =>
  render(Page, {
    data: { badge: { ...badge, ...changes }, viewer: { timezone: 'America/Recife' } } as never,
  });

describe('admin badge page', () => {
  it('says the rule, what counts, when it is checked, the ladder and who holds it', async () => {
    await page.viewport(1280, 900);
    show();

    await expect
      .element(page.getByRole('heading', { name: 'Presença constante II', level: 1 }))
      .toBeVisible();
    const rule = page.getByRole('region', { name: 'Regra' });
    await expect.element(rule.getByText('Jogar 25 sessões.')).toBeVisible();
    await expect.element(rule.getByText(/Cada sessão realizada que a pessoa jogou/)).toBeVisible();
    await expect.element(rule.getByText(/marcou falta/)).toBeVisible();
    // Two events, one sentence.
    expect(rule.getByText(/Quando uma sessão é confirmada/).elements()).toHaveLength(1);
    await expect
      .element(rule.getByRole('link', { name: /Presença constante II Meta: 25/ }))
      .toHaveAttribute('aria-current', 'page');
    const table = page.getByRole('table');
    await expect
      .element(table.getByRole('link', { name: '@ana' }))
      .toHaveAttribute('href', '/admin/users/a');
    await expect.element(table.getByText('Retroativa')).toBeVisible();
  });

  it('works on a phone, for a badge only the team gives, with nobody holding it', async () => {
    await page.viewport(390, 844);
    show({
      badgeId: 'community-helper',
      kind: 'manual',
      goal: null,
      rule: null,
      triggers: [],
      ladder: [],
      total: 0,
      holders: [],
    });

    await expect.element(page.getByText('Nunca: quem entrega é a equipe.')).toBeVisible();
    await expect.element(page.getByText('Ninguém tem esta conquista ainda.').last()).toBeVisible();
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390);
  });
});
