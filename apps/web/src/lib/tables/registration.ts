import '@mesaaberta/core/forms/zod-codes';
import { z } from 'zod';
import { next } from '#lib/forms/next.js';
import { playerRatingSchema } from '@mesaaberta/core/tables/rating';

/** Every button-only action: which player it is about (when it is about one), and where to come back to. */
export const actionSchema = z.object({ playerId: z.guid().optional(), next });

/** Join and leave: the table is in the address, so the form carries only where to come back to. */
export const tableActionSchema = z.object({ next });

/** Approve, decline and remove: the player the GM is acting on. */
export const playerActionSchema = actionSchema.required({ playerId: true });

/** Campanha aberta: "Quero jogar esta" and leaving one session. */
export const sessionSignupSchema = tableActionSchema.extend({ sessionId: z.uuid() });

/** Mirrors the `registrations_message_length` check. */
export const JOIN_MESSAGE_MAX = 500;

/** The first line of the extension's note this page shows, so the api can tell when it changed. */
const note = z.string().max(500).default('');

/** The lista de espera: where to come back to, and the note the player saw. */
export const waitlistSchema = tableActionSchema.extend({ note });

/** Join: the same, and the optional note the player leaves for the GM. */
export const joinSchema = waitlistSchema.extend({
  message: z.string().trim().max(JOIN_MESSAGE_MAX).default(''),
});

/** The GM's rating of a player, from the manage page: who, the stars, the GM's own note. */
export const playerRatingFormSchema = playerRatingSchema.extend({ next });
