// Retrospectiva: a person's year at the tables (`/u/<username>/review/<year>`).

/** The first year the platform has a Retrospectiva for. */
export const FIRST_REVIEW_YEAR = 2025;

/** The years there is a Retrospectiva for, against `now`: from the first one to the current one. */
export const isReviewYear = (year: number, now: Date) =>
  Number.isInteger(year) && year >= FIRST_REVIEW_YEAR && year <= now.getUTCFullYear();

/** A year runs in Brasília time: from 1 January 00:00 to the next 1 January 00:00 (UTC-3). */
export const reviewRange = (year: number) => ({
  from: new Date(Date.UTC(year, 0, 1, 3)),
  to: new Date(Date.UTC(year + 1, 0, 1, 3)),
});

/**
 * The year "Sua Retrospectiva" opens on, in Brasília time. January still shows the year that just
 * ended: that is when people look back, and the new year has nothing in it yet.
 */
export const currentReviewYear = (now: Date) => {
  const brasilia = new Date(now.getTime() - 3 * 3_600_000);
  return brasilia.getUTCFullYear() - (brasilia.getUTCMonth() === 0 ? 1 : 0);
};
