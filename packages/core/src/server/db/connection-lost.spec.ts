import { describe, expect, it } from 'vitest';
import { isConnectionLost } from './connection-lost';

const coded = (code: string) => Object.assign(new Error(code), { code });

describe('isConnectionLost', () => {
  it('knows a dropped connection, also when drizzle wrapped it', () => {
    expect(isConnectionLost(coded('CONNECTION_CLOSED'))).toBe(true);
    expect(isConnectionLost(new Error('Failed query', { cause: coded('CONNECTION_ENDED') }))).toBe(
      true,
    );
  });

  it.each(['57P01', '57P05', '25P03'])('knows a session the server ended (%s)', (code) => {
    expect(isConnectionLost(new Error('Failed query', { cause: coded(code) }))).toBe(true);
  });

  it('leaves every other failure alone', () => {
    expect(isConnectionLost(new Error('boom'))).toBe(false);
    expect(isConnectionLost(new Error('Failed query', { cause: coded('23505') }))).toBe(false);
    // A canceled query: the connection is still there.
    expect(isConnectionLost(coded('57014'))).toBe(false);
    expect(isConnectionLost(undefined)).toBe(false);
  });
});
