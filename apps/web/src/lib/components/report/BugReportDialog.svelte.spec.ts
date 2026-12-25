import '../../../routes/layout.css';
import { page } from 'vitest/browser';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import BugReportDialog from './BugReportDialog.svelte';

vi.mock('$app/state', () => ({ page: { url: new URL('http://localhost/t/mesa?q=segredo') } }));

describe('BugReportDialog', () => {
  beforeEach(async () => {
    await page.viewport(1280, 900);
  });

  it('posts to the home action, whatever page it is opened on, and says which page goes with it', async () => {
    render(BugReportDialog, { open: true });

    await expect.element(page.getByRole('dialog', { name: 'Relatar bug' })).toBeVisible();
    const sent = document.querySelector<HTMLInputElement>('input[type="hidden"][name="page"]');
    expect(sent?.value).toBe('/t/mesa');
    expect(sent?.closest('form')?.getAttribute('action')).toBe('/?/reportBug');
  });

  it('asks what happened before anything is posted', async () => {
    render(BugReportDialog, { open: true });

    await page.getByRole('button', { name: 'Enviar relato' }).click();

    const error = page.getByText('Conte o que aconteceu.');
    await expect.element(error).toBeVisible();
    expect(error.element().id).toBe('bug-report-details-error');
    await expect.element(page.getByRole('textbox', { name: 'O que aconteceu' })).toHaveFocus();
  });
});
