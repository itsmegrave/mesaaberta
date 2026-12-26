import { decorationsFor } from '#lib/server/decorations.js';
import type { RequestHandler } from './$types';

/**
 * What the installed extensions draw on these people (`?u=ana,bia`), by lowercase username. Public
 * and the same for everyone. The browser never reuses it unchecked, so a reload or a refetch shows a
 * change. An open tab keeps what it read for a while (`personDecorations`), unless the extension
 * invalidates the `decorations` query.
 */
export const GET: RequestHandler = async ({ locals, url }) => {
  const decorations = await decorationsFor(locals, (url.searchParams.get('u') ?? '').split(','));
  return Response.json({ decorations }, { headers: { 'cache-control': 'no-cache' } });
};
