import { page } from 'vitest/browser';
import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import TableReopen from './TableReopen.svelte';

describe('TableReopen', () => {
  it('posts the date the table would go on from', async () => {
    render(TableReopen, {
      next: '/t/mesa/manage',
      nextSession: '2099-01-03T14:00',
      timezone: 'America/Sao_Paulo',
      durationHours: 4,
    });

    await expect.element(page.getByRole('button', { name: 'Reabrir mesa' })).toBeVisible();
    const form = document.querySelector<HTMLFormElement>('form[action="?/reopen"]')!;
    expect(new FormData(form).get('startsAtLocal')).toBe('2099-01-03T14:00');
    expect(new FormData(form).get('next')).toBe('/t/mesa/manage');
  });
});
