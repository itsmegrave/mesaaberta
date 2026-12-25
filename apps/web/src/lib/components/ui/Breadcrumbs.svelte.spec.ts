import { page } from 'vitest/browser';
import { describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import Breadcrumbs from './Breadcrumbs.svelte';

const bug = vi.hoisted(() => ({ available: false, open: vi.fn() }));
vi.mock('#lib/bug-report.js', () => ({ bugReport: () => bug }));

const trail = () => page.getByRole('navigation', { name: 'Trilha de navegação' });

describe('Breadcrumbs', () => {
  it('is a labelled list that starts at the home page', async () => {
    render(Breadcrumbs, { items: [{ label: 'Mesas' }] });

    await expect.element(trail()).toBeInTheDocument();
    const steps = trail().getByRole('listitem');
    expect(steps.elements()).toHaveLength(2);
    await expect
      .element(trail().getByRole('link', { name: 'Início' }))
      .toHaveAttribute('href', '/');
  });

  it('links every level above, by its readable name', async () => {
    render(Breadcrumbs, {
      items: [
        { label: 'Minhas mesas', href: '/u/tables' },
        { label: 'A Torre das Marés Mortas', href: '/t/a-torre' },
        { label: 'Editar mesa' },
      ],
    });

    await expect
      .element(trail().getByRole('link', { name: 'Minhas mesas' }))
      .toHaveAttribute('href', '/u/tables');
    await expect
      .element(trail().getByRole('link', { name: 'A Torre das Marés Mortas' }))
      .toHaveAttribute('href', '/t/a-torre');
  });

  it('marks the current page, which is text and not a link', async () => {
    render(Breadcrumbs, {
      items: [{ label: 'Minhas mesas', href: '/u/tables' }, { label: 'Abrir mesa' }],
    });

    const current = trail().getByText('Abrir mesa');
    await expect.element(current).toHaveAttribute('aria-current', 'page');
    expect(current.element().closest('a')).toBeNull();
  });

  it('hides the separators from screen readers', async () => {
    render(Breadcrumbs, { items: [{ label: 'Mesas' }] });

    for (const svg of trail().element().querySelectorAll('svg')) {
      expect(svg.getAttribute('aria-hidden')).toBe('true');
    }
  });

  it('starts with the house icon on "Início"', async () => {
    render(Breadcrumbs, { items: [{ label: 'Mesas' }] });

    const home = trail().getByRole('link', { name: 'Início' }).element();
    expect(home.querySelector('[data-icon="game-icons:house"]')).not.toBeNull();
  });

  it('keeps a short trail whole, with no "…" menu', async () => {
    render(Breadcrumbs, {
      items: [{ label: 'Minhas mesas', href: '/u/tables' }, { label: 'Abrir mesa' }],
    });

    expect(trail().getByRole('button').elements()).toHaveLength(0);
  });

  it('folds the middle of a trail over three levels into a menu for phones', async () => {
    render(Breadcrumbs, {
      items: [
        { label: 'Minhas mesas', href: '/u/tables' },
        { label: 'A Torre das Marés Mortas', href: '/t/a-torre' },
        { label: 'Editar mesa' },
      ],
    });

    await expect
      .element(trail().getByRole('button', { name: 'Mostrar os níveis do meio' }))
      .toBeInTheDocument();
  });

  it('lists each level once, folded or not, so assistive technology and tests see one trail', async () => {
    render(Breadcrumbs, {
      items: [
        { label: 'Minhas mesas', href: '/u/tables' },
        { label: 'A Torre das Marés Mortas', href: '/t/a-torre' },
        { label: 'Editar mesa' },
      ],
    });

    expect(trail().getByText('Editar mesa').elements()).toHaveLength(1);
    expect(trail().getByText('Minhas mesas').elements()).toHaveLength(1);
    expect(trail().element().querySelectorAll('[aria-current="page"]')).toHaveLength(1);
  });

  it('ends with "Relatar bug", only where the layout offers it', async () => {
    const button = page.getByRole('button', { name: 'Relatar bug' });
    const off = await render(Breadcrumbs, { items: [{ label: 'Mesas' }] });
    await expect.element(trail()).toBeInTheDocument();
    expect(button.elements()).toHaveLength(0);
    await off.unmount();

    bug.available = true;
    await render(Breadcrumbs, { items: [{ label: 'Mesas' }] });
    await button.click();
    expect(bug.open).toHaveBeenCalledOnce();
  });
});
