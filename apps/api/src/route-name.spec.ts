import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';
import { routeName } from './route-name';

describe('routeName', () => {
  const names: string[] = [];
  const app = new Hono();
  app.use('*', async (c, next) => {
    await next();
    names.push(routeName(c));
  });
  app.get('/v1/x/a', (c) => c.text('a'));
  const later = new Hono();
  later.use('*', (c, next) => (c.req.query('refuse') ? c.text('no', 401) : next()));
  later.get('/:action', (c) => c.text('action'));
  app.route('/v1/x', later);

  it.each([
    ['/v1/x/a', '/v1/x/a'],
    ['/v1/x/b', '/v1/x/:action'],
    ['/v1/x/b?refuse=1', '/v1/x/:action'],
    ['/v1/x/b/c', '/v1/x/*'],
    ['/other', '/*'],
  ])('names %s as %s, whatever guard or later route also matches', async (path, name) => {
    await app.request(path);
    expect(names.at(-1)).toBe(name);
  });
});
