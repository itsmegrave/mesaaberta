import '../../../../layout.css';
import { page } from 'vitest/browser';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import Page from './+page.svelte';

const badge = {
  badgeId: 'regular-player-2',
  rule: { count: 'sessions_played', goal: 25 },
  saved: false,
  paused: false,
};
const show = (changes = {}) => render(Page, { data: { badge: { ...badge, ...changes } } as never });

const asked = vi.fn();
beforeEach(() => {
  vi.spyOn(window, 'fetch').mockImplementation(async (input) => {
    asked(String(input));
    return Response.json({ gain: 9 });
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  asked.mockReset();
});

describe('the rule builder', () => {
  it('builds the sentence and the preview from the fields', async () => {
    await page.viewport(1280, 900);
    show();

    await expect.element(page.getByText('Jogar 25 sessões.')).toBeVisible();
    await page.getByLabelText('Quantidade').fill('30');
    await expect.element(page.getByText('Jogar 30 sessões.')).toBeVisible();
    await expect.element(page.getByText('9 pessoas ganhariam agora.')).toBeVisible();
    expect(asked.mock.lastCall![0]).toContain('goal=30');

    await page.getByRole('button', { name: /Após/ }).click();
    await page.getByRole('option', { name: 'Mestrar', exact: true }).click();
    await expect.element(page.getByText('Mestrar 30 sessões.')).toBeVisible();
    await page.getByRole('button', { name: /Tipo de mesa/ }).click();
    await page.getByRole('option', { name: 'One-shot' }).click();
    await expect.element(page.getByText('Mestrar 30 sessões em one-shots.')).toBeVisible();

    // By event: the filters go away with the count that took them.
    await page.getByText('Por acontecimento').click();
    await expect.element(page.getByText('Enviar 30 avaliações.')).toBeVisible();
    await expect.element(page.getByLabelText('Quantas vezes')).toHaveValue(30);
    await expect
      .element(page.getByRole('button', { name: /Tipo de mesa/ }))
      .not.toBeInTheDocument();
    const form = document.querySelector<HTMLFormElement>('form[action="?/save"]')!;
    expect(new FormData(form).get('kind')).toBe('');
  });

  it('sends the rule to the save action, whichever fields are on screen', async () => {
    show();
    await page.getByLabelText('Quantidade').fill('30');
    await page.getByLabelText('Motivo').fill('Mais fácil');
    await page.getByRole('button', { name: 'Salvar regra' }).click();
    await vi.waitFor(() =>
      expect(asked.mock.calls.some(([url]) => url.endsWith('?/save'))).toBe(true),
    );
  });

  it('shows the default rule after going back to it', async () => {
    const view = await show({ rule: { count: 'sessions_played', goal: 30 }, saved: true });
    await expect.element(page.getByText('Jogar 30 sessões.')).toBeVisible();
    await view.rerender({ data: { badge } } as never);
    await expect.element(page.getByText('Jogar 25 sessões.')).toBeVisible();
    await expect.element(page.getByLabelText('Quantidade')).toHaveValue(25);
  });

  it('asks for at least three accepted reports', async () => {
    show({ badgeId: 'thoughtful-critic', rule: { count: 'ratings_given', goal: 1 } });
    await page.getByRole('button', { name: /Após/ }).click();
    await page.getByRole('option', { name: /denúncia/ }).click();
    await expect.element(page.getByLabelText('Quantas vezes')).toHaveValue(3);
  });

  it('asks for a whole number and a reason', async () => {
    show();
    await page.getByLabelText('Quantidade').fill('0');
    await expect.element(page.getByText('Complete a regra para ver a prévia.')).toBeVisible();
    const form = document.querySelector<HTMLFormElement>('form[action="?/save"]')!;
    form.noValidate = true;
    await page.getByRole('button', { name: 'Salvar regra' }).click();
    await expect.element(page.getByText('Use um número inteiro de 1 a 1000.')).toBeVisible();
    await expect.element(page.getByText(/^Escreva o motivo/)).toBeVisible();
  });

  it('only changes the number of a badge with a rule of its own, and resumes a paused one', async () => {
    await page.viewport(390, 844);
    show({
      badgeId: 'word-kept',
      rule: { count: 'tables_kept', goal: 10 },
      saved: true,
      paused: true,
    });

    await expect.element(page.getByText('Mestrar 10 mesas seguidas sem cancelar.')).toBeVisible();
    await expect.element(page.getByText('Por acontecimento')).not.toBeInTheDocument();
    await expect.element(page.getByRole('button', { name: 'Retomar conquista' })).toBeVisible();
    await expect.element(page.getByRole('button', { name: 'Voltar à regra padrão' })).toBeVisible();
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390);
  });
});
