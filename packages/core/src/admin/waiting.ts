/** The counts beside the admin sections, as `adminCounts` answers them. */
export type WaitingCounts = {
  reports: number;
  bugs: number;
  queue: number;
  connections: number;
  partners: number;
  tools: number;
  places: number;
  hiddenPlaces: number;
};

/**
 * Everything that waits on an admin, in one number: the Admin link in the account menu and the
 * phone's section button. Failed events are left out (they are a log, not a request).
 */
export const waitingOnAdmin = (counts: WaitingCounts) =>
  counts.reports +
  counts.bugs +
  counts.queue +
  counts.connections +
  counts.partners +
  counts.tools +
  counts.places +
  counts.hiddenPlaces;
