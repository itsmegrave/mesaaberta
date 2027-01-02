import { page } from 'vitest/browser';
import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import NewTableCard from './NewTableCard.svelte';

const table = {
  slug: 'mesa-nova',
  title: 'Mesa nova',
  kind: 'one_shot' as const,
  system: { name: 'Daggerheart' },
  gmName: 'mestre',
  seatsLeft: 3,
  timezone: 'America/Sao_Paulo',
  startsAt: new Date('2099-01-01T20:00:00Z'),
  publishedAt: null,
};

describe('NewTableCard', () => {
  it("shows an extension's note, and none without one", async () => {
    const now = new Date('2098-12-01T00:00:00Z');
    const { rerender } = await render(NewTableCard, { table, now });
    expect(document.querySelector('[data-table-note]')).toBeNull();

    await rerender({
      table: { ...table, note: { badge: [{ icon: 'star', text: 'Com nota' }], lines: [] } },
      now,
    });
    await expect.element(page.getByText('Com nota')).toBeVisible();
  });
});
