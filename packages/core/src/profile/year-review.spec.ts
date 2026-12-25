import { describe, expect, it } from 'vitest';
import { currentReviewYear } from './year-review';

describe('currentReviewYear', () => {
  it.each([
    ['2026-12-25T12:00:00Z', 2026],
    // 21:00 to midnight on New Year's Eve in Brasília is already the next year in UTC.
    ['2027-01-01T00:30:00Z', 2026],
    ['2027-01-15T12:00:00Z', 2026],
    ['2027-02-01T02:59:59Z', 2026],
    ['2027-02-01T03:00:00Z', 2027],
  ])('%s opens on %i', (now, year) => {
    expect(currentReviewYear(new Date(now))).toBe(year);
  });
});
