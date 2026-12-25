import '@mesaaberta/core/forms/zod-codes';
import { z } from 'zod';
import { isPartnerType, MAX_PARTNER_TYPES, orderedTypes } from '../partners/types';

z.config({ jitless: true });

// Shared by the report forms and the server. Keep in step with the `report_*` enums and checks in
// src/lib/server/db/schema.ts.

export const REPORT_TARGETS = [
  'table',
  'player',
  'crowdfunding',
  'partner',
  'message',
  'person',
  'place',
  'bug',
] as const;
export type ReportTarget = (typeof REPORT_TARGETS)[number];

export const REPORT_REASONS = [
  'spam',
  'harassment',
  'inappropriate_content',
  'no_show',
  'other',
  'broken_link',
  'scam',
  'off_topic',
  'no_backlink',
  'place_closed',
  'wrong_address',
  'not_public',
] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

/** What a member can give for a table or a player. The rest of `REPORT_REASONS` are for campaigns. */
export const TABLE_REPORT_REASONS = [
  'spam',
  'harassment',
  'inappropriate_content',
  'no_show',
  'other',
] as const satisfies readonly ReportReason[];

/** What a member can give for a crowdfunding campaign, and what an admin can remove one for. */
export const CROWDFUNDING_REPORT_REASONS = [
  'broken_link',
  'scam',
  'off_topic',
  'spam',
  'inappropriate_content',
  'other',
] as const satisfies readonly ReportReason[];

/** What a member can give for a partner, and what an admin can reject or remove one for. */
export const PARTNER_REPORT_REASONS = [
  'no_backlink',
  'broken_link',
  'scam',
  'spam',
  'inappropriate_content',
  'other',
] as const satisfies readonly ReportReason[];

/** What a member can give for an "Onde jogar" place, and what an admin can reject or remove one for. */
export const PLACE_REPORT_REASONS = [
  'place_closed',
  'wrong_address',
  'not_public',
  'spam',
  'inappropriate_content',
  'other',
] as const satisfies readonly ReportReason[];

/** What a member can give for a message, or for a person they talk to in Mensagens. */
export const MESSAGE_REPORT_REASONS = [
  'harassment',
  'spam',
  'scam',
  'inappropriate_content',
  'other',
] as const satisfies readonly ReportReason[];

/** How many messages a message or person report copies for the admin: the reported one and those before it. */
export const REPORT_EXCERPT_SIZE = 6;

// `open` and `reviewing` are still waiting on an admin; the other two are closed.
export const REPORT_STATUSES = ['open', 'reviewing', 'resolved', 'dismissed'] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];
export const OPEN_REPORT_STATUSES = [
  'open',
  'reviewing',
] as const satisfies readonly ReportStatus[];

/** Mirrors the `reports_details_length` and `reports_resolution_note_length` checks. */
export const REPORT_DETAILS_MAX = 1000;
export const RESOLUTION_NOTE_MAX = 1000;

const uuid = z.uuid();

/** What a member sends: the table it happened at, and the player when the report is about one. */
export const reportSchema = z.object({
  targetType: z.enum(['table', 'player']),
  playerId: z.union([z.literal(''), uuid]),
  reason: z.enum(TABLE_REPORT_REASONS),
  details: z.string().trim().max(REPORT_DETAILS_MAX),
});
export type ReportInput = z.output<typeof reportSchema>;

/** What a member sends about a crowdfunding campaign, which names no table and no player. */
export const crowdfundingReportSchema = z.object({
  reason: z.enum(CROWDFUNDING_REPORT_REASONS),
  details: z.string().trim().max(REPORT_DETAILS_MAX),
});
export type CrowdfundingReportInput = z.output<typeof crowdfundingReportSchema>;

/** The report form of a campaign's card: the campaign it is about, with the reason and details. */
export const reportCrowdfundingSchema = z.object({ id: uuid, ...crowdfundingReportSchema.shape });

/**
 * What a member sends from a conversation: a message (`messageId`) or the person they talk to
 * (`profileId`), with the reason and details. The conversation is the page's.
 */
export const messageReportSchema = z
  .object({
    targetType: z.enum(['message', 'person']),
    messageId: z.union([z.literal(''), uuid]).default(''),
    profileId: z.union([z.literal(''), uuid]).default(''),
    reason: z.enum(MESSAGE_REPORT_REASONS),
    details: z.string().trim().max(REPORT_DETAILS_MAX),
  })
  .refine((input) => (input.targetType === 'message' ? input.messageId : input.profileId), {
    path: ['targetType'],
    message: 'required',
  });
export type MessageReportInput = z.output<typeof messageReportSchema>;

/** An admin closing a report: accepted (`resolved`) or dismissed, with an optional note. */
export const closeReportSchema = z.object({
  id: uuid,
  note: z.string().trim().max(RESOLUTION_NOTE_MAX),
});

/** An admin action that names only the report. */
export const reportIdSchema = z.object({ id: uuid });

/** How many bug reports one grouping takes: a page of the list. */
export const BUG_GROUP_MAX = 100;

/** Grouping bug reports about the same problem: their ids as one comma-separated text field. */
export const groupBugsSchema = z.object({
  ids: z
    .string()
    .transform((value) => [...new Set(value.split(','))])
    .pipe(z.array(uuid).min(2).max(BUG_GROUP_MAX)),
});

/** Closing a reported table: the justification is required, and only its GM reads it. */
export const closeTableSchema = z.object({
  id: uuid,
  note: z.string().trim().min(1).max(RESOLUTION_NOTE_MAX),
});

/** Closing a table from the tables list: the same justification, with no report behind it. */
export const closeTableByIdSchema = z.object({
  tableId: uuid,
  note: z.string().trim().min(1).max(RESOLUTION_NOTE_MAX),
});

/** How long a ban lasts: a number of days, or for good. */
export const BAN_DURATIONS = ['7', '30', '90', 'permanent'] as const;
export type BanDuration = (typeof BAN_DURATIONS)[number];

/** When a ban of `duration` that starts at `now` ends; null for a permanent one. */
export const banEnd = (duration: BanDuration, now: Date) =>
  duration === 'permanent' ? null : new Date(now.getTime() + Number(duration) * 86_400_000);

const ban = {
  duration: z.enum(BAN_DURATIONS),
  // What the person is told by e-mail.
  reason: z.string().trim().min(1).max(RESOLUTION_NOTE_MAX),
};

/** Banning the person a report is about (the reported player). */
export const banFromReportSchema = z.object({ id: uuid, ...ban });

/** Banning from the user's admin page. */
export const banSchema = z.object({ profileId: uuid, ...ban });

/** From how many accepted reports against the tables someone runs the admin is warned. */
export const TABLE_REPORTS_WARNING = 3;

/** Revoking a ban. */
export const accountSchema = z.object({ profileId: uuid });

/** An admin taking a campaign down: the reason the submitter is told, and an optional note to them. */
export const removeCrowdfundingSchema = z.object({
  id: uuid,
  reason: z.enum(CROWDFUNDING_REPORT_REASONS),
  note: z.string().trim().max(RESOLUTION_NOTE_MAX),
  // The report the admin decided it from, when they did (it is accepted with the others about it).
  reportId: z.union([z.literal(''), uuid]).default(''),
});

/** What a member sends about a partner, which names no table and no player. */
export const partnerReportSchema = z.object({
  reason: z.enum(PARTNER_REPORT_REASONS),
  details: z.string().trim().max(REPORT_DETAILS_MAX),
});
export type PartnerReportInput = z.output<typeof partnerReportSchema>;

/** The report form of a partner's card: the partner it is about, with the reason and details. */
export const reportPartnerSchema = z.object({ id: uuid, ...partnerReportSchema.shape });

/** An action that names only the partner: an admin approving one, or its submitter withdrawing it. */
export const partnerIdSchema = z.object({ id: uuid });
export const approvePartnerSchema = partnerIdSchema;

/**
 * An admin correcting a partner's kinds ("Editar tipos…"): the slugs as one comma-separated text
 * field, so the decision travels like the others; one to MAX_PARTNER_TYPES known kinds.
 */
export const partnerTypesSchema = z.object({
  id: uuid,
  types: z
    .string()
    .transform((value) => [...new Set(value.split(',').map((slug) => slug.trim()))].filter(Boolean))
    .refine((types) => types.every(isPartnerType), 'invalid')
    .refine((types) => types.length > 0, 'required')
    .refine((types) => types.length <= MAX_PARTNER_TYPES, 'too_many_types')
    .transform((types) => orderedTypes(types)),
});

/** How many open reports, from as many members, hide a place until an admin acts (Grave: "more than 5"). */
export const PLACE_REPORTS_TO_HIDE = 6;

/** What a member gives when they report a place on its page. */
export const placeReportSchema = z.object({
  reason: z.enum(PLACE_REPORT_REASONS),
  details: z.string().trim().max(REPORT_DETAILS_MAX),
});
export type PlaceReportInput = z.output<typeof placeReportSchema>;

/** The report form on a place's page: the place it is about, with the reason and details. */
export const reportPlaceSchema = z.object({ id: uuid, ...placeReportSchema.shape });

/** The longest page path and browser description a bug report keeps; the rest is cut. */
export const BUG_CONTEXT_MAX = 300;

/** "Relatar bug": what went wrong, and the page the person was on (its path, without the query). */
export const bugReportSchema = z.object({
  details: z.string().trim().min(1).max(REPORT_DETAILS_MAX),
  // A path on this site and nothing else: the admin's page links to it.
  page: z
    .string()
    .max(BUG_CONTEXT_MAX)
    .regex(/^\/(?:[^\s/\\][^\s\\]*)?$/),
});

/** An admin putting back a place its reports hid: the reports are dismissed with the note. */
export const restorePlaceSchema = z.object({
  id: uuid,
  note: z.string().trim().max(RESOLUTION_NOTE_MAX),
  reportId: z.union([z.literal(''), uuid]).default(''),
});

/** An admin approving an "Onde jogar" place that waits for review. */
export const approvePlaceSchema = z.object({ id: uuid });

/** An admin rejecting a place that waits, or taking one down: the reason and a note the submitter reads. */
export const removePlaceSchema = z.object({
  id: uuid,
  reason: z.enum(PLACE_REPORT_REASONS),
  note: z.string().trim().max(RESOLUTION_NOTE_MAX),
  // The report the admin decided it from, when they did (it is accepted with the others about it).
  reportId: z.union([z.literal(''), uuid]).default(''),
});

/** An admin taking a partner down, or rejecting one that waits: the reason and a note the submitter reads. */
export const removePartnerSchema = z.object({
  id: uuid,
  reason: z.enum(PARTNER_REPORT_REASONS),
  note: z.string().trim().max(RESOLUTION_NOTE_MAX),
  // The report the admin decided it from, when they did (it is accepted with the others about it).
  reportId: z.union([z.literal(''), uuid]).default(''),
});
