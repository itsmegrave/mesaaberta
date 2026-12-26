import { decorationsFor } from '#lib/server/decorations.js';
import type { RequestHandler } from './$types';

/**
 * What the installed extensions draw on these people (`?u=ana,bia`), by lowercase username. Public
 * and the same for everyone, but never kept by the browser: someone who changes their frame sees it
 * on the next page. The page itself keeps what it read (`personDecorations`).
 */
export const GET: RequestHandler = async ({ locals, url }) => {
  const decorations = await decorationsFor(locals, (url.searchParams.get('u') ?? '').split(','));
  return Response.json({ decorations }, { headers: { 'cache-control': 'no-cache' } });
};
