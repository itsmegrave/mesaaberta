import { page, userEvent } from 'vitest/browser';
import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import TableFormHarness from './TableFormHarness.svelte';

const systems = [
  { name: 'Daggerheart', slug: 'daggerheart' },
  { name: 'Tormenta 20 (T20)', slug: 'tormenta-20-t20' },
];

const props = { systems, submitLabel: 'Abrir mesa' };

describe('TableForm', () => {
  it('offers every system in a searchable list, and asks for one', async () => {
    render(TableFormHarness, props);

    // On a phone (the default viewport here) the field opens a sheet with the search.
    const field = page.getByRole('button', { name: /^Sistema de RPG/ });
    await expect.element(field).toHaveTextContent('Escolha um sistema');

    await field.click();
    await page.getByRole('searchbox', { name: 'Buscar: Sistema de RPG' }).fill('tormenta');
    await expect
      .element(page.getByRole('option', { name: 'Tormenta 20 (T20)' }))
      .toBeInTheDocument();
    await expect.element(page.getByRole('option', { name: 'Daggerheart' })).not.toBeInTheDocument();
  });

  it("says the time is in the GM's own zone and links to change it, without asking for one", async () => {
    render(TableFormHarness, props);

    await expect.element(page.getByText(/No seu fuso, America\/Sao Paulo \(GMT-3\)/)).toBeVisible();
    await expect
      .element(page.getByRole('link', { name: 'Mudar no perfil' }))
      .toHaveAttribute('href', '/u/profile/edit/about');
    await expect.element(page.getByLabelText('Fuso horário')).not.toBeInTheDocument();
  });

  it('offers 2, 3 and 4 hours or another length in half hours, and previews it in hours', async () => {
    render(TableFormHarness, props);

    await expect.element(page.getByRole('radio', { name: '4 h' })).toBeChecked();

    await page.getByRole('radio', { name: 'Outra' }).click();
    const field = page.getByLabelText('Duração em horas');
    await expect.element(field).toHaveAttribute('step', '0.5');
    await expect.element(field).toHaveAttribute('max', '24');

    await field.fill('2.5');
    await expect.element(page.getByText(/2,5 horas/)).toBeVisible();
  });

  it('starts as a one-shot without the repeat fields, and shows them for a campaign', async () => {
    render(TableFormHarness, props);

    await expect.element(page.getByRole('group', { name: 'Repete' })).not.toBeInTheDocument();

    await page.getByLabelText('Campanha (várias sessões)').click();

    // Two short options are pills, both in sight; weekly comes picked.
    await expect.element(page.getByRole('radio', { name: 'Toda semana' })).toBeChecked();
    await page.getByRole('radio', { name: 'A cada 2 semanas' }).click();
    await expect.element(page.getByRole('radio', { name: 'A cada 2 semanas' })).toBeChecked();
    await expect.element(page.getByLabelText('Última sessão até')).toBeVisible();
  });

  it('asks an adventure how many sessions it plans, and previews the count', async () => {
    render(TableFormHarness, props);

    await expect.element(page.getByLabelText('Quantas sessões?')).not.toBeInTheDocument();

    await page.getByLabelText(/^Aventura \(várias sessões/).click();

    const field = page.getByLabelText('Quantas sessões?');
    await expect.element(field).toBeRequired();
    await expect.element(page.getByText('De 2 a 20.', { exact: false })).toBeVisible();
    await field.fill('4');
    await expect.element(page.getByText('Aventura · 4 sessões')).toBeVisible();
    await expect.element(page.getByText(/^4 sessões,/)).toBeVisible();
  });

  it('groups the form into the four numbered steps and keeps the preview in sync', async () => {
    render(TableFormHarness, props);

    for (const heading of ['Sobre a mesa', 'Quando', 'Vagas e entrada', 'Imagem']) {
      await expect.element(page.getByRole('heading', { name: heading })).toBeVisible();
    }

    await page.getByLabelText('Título').fill('A Cripta do Rei Afogado');
    await page.getByRole('button', { name: /^Sistema de RPG/ }).click();
    await page.getByRole('searchbox', { name: 'Buscar: Sistema de RPG' }).fill('dagger');
    await page.getByRole('option', { name: 'Daggerheart' }).click();
    // The slider moves a seat at a time with the arrow keys.
    const seats = page.getByRole('slider', { name: 'Vagas' });
    await expect.element(seats).toHaveAttribute('aria-valuenow', '5');
    (seats.element() as HTMLElement).focus();
    await userEvent.keyboard('{ArrowLeft}');
    await expect.element(seats).toHaveAttribute('aria-valuenow', '4');
    await expect.element(page.getByText('4 vagas', { exact: true })).toBeVisible();

    const preview = page.getByRole('complementary');
    await expect.element(preview.getByText('A Cripta do Rei Afogado')).toBeVisible();
    await expect.element(preview.getByText('Daggerheart')).toBeVisible();
    await expect.element(preview.getByText('One-shot')).toBeVisible();
    await expect.element(preview.getByText('4 vagas restantes')).toBeVisible();
  });

  it('does not let the seats go below the ones already taken', async () => {
    render(TableFormHarness, { ...props, values: { capacity: 3 }, minCapacity: 3 });

    const seats = page.getByRole('slider', { name: 'Vagas' });
    await expect.element(seats).toHaveAttribute('aria-valuemin', '3');
    (seats.element() as HTMLElement).focus();
    await userEvent.keyboard('{Home}');
    await expect.element(seats).toHaveAttribute('aria-valuenow', '3');
  });

  it('says why the seats cannot go lower, and where to remove players', async () => {
    render(TableFormHarness, {
      ...props,
      values: { capacity: 4 },
      minCapacity: 3,
      manageHref: '/t/mesa/manage',
    });

    await expect
      .element(page.getByText(/3 pessoas já estão na mesa, então este é o mínimo\./))
      .toBeVisible();
    await expect
      .element(page.getByRole('link', { name: 'Remover pessoas da mesa' }))
      .toHaveAttribute('href', '/t/mesa/manage');
  });

  it('asks for a minimum of players as an optional field, blank by default', async () => {
    render(TableFormHarness, props);

    const field = page.getByLabelText(/Mínimo de participantes/);
    await expect.element(field).toHaveValue('');
    await expect.element(page.getByText(/Deixe em branco se não faz diferença\./)).toBeVisible();
    await field.fill('3');
    await expect.element(field).toHaveValue('3');
  });

  it('shows what is wrong with the minimum next to it', async () => {
    render(TableFormHarness, {
      ...props,
      values: { capacity: 4, minPlayers: '5' },
      errors: { minPlayers: ['above_capacity'] },
    });

    await expect
      .element(page.getByText('O mínimo não pode ser maior que o número de vagas.'))
      .toBeVisible();
    await expect
      .element(page.getByLabelText(/Mínimo de participantes/))
      .toHaveAttribute('aria-invalid', 'true');
    await expect
      .element(page.getByLabelText(/Mínimo de participantes/))
      .toHaveAttribute('aria-describedby', 'minPlayers-hint minPlayers-error');
  });

  it('takes the current image off on save, and can take that back', async () => {
    render(TableFormHarness, { ...props, imageUrl: 'https://x.supabase.co/img.png' });
    const removeField = () => document.querySelector('input[name="removeImage"]');

    await expect.element(page.getByRole('button', { name: 'Trocar imagem' })).toBeVisible();
    await page.getByRole('button', { name: 'Remover imagem' }).click();
    await expect.element(page.getByText('A imagem sai quando você salvar.')).toBeVisible();
    expect(removeField()?.getAttribute('value')).toBe('true');

    await page.getByRole('button', { name: 'Desfazer' }).click();
    await expect.element(page.getByRole('button', { name: 'Remover imagem' })).toBeVisible();
    expect(removeField()).toBeNull();
  });

  it('posts as multipart to its action, so an image can travel with it', async () => {
    render(TableFormHarness, { ...props, action: '?/save' });

    const form = page.getByRole('button', { name: 'Abrir mesa' }).element().closest('form');
    expect(form?.method).toBe('post');
    expect(form?.enctype).toBe('multipart/form-data');
    expect(form?.getAttribute('action')).toBe('?/save');
  });

  it('accepts only the image types the server accepts', async () => {
    render(TableFormHarness, props);

    await expect.element(page.getByRole('button', { name: 'Escolher imagem' })).toBeVisible();
    expect(document.querySelector('input#image')?.getAttribute('accept')).toBe(
      'image/png,image/jpeg,image/webp',
    );
  });

  it('keeps what was typed and marks each field that has a problem', async () => {
    render(TableFormHarness, {
      ...props,
      values: { title: 'ab' },
      errors: { title: ['too_small'], capacity: ['invalid_type'] },
    });

    await expect.element(page.getByLabelText('Título')).toHaveValue('ab');
    await expect.element(page.getByLabelText('Título')).toHaveAttribute('aria-invalid', 'true');
    await expect
      .element(page.getByLabelText('Título'))
      .toHaveAccessibleDescription('Muito curto ou pequeno demais.');
    await expect.element(page.getByText('Muito curto ou pequeno demais.')).toBeVisible();
    await expect.element(page.getByText(/Corrija \d+ campos? para continuar/)).toBeVisible();
  });

  it('shows the current image when editing', async () => {
    render(TableFormHarness, { ...props, imageUrl: 'https://x.supabase.co/img.png' });

    await expect.element(page.getByText('Imagem atual. Envie outra para trocar.')).toBeVisible();
  });

  it('has no problem message when there is nothing wrong', async () => {
    render(TableFormHarness, props);

    await expect
      .element(page.getByText(/Corrija \d+ campos? para continuar/))
      .not.toBeInTheDocument();
  });

  it('shows the image problem next to the image field, from the form message', async () => {
    render(TableFormHarness, { ...props, message: { code: 'not_an_image', field: 'image' } });

    await expect.element(page.getByText('Use uma imagem PNG, JPEG ou WebP.')).toBeVisible();
    const choose = page.getByRole('button', { name: 'Escolher imagem' });
    await expect.element(choose).toHaveAttribute('aria-invalid', 'true');
    await expect.element(choose).toHaveAttribute('aria-describedby', 'image-hint image-error');
  });

  it('says a refused permission at the top of the form', async () => {
    render(TableFormHarness, { ...props, message: { code: 'forbidden' } });

    await expect.element(page.getByText('Você não tem permissão para fazer isso.')).toBeVisible();
  });

  it('says how long to wait when the person did this too often', async () => {
    render(TableFormHarness, { ...props, message: { code: 'rate_limited', retryAfter: 900 } });

    await expect
      .element(page.getByRole('alert').filter({ hasText: /\S/ }))
      .toHaveTextContent('Você fez isso muitas vezes em pouco tempo. Tente de novo em 15 min.');
  });
});
