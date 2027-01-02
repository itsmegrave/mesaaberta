import { page } from 'vitest/browser';
import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import TableCard from './TableCard.svelte';

const base = {
  slug: 'mesa-do-dragao',
  title: 'Mesa do Dragão',
  kind: 'one_shot' as const,
  system: { name: 'Dungeons & Dragons 5e (2014)' },
  gmName: 'Mestre Ana',
  seatsLeft: 3,
  capacity: 5,
  timezone: 'America/Sao_Paulo',
  startsAt: new Date('2026-10-10T22:00:00Z'),
};

describe('TableCard', () => {
  it('draws the table and chairs for kinds other than Campanha aberta', () => {
    render(TableCard, { table: base });
    expect(document.querySelector('svg[data-stage]')).toBeNull();
    expect(document.querySelectorAll('[data-chair]').length).toBe(6);
  });

  it("shows an extension's note as a badge, and none without one", async () => {
    const { rerender } = await render(TableCard, { table: base });
    expect(document.querySelector('[data-table-note]')).toBeNull();

    await rerender({
      table: {
        ...base,
        note: {
          badge: [
            { icon: 'game-icons:two-coins', text: 'Com nota' },
            { icon: 'not-an-icon', text: 'Sem ícone' },
          ],
          lines: [],
        },
      },
    });
    await expect.element(page.getByText('Com nota')).toBeVisible();
    await expect.element(page.getByText('Sem ícone')).toBeVisible();
    expect(document.querySelectorAll('[data-table-note] svg').length).toBe(1);
  });

  it('draws the stage for a Campanha aberta', () => {
    render(TableCard, { table: { ...base, kind: 'open' as const } });
    expect(document.querySelector('svg[data-stage]')).not.toBeNull();
    expect(document.querySelectorAll('[data-chair]').length).toBe(0);
  });

  it('links the title to the table at its own slug', async () => {
    render(TableCard, { table: base });

    await expect
      .element(page.getByRole('link', { name: 'Mesa do Dragão' }))
      .toHaveAttribute('href', '/t/mesa-do-dragao');
  });

  it("shows the system, the kind, the GM and the next session in the table's timezone", async () => {
    render(TableCard, { table: base });

    await expect.element(page.getByText('Dungeons & Dragons 5e (2014)')).toBeVisible();
    await expect.element(page.getByText('One-shot')).toBeVisible();
    // No "Mestre:" prefix: the handle stands alone, named for screen readers.
    await expect.element(page.getByText('@Mestre Ana')).toBeVisible();
    await expect.element(page.getByText('Mestre:')).not.toBeInTheDocument();
    await expect.element(page.getByText(/sábado, 10 de outubro às 19:00/)).toBeInTheDocument();
  });

  it('links the GM to their public profile independently of the table', async () => {
    render(TableCard, { table: { ...base, gmName: 'ana' } });
    await expect
      .element(page.getByRole('link', { name: '@ana', exact: true }))
      .toHaveAttribute('href', '/u/ana');
    expect(document.querySelector('a a')).toBeNull();
    const link = document.querySelector<HTMLAnchorElement>('a[href="/u/ana"]')!;
    const rect = link.getBoundingClientRect();
    expect(
      document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)?.closest('a'),
    ).toBe(link);
  });

  it('draws the rating as its ClassInd symbol, with or without a cover', async () => {
    render(TableCard, { table: { ...base, contentRating: '14' } });
    await expect
      .element(
        page.getByRole('img', {
          name: 'Classificação indicativa: Não recomendado para menores de 14 anos',
        }),
      )
      .toBeVisible();
  });

  it('draws the symbol over a cover too', async () => {
    render(TableCard, {
      table: {
        ...base,
        contentRating: 'L',
        imageUrl: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=',
      },
    });
    await expect
      .element(page.getByRole('img', { name: 'Classificação indicativa: Livre' }))
      .toBeVisible();
  });

  it('draws no symbol without a rating', async () => {
    render(TableCard, { table: base });
    expect(page.getByRole('img', { name: /Classificação indicativa/ }).query()).toBeNull();
  });

  it('badges a campaign as one', async () => {
    render(TableCard, { table: { ...base, kind: 'campaign' } });

    await expect.element(page.getByText('Campanha')).toBeVisible();
  });

  it.each([
    [5, '5 vagas restantes'],
    [1, '1 vaga restante'],
    [0, 'Mesa cheia'],
  ])('says %i seats left as %j', async (seatsLeft, text) => {
    render(TableCard, { table: { ...base, seatsLeft } });

    await expect.element(page.getByText(text)).toBeVisible();
  });

  it('points a full table that has not started to its lista de espera', async () => {
    render(TableCard, {
      table: { ...base, seatsLeft: 0, startsAt: new Date(Date.now() + 24 * 60 * 60 * 1000) },
    });

    await expect.element(page.getByText('Mesa cheia · lista de espera')).toBeVisible();
  });

  it('renders cover image with decorative alt="" and overlay chips', async () => {
    render(TableCard, {
      table: {
        ...base,
        imageUrl: 'https://example.com/cover.jpg',
      },
    });

    const img = document.querySelector('img');
    expect(img).not.toBeNull();
    expect(img?.getAttribute('alt')).toBe('');
    expect(img?.getAttribute('src')).toBe('https://example.com/cover.jpg');

    // Stage rendered
    const svg = document.querySelector('svg[aria-label="2 de 5 vagas ocupadas"]');
    expect(svg).not.toBeNull();
    expect(svg?.getAttribute('width')).toBe('64');
  });

  it('renders solid petrol tile without cover image and larger stage', async () => {
    render(TableCard, { table: { ...base, imageUrl: null } });

    expect(document.querySelector('img')).toBeNull();

    const svg = document.querySelector('svg[aria-label="2 de 5 vagas ocupadas"]');
    expect(svg).not.toBeNull();
    expect(svg?.getAttribute('width')).toBe('88');
  });

  it('renders chips line with first platform ("Discord +1") and first tag with "+N"', async () => {
    render(TableCard, {
      table: {
        ...base,
        platforms: [
          { name: 'Discord', slug: 'discord' },
          { name: 'Foundry VTT', slug: 'foundry-vtt' },
        ],
        tags: [
          { name: 'Dungeon crawl', slug: 'dungeon-crawl' },
          { name: 'Terror', slug: 'terror' },
          { name: 'Iniciantes', slug: 'iniciantes' },
        ],
      },
    });

    await expect.element(page.getByText(/Discord \+1/)).toBeVisible();
    await expect.element(page.getByText('Dungeon crawl')).toBeVisible();
    await expect.element(page.getByText('+2')).toBeVisible();
  });

  it('marks a table tagged Iniciantes', async () => {
    render(TableCard, {
      table: { ...base, tags: [{ name: 'Iniciantes', slug: 'iniciantes' }] },
      markBeginners: true,
    });
    await expect.element(page.getByText('Dungeons & Dragons 5e (2014)')).toBeVisible();
    expect(document.querySelector('[data-beginners-mark]')?.textContent?.trim()).toBe('Iniciantes');
  });

  it('leaves the mark out while it is off', async () => {
    render(TableCard, { table: { ...base, tags: [{ name: 'Iniciantes', slug: 'iniciantes' }] } });
    await expect.element(page.getByText('Dungeons & Dragons 5e (2014)')).toBeVisible();
    expect(document.querySelector('[data-beginners-mark]')).toBeNull();
  });

  it('does not mark a table without the tag', async () => {
    render(TableCard, {
      table: { ...base, tags: [{ name: 'Terror', slug: 'terror' }] },
      markBeginners: true,
    });
    await expect.element(page.getByText('Dungeons & Dragons 5e (2014)')).toBeVisible();
    expect(document.querySelector('[data-beginners-mark]')).toBeNull();
  });

  it('shows plain text, never markup, from a title', async () => {
    render(TableCard, { table: { ...base, title: '<img src=x onerror=alert(1)>' } });

    await expect
      .element(page.getByRole('link', { name: '<img src=x onerror=alert(1)>' }))
      .toBeVisible();
    expect(document.querySelectorAll('img')).toHaveLength(0);
  });
});

it('distinguishes confirmed players from reserved invitations in the public seat count', async () => {
  render(TableCard, { table: { ...base, seatsLeft: 0, taken: 2, reserved: 3 } });
  await expect.element(page.getByText('2 confirmadas · 3 reservadas · 0 livres')).toBeVisible();
  await expect
    .element(page.getByRole('img', { name: '2 confirmadas · 3 reservadas · 0 livres' }))
    .toBeVisible();
});
