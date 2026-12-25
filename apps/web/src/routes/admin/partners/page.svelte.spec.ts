import '../../layout.css';
import { page } from 'vitest/browser';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import Page from './+page.svelte';

vi.mock('$app/navigation', async () =>
  (await import('#lib/test/navigation-mock.js')).navigationMock({
    goto: vi.fn(),
    refreshAll: vi.fn(),
  }),
);
vi.mock('$app/state', () => ({
  navigating: { to: null },
  page: {
    get url() {
      return new URL('http://localhost/admin/partners');
    },
    route: { id: '/admin/partners' },
    data: {},
  },
}));

const description =
  'Comunidade de RPG de mesa e games que organiza encontros, campanhas e transmissões toda semana.';
const row = {
  id: 'p1',
  name: 'Tá Ligado CORP',
  description,
  types: ['content', 'community'],
  logo: null,
  siteUrl: 'https://taligado.example',
  contactEmail: 'taligado@example.com',
  backlinkUrl: null,
  couponCode: 'MESA10',
  couponDescription: null,
  createdAt: new Date('2026-12-02T12:00:00Z'),
  approvedAt: null,
  removedAt: null,
  removedBy: null,
  removalReason: null,
  submitter: 'celinkaze',
  owners: ['celinkaze'],
  contactId: 'u1',
  pendingInvites: 0,
  reports: 0,
  bugs: 0,
  withdrawn: false,
  links: [{ network: 'instagram', url: 'https://instagram.com/taligado' }],
};

describe('admin partners on a phone', () => {
  beforeEach(async () => {
    await page.viewport(390, 844);
  });

  it('shows the whole card to review: full description, links and coupon', async () => {
    render(Page, {
      data: {
        partners: {
          rows: [row],
          total: 1,
          page: 1,
          pageSize: 20,
          query: '',
          status: 'all',
          type: null,
          backlink: 'any',
        },
      },
    } as never);

    const card = page.getByTestId('list-rows');
    const text = card.getByText(description);
    await expect.element(text).toBeVisible();
    expect(text.element().className).not.toContain('truncate');
    await expect
      .element(card.getByRole('link', { name: /Instagram.*Tá Ligado CORP/ }))
      .toBeVisible();
    await expect.element(card.getByText('MESA10')).toBeVisible();
  });
});
