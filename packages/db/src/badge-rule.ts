/**
 * A badge's rule as stored: what is counted, how many it takes and which tables count. The names are
 * `COUNTS` in core's `badges/rule.ts`, which reads it back and leaves out what it does not know.
 */
export type StoredBadgeRule = { count: string; goal: number; kind?: string; modality?: string };
