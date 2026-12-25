import '../../../layout.css';
import { page } from 'vitest/browser';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import Page from './+page.svelte';

vi.mock('$app/forms', async (original) => ({
  ...(await original<typeof import('$app/forms')>()),
  applyAction: vi.fn(),
}));

const user = {
  id: '00000000-0000-4000-8000-000000000001',
  username: 'ana',
  name: 'Ana Souza',
  status: 'active' as const,
  city: 'Recife',
  timezone: 'America/Recife',
  createdAt: new Date('2026-08-01T12:00:00Z'),
  updatedAt: new Date('2026-09-01T12:00:00Z'),
};
const show = (over = {}) =>
  render(Page, {
    data: {
      user,
      standing: 'active',
      activity: { playing: 2, running: 1, rating: { score: 4.5, count: 3, isNew: false } },
      avatar: null,
      moderation: { ban: null, canModerate: true, acceptedTableReports: 1 },
      back: '/admin/users',
      history: { entries: [], more: false, retentionDays: 90 },
      viewer: { timezone: 'America/Recife' },
      ...over,
    } as never,
  });
const ban = (until: Date | null) => ({
  at: new Date('2026-09-10T12:00:00Z'),
  until,
  reason: 'Spam',
});

describe('admin user page', () => {
  beforeEach(async () => {
    await page.viewport(1280, 900);
  });

  it('says how the account stands, in a badge and one line of what it means', async () => {
    show();

    await expect.element(page.getByText('Ativo', { exact: true })).toBeVisible();
    await expect.element(page.getByText('Entra, abre mesas e joga normalmente.')).toBeVisible();
  });

  it('says suspended until a date, and banned with no way back', async () => {
    const screen = await show({
      standing: 'suspended',
      moderation: {
        ban: ban(new Date('2026-12-01T12:00:00Z')),
        canModerate: true,
        acceptedTableReports: 0,
      },
    });
    await expect.element(page.getByText('Suspenso', { exact: true })).toBeVisible();
    await expect.element(page.getByText(/Sem acesso até/)).toBeVisible();

    await screen.rerender({
      data: {
        user,
        standing: 'banned',
        activity: { playing: 0, running: 0, rating: { score: null, count: 0, isNew: true } },
        avatar: null,
        moderation: { ban: ban(null), canModerate: true, acceptedTableReports: 0 },
        back: '/admin/users',
        history: { entries: [], more: false, retentionDays: 90 },
        viewer: { timezone: 'America/Recife' },
      } as never,
    });
    await expect.element(page.getByText('Banido', { exact: true })).toBeVisible();
    await expect.element(page.getByText(/sem data para voltar/)).toBeVisible();
  });

  it('has the cards "Dados" and "Atividade", with the ID in the first', async () => {
    show();

    const data = page.getByRole('region', { name: 'Dados' });
    await expect.element(data.getByText(user.id)).toBeVisible();
    const activity = page.getByRole('region', { name: 'Atividade' });
    await expect.element(activity.getByText('Jogando')).toBeVisible();
    await expect.element(activity.getByText('Mestrando')).toBeVisible();
    await expect.element(activity.getByText('(3 avaliações)')).toBeVisible();
    await expect.element(activity.getByText('Denúncias aceitas')).toBeVisible();
  });

  it('says "Estreia na mestragem" for someone nobody rated', async () => {
    show({ activity: { playing: 0, running: 0, rating: { score: null, count: 0, isNew: true } } });

    await expect.element(page.getByText('Estreia na mestragem')).toBeVisible();
  });

  it('has a "Mandar mensagem" button and puts the rest in the title’s 3 dots', async () => {
    show();

    await expect.element(page.getByRole('button', { name: 'Mandar mensagem' })).toBeVisible();
    await page.getByRole('button', { name: 'Mais ações: @ana' }).click();

    await expect
      .element(page.getByRole('menuitem', { name: 'Abrir perfil público' }))
      .toBeVisible();
    await expect.element(page.getByRole('menuitem', { name: 'Copiar ID' })).toBeVisible();
    const names = page
      .getByRole('menuitem')
      .elements()
      .map((element) => element.textContent?.trim());
    // The decisions come last, each asking first.
    expect(names.slice(-2)).toEqual(['Suspender…', 'Banir…']);
  });

  it('asks how long before suspending, and does not ask for a ban that is permanent', async () => {
    show();

    await page.getByRole('button', { name: 'Mais ações: @ana' }).click();
    await page.getByRole('menuitem', { name: 'Suspender…' }).click();
    const suspend = page.getByRole('alertdialog', { name: 'Suspender @ana?' });
    await expect.element(suspend.getByText('7 dias')).toBeVisible();
    expect(suspend.getByText('Permanente').elements()).toHaveLength(0);
  });

  it('offers "Revogar…" for someone under a ban, not a new one', async () => {
    show({
      standing: 'banned',
      moderation: { ban: ban(null), canModerate: true, acceptedTableReports: 0 },
    });

    await page.getByRole('button', { name: 'Mais ações: @ana' }).click();

    await expect.element(page.getByRole('menuitem', { name: 'Revogar…' })).toBeVisible();
    expect(page.getByRole('menuitem', { name: 'Banir…' }).elements()).toHaveLength(0);
  });

  it('offers no decision to someone who may not be moderated', async () => {
    show({ moderation: { ban: null, canModerate: false, acceptedTableReports: 0 } });

    await page.getByRole('button', { name: 'Mais ações: @ana' }).click();

    expect(page.getByRole('menuitem', { name: 'Banir…' }).elements()).toHaveLength(0);
    expect(page.getByRole('menuitem', { name: 'Suspender…' }).elements()).toHaveLength(0);
  });

  it('lists what happened to the person, with who did it', async () => {
    show({
      history: {
        entries: [
          {
            id: 'e1',
            type: 'AccountBanned',
            at: new Date('2026-09-10T12:00:00Z'),
            actor: { id: 'x', username: 'admin' },
            subject: 'ana',
            table: null,
            removed: false,
            changes: null,
          },
        ],
        more: false,
        retentionDays: 90,
      },
    });

    await expect.element(page.getByRole('heading', { name: 'Histórico' })).toBeVisible();
    await expect.element(page.getByText('@admin')).toBeVisible();
  });

  it('lists the badges with where each came from, and asks for a reason to revoke or grant', async () => {
    show({
      badges: {
        held: [
          {
            badgeId: 'community-helper',
            awardedAt: new Date('2026-10-20T12:00:00Z'),
            grantedBy: 'adm',
            revokedAt: null,
            revokeReason: null,
            hidden: false,
            source: 'grant',
          },
          {
            badgeId: 'first-table',
            awardedAt: new Date('2026-10-02T12:00:00Z'),
            grantedBy: null,
            revokedAt: new Date('2026-10-21T12:00:00Z'),
            revokeReason: 'Mesa falsa',
            hidden: false,
            source: 'rule',
          },
        ],
        grantable: [],
        progress: [],
      },
    });

    const badges = page.getByRole('region', { name: 'Conquistas' });
    await expect.element(badges.getByText('Ajuda na comunidade')).toBeVisible();
    await expect.element(badges.getByText(/Concedida por @adm em/)).toBeVisible();
    await expect.element(badges.getByText(/Revogada em .*: Mesa falsa/)).toBeVisible();
    await expect.element(badges.getByRole('button', { name: 'Devolver' })).toBeVisible();

    await badges.getByRole('button', { name: 'Revogar' }).click();
    const dialog = page.getByRole('alertdialog');
    await expect.element(dialog.getByText(/Revogar Ajuda na comunidade de @ana/)).toBeVisible();
    await expect.element(dialog.getByRole('textbox', { name: 'Motivo' })).toBeVisible();
  });

  it('offers the manual badges the person does not have', async () => {
    show({ badges: { held: [], grantable: ['community-helper'], progress: [] } });

    await expect.element(page.getByText('Nenhuma conquista ainda.')).toBeVisible();
    await page.getByRole('button', { name: 'Conceder Ajuda na comunidade' }).click();
    await expect
      .element(page.getByRole('dialog').getByText(/Conceder Ajuda na comunidade a @ana/))
      .toBeVisible();
  });

  it('shows what the rules count toward the missing badges, and what keeps one away', async () => {
    const at = new Date('2026-11-12T12:00:00Z');
    show({
      badges: {
        held: [],
        grantable: [],
        progress: [
          { badgeId: 'regular-player-2', current: 7, goal: 25, blocker: null },
          {
            badgeId: 'reliable-player',
            current: 12,
            goal: 10,
            blocker: { reason: 'no_show', at, until: new Date('2027-05-11T12:00:00Z') },
          },
          {
            badgeId: 'beloved-gm',
            current: 10,
            goal: 10,
            blocker: null,
            rating: { score: 4.46, needs: 4.5 },
          },
          { badgeId: 'gm-first', current: 1, goal: 1, blocker: { reason: 'revoked', at } },
        ],
      },
    });

    const missing = page.getByRole('region', { name: 'O que falta' });
    await expect.element(missing.getByText('7 de 25 sessões')).toBeVisible();
    await expect
      .element(missing.getByRole('progressbar', { name: '7 de 25 sessões' }))
      .toBeVisible();
    await expect.element(missing.getByText('10 de 10 sessões')).toBeVisible();
    await expect.element(missing.getByText(/Travada até 11 de mai. de 2027/)).toBeVisible();
    await expect.element(missing.getByText('Nota 4,4 · 10 de 10 avaliações')).toBeVisible();
    await expect.element(missing.getByText(/Revogada em 12 de nov. de 2026/)).toBeVisible();
  });

  it('has no badges panel while badges are off', async () => {
    show({ badges: null });

    await expect.element(page.getByText('Nenhuma conquista ainda.')).not.toBeInTheDocument();
    expect(page.getByRole('region', { name: 'Conquistas' }).elements()).toHaveLength(0);
  });
});
