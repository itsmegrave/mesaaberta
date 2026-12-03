import '../layout.css';
import { page } from 'vitest/browser';
import { beforeEach, describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import Page from './+page.svelte';

const show = (over = {}) =>
  render(Page, {
    data: {
      people: {
        total: 26,
        active: 20,
        suspended: 3,
        banned: 2,
        closed: 1,
        new30d: 3,
        players: 9,
        gms: 4,
        both: 5,
        unsaid: 2,
      },
      combinar: { people: 4, matches: 2, playedAfter: 1, alone: 1, groups: 1, largest: 3 },
      ratings: { total: 7, new30d: 2, ofGms: 5, ofPlayers: 2 },
      tables: {
        total: 8,
        active: 8,
        disabled: 0,
        awaiting: 0,
        concluded: 0,
        notHeld: 0,
        draft: 0,
        online: 6,
        inPerson: 2,
        gms: 3,
      },
      seats: { confirmed: 12, pending: 0 },
      queue: { pending: 1, failed: 0 },
      suggestions: { platforms: 0, tags: 0 },
      attention: {
        reports: { oldestAt: null },
        posts: { count: 0, first: null },
        suggestions: { platforms: 0, tags: 0, duplicates: 0 },
      },
      recent: [],
      adminCounts: {
        reports: 0,
        queue: 0,
        connections: 0,
        events: 0,
        partners: 0,
        tools: 0,
        places: 0,
        hiddenPlaces: 0,
      },
      updatedAt: new Date('2026-10-02T12:00:00Z'),
      viewer: { timezone: 'America/Sao_Paulo' },
      ...over,
    } as never,
  });

describe('admin overview', () => {
  beforeEach(async () => {
    await page.viewport(1280, 900);
  });

  it('counts temporary bans, permanent bans and closed accounts apart', async () => {
    show();

    await expect.element(page.getByText('Perfis suspensos temporariamente')).toBeVisible();
    await expect.element(page.getByText('Perfis banidos')).toBeVisible();
    await expect.element(page.getByText('Contas encerradas')).toBeVisible();
  });

  it('splits active profiles by what they do at the table', async () => {
    show();

    for (const label of [
      'Perfis ativos que jogam',
      'Perfis ativos que mestram',
      'Perfis ativos que jogam e mestram',
      'Perfis ativos sem tipo informado',
    ]) {
      await expect.element(page.getByText(label, { exact: true })).toBeVisible();
    }
  });

  it('lists the tables by every status', async () => {
    show();

    for (const label of [
      'Ativas',
      'Aguardando confirmação',
      'Concluídas',
      'Não realizadas',
      'Desativadas',
    ]) {
      await expect.element(page.getByText(label, { exact: true })).toBeVisible();
    }
  });

  it('says it plainly: "Vagas confirmadas", "Todas ativas" and the requests waiting on the GM', async () => {
    show();

    await expect.element(page.getByText('Vagas confirmadas')).toBeVisible();
    await expect.element(page.getByText('Todas ativas')).toBeVisible();
    await expect.element(page.getByText('Nenhum pedido esperando resposta')).toBeVisible();
  });

  it('counts the events in the queue and the ones that failed', async () => {
    show();

    await expect.element(page.getByText('Eventos na fila')).toBeVisible();
    await expect.element(page.getByText('Eventos que falharam')).toBeVisible();
  });

  it('counts the ratings on the platform, both ways', async () => {
    show();

    const card = page.getByRole('region', { name: 'Avaliações' });
    await expect.element(card.getByText('Avaliações na plataforma')).toBeVisible();
    await expect.element(card.getByText('7', { exact: true })).toBeVisible();
    await expect.element(card.getByText('Dadas a quem mestrou')).toBeVisible();
    await expect.element(card.getByText('Dadas a quem jogou')).toBeVisible();
    await expect.element(card.getByText('Novas nos últimos 30 dias')).toBeVisible();
  });

  it('counts the active tables when some are not', async () => {
    show({
      tables: {
        total: 8,
        active: 5,
        disabled: 1,
        awaiting: 1,
        concluded: 1,
        notHeld: 0,
        draft: 0,
        online: 6,
        inPerson: 2,
        gms: 3,
      },
    });

    await expect.element(page.getByText('5 ativas')).toBeVisible();
  });

  it('puts "Ver plataforma" in the title’s 3 dots', async () => {
    show();

    await page.getByRole('button', { name: 'Mais ações: Visão geral' }).click();

    await expect.element(page.getByRole('menuitem', { name: 'Ver plataforma' })).toBeVisible();
  });

  it('lists what waits on an admin, and says when nothing does', async () => {
    show();
    await expect.element(page.getByText('Nada esperando por você agora.')).toBeVisible();

    show({
      adminCounts: {
        reports: 2,
        queue: 0,
        connections: 0,
        events: 0,
        partners: 0,
        tools: 0,
        places: 0,
        hiddenPlaces: 0,
      },
      attention: {
        reports: { oldestAt: new Date('2026-10-01T12:00:00Z') },
        posts: { count: 0, first: null },
        suggestions: { platforms: 1, tags: 2, duplicates: 1 },
      },
    });
    await expect.element(page.getByText('Denúncias aguardando')).toBeVisible();
    await expect.element(page.getByText('Sugestões no catálogo')).toBeVisible();
  });

  it('lists the newest tables', async () => {
    show({
      recent: [
        {
          id: 't1',
          slug: 'cripta',
          title: 'A cripta esquecida',
          status: 'active',
          system: 'D&D 5e',
          gm: 'ana',
          gmId: 'g1',
          cover: null,
          startsAt: new Date('2026-10-10T22:00:00Z'),
          timezone: 'America/Sao_Paulo',
        },
      ],
    });
    await expect.element(page.getByRole('link', { name: 'A cripta esquecida' })).toBeVisible();
  });
});
