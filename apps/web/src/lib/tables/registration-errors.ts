import { m } from '#lib/paraglide/messages.js';
import { formatWait } from '@mesaaberta/core/tables/format';

/** What went wrong with a seat action, as a sentence. The code is the one the server put in the form message. */
export function registrationError(code: string, retryAfter?: number): string {
  switch (code) {
    case 'rate_limited':
      return m.error_rate_limited({ wait: formatWait(retryAfter ?? 60) });
    case 'table_full':
      return m.table_error_full();
    case 'already_registered':
      return m.table_error_already();
    case 'note_changed':
      return m.table_error_note_changed();
    case 'adult_only':
      return m.table_error_adult_only();
    case 'forbidden':
      return m.table_error_forbidden();
    case 'already_rated':
      return m.table_error_already_rated();
    case 'too_early':
      return m.table_error_too_early();
    case 'invalid':
      return m.table_error_invalid();
    case 'direct_messages_off':
      return m.messages_gm_dm_off();
    default:
      return m.table_error_other();
  }
}
