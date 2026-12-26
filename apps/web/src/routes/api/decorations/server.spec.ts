import { expect, it, vi } from 'vitest';

vi.mock('#lib/server/decorations.js', () => ({
  decorationsFor: vi.fn(async () => ({ ana: { avatar: { kind: 'frame', data: {} } } })),
}));
import { GET } from './+server';

it('is never kept by the browser, so a frame just changed shows on the next page', async () => {
  const res = await GET({
    locals: {},
    url: new URL('http://localhost/api/decorations?u=ana'),
  } as Parameters<typeof GET>[0]);
  expect(res.headers.get('cache-control')).toBe('no-cache');
  expect(await res.json()).toEqual({
    decorations: { ana: { avatar: { kind: 'frame', data: {} } } },
  });
});
