import type { Context } from 'hono';
import { matchedRoutes, routePath } from 'hono/route';

/**
 * The template of the route a request is for (`/v1/tables/:slug`), for logs, metrics and spans.
 * Guards (`use`, registered as `ALL`) match too, and so can a broader route registered later, so
 * it is the first match that is not a guard. With no such route, the last guard's path.
 */
export const routeName = (c: Context): string =>
  matchedRoutes(c).find((route) => route.method !== 'ALL')?.path ?? routePath(c, -1);
