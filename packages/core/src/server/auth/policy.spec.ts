import { describe, expect, it } from 'vitest';
import { authorize, can, joinBlocker, playerRatingOpen, rateBlocker, type Actor } from './policy';
import type { TableStatus } from '../../tables/status-values';

const member: Actor = { id: 'member', role: 'member', status: 'active' };
const otherMember: Actor = { id: 'other', role: 'member', status: 'active' };
const gm: Actor = { id: 'gm', role: 'member', status: 'active' };
const admin: Actor = { id: 'admin', role: 'admin', status: 'active' };
const suspendedMember: Actor = { id: 'member', role: 'member', status: 'suspended' };
const suspendedGm: Actor = { id: 'gm', role: 'member', status: 'suspended' };
const suspendedAdmin: Actor = { id: 'admin', role: 'admin', status: 'suspended' };

const table = { gmId: 'gm', tableStatus: 'active' as const };

describe('can', () => {
  describe('table:create', () => {
    it.each([
      ['a member', member, true],
      ['an admin', admin, true],
      ['an anonymous visitor', null, false],
      ['a suspended member', suspendedMember, false],
      ['a suspended admin', suspendedAdmin, false],
    ])('for %s: %s', (_who, who, allowed) => {
      expect(can(who, 'table:create')).toBe(allowed);
    });
  });

  describe('table:reopen', () => {
    const closed = { gmId: 'gm', tableStatus: 'not_held' as const, kind: 'campaign' as const };
    it.each([
      ['its GM', gm, closed, true],
      ['an admin', admin, closed, true],
      ['another member', member, closed, false],
      ['an anonymous visitor', null, closed, false],
      ['a suspended GM', suspendedGm, closed, false],
      ['a one-shot', gm, { ...closed, kind: 'one_shot' as const }, false],
      ['a table still going', gm, { ...closed, tableStatus: 'active' as const }, false],
      ['a table taken down', gm, { ...closed, tableStatus: 'removed' as const }, false],
    ])('for %s: %s', (_case, who, resource, allowed) => {
      expect(can(who, 'table:reopen', resource)).toBe(allowed);
    });
  });

  describe('admin:access', () => {
    it.each([
      ['an admin', admin, true],
      ['a member', member, false],
      ['an anonymous visitor', null, false],
      ['a suspended admin', suspendedAdmin, false],
    ])('for %s: %s', (_who, who, allowed) => {
      expect(can(who, 'admin:access')).toBe(allowed);
    });
  });

  describe.each(['table:edit', 'table:disable'] as const)('%s', (action) => {
    it.each([
      ['the GM of that table', gm, true],
      ['an admin, who is not its GM', admin, true],
      ['another member', otherMember, false],
      ['a member who is not the GM, even with the same role', member, false],
      ['an anonymous visitor', null, false],
      ['the GM once suspended', suspendedGm, false],
      ['an admin once suspended', suspendedAdmin, false],
    ])('%s: %s', (_who, who, allowed) => {
      expect(can(who, action, table)).toBe(allowed);
    });

    it('is decided by the table it is asked about, not by who else owns tables', () => {
      expect(can(gm, action, { ...table, gmId: 'someone-else' })).toBe(false);
      expect(can(gm, action, { ...table, gmId: 'gm' })).toBe(true);
    });
  });

  describe.each(['table:edit', 'table:disable'] as const)('%s on a finished table', (action) => {
    it.each([
      ['active', true],
      ['awaiting_confirmation', true],
      ['not_held', true],
      ['concluded', false],
    ] as const)(
      'a table that is %s: allowed=%s, for its GM and for an admin alike',
      (status, ok) => {
        expect(can(gm, action, { ...table, tableStatus: status })).toBe(ok);
        expect(can(admin, action, { ...table, tableStatus: status })).toBe(ok);
      },
    );
  });

  it('denies an action it does not know, whoever asks', () => {
    const loose = can as (actor: Actor | null, action: string, resource?: unknown) => boolean;

    for (const who of [null, member, gm, admin]) {
      expect(loose(who, 'table:teleport', table)).toBe(false);
      expect(loose(who, 'constructor', table)).toBe(false);
    }
  });

  it('denies an edit when it is not told which table', () => {
    // A route that forgot the resource must not be waved through.
    expect(can(admin, 'table:edit', undefined as never)).toBe(false);
    expect(can(gm, 'table:disable', undefined as never)).toBe(false);
  });
});

describe('authorize', () => {
  it('does nothing when the action is allowed', () => {
    expect(() => authorize(gm, 'table:edit', table)).not.toThrow();
  });

  it('throws Forbidden when it is not, naming the action but nothing about the actor', () => {
    expect(() => authorize(otherMember, 'table:edit', table)).toThrowError(
      expect.objectContaining({ name: 'Forbidden', message: 'table:edit' }),
    );
  });

  it('throws Forbidden for an anonymous visitor as well', () => {
    expect(() => authorize(null, 'table:create')).toThrowError(
      expect.objectContaining({ name: 'Forbidden' }),
    );
  });
});

describe('table:join', () => {
  const open = {
    gmId: 'gm',
    tableStatus: 'active' as const,
    started: false,
    seatsLeft: 2,
    alreadyRegistered: false,
  };

  it.each([
    ['another member', otherMember, true],
    ['an admin, who is not the GM', admin, true],
    ['the GM of that table', gm, false],
    ['an anonymous visitor', null, false],
    ['a suspended member', suspendedMember, false],
  ])('%s: %s', (_who, who, allowed) => {
    expect(can(who, 'table:join', open)).toBe(allowed);
  });

  it.each([
    ['the table is disabled', { ...open, tableStatus: 'disabled' as const }, 'inactive'],
    [
      'the session has started, though the table is still active',
      { ...open, started: true },
      'inactive',
    ],
    ['there is no seat left', { ...open, seatsLeft: 0 }, 'full'],
    ['the player already has a registration', { ...open, alreadyRegistered: true }, 'registered'],
  ])('is refused when %s, and says why', (_what, facts, reason) => {
    expect(can(otherMember, 'table:join', facts)).toBe(false);
    expect(joinBlocker(otherMember, facts)).toBe(reason);
  });

  it('says nothing about the table to someone who may not join anyway', () => {
    expect(joinBlocker(gm, { ...open, seatsLeft: 0 })).toBe('forbidden');
    expect(joinBlocker(null, { ...open, tableStatus: 'disabled' })).toBe('forbidden');
  });

  it('has no blocker when the player may join', () => {
    expect(joinBlocker(otherMember, open)).toBeNull();
  });

  it('refuses a join it is given no facts for', () => {
    expect(can(otherMember, 'table:join', undefined as never)).toBe(false);
  });
});

describe('registration:manage (approve, decline, remove)', () => {
  it.each([
    ['the GM of that table', gm, true],
    ['an admin', admin, true],
    ['another member', otherMember, false],
    ['a member who has a registration there', member, false],
    ['an anonymous visitor', null, false],
    ['the GM once suspended', suspendedGm, false],
  ])('%s: %s', (_who, who, allowed) => {
    expect(can(who, 'registration:manage', { gmId: 'gm' })).toBe(allowed);
  });
});

describe('registration:leave', () => {
  it("lets a player leave their own registration, and nobody else's", () => {
    expect(can(member, 'registration:leave', { playerId: 'member' })).toBe(true);
    expect(can(otherMember, 'registration:leave', { playerId: 'member' })).toBe(false);
    expect(can(admin, 'registration:leave', { playerId: 'member' })).toBe(false); // an admin removes instead
  });

  it('is refused for anonymous visitors and suspended accounts', () => {
    expect(can(null, 'registration:leave', { playerId: 'member' })).toBe(false);
    expect(can(suspendedMember, 'registration:leave', { playerId: 'member' })).toBe(false);
  });
});

describe('table:rate', () => {
  const ready = {
    gmId: 'gm',
    registration: 'confirmed' as const,
    tableStatus: 'concluded' as const,
    firstSessionEnded: true,
  };

  it.each([
    ['a player with a confirmed seat', member, true],
    ['the GM of the table', gm, false],
    ['an anonymous visitor', null, false],
    ['a suspended player', suspendedMember, false],
  ])('%s: %s', (_who, who, allowed) => {
    expect(can(who, 'table:rate', ready)).toBe(allowed);
  });

  it.each([
    [
      'has only asked for a seat (pending)',
      { ...ready, registration: 'pending' as const },
      'not_registered',
    ],
    ['has no place at the table', { ...ready, registration: null }, 'not_registered'],
    [
      'played nothing yet: the first session has not ended',
      { ...ready, firstSessionEnded: false },
      'too_early',
    ],
    [
      'played in a session the GM has not confirmed happened',
      { ...ready, tableStatus: 'awaiting_confirmation' as const },
      'too_early',
    ],
    [
      'was at a table the GM said did not happen',
      { ...ready, tableStatus: 'not_held' as const },
      'too_early',
    ],
  ])('is refused for a player who %s, and says why', (_what, facts, reason) => {
    expect(can(member, 'table:rate', facts)).toBe(false);
    expect(rateBlocker(member, facts)).toBe(reason);
  });

  it('refuses a player the GM marked absent, but not one with no word on attendance', () => {
    expect(rateBlocker(member, { ...ready, attended: false })).toBe('absent');
    expect(can(member, 'table:rate', { ...ready, attended: false })).toBe(false);
    expect(rateBlocker(member, { ...ready, attended: true })).toBeNull();
    // Sessions confirmed before attendance existed have no word, and keep today's rule.
    expect(rateBlocker(member, { ...ready, attended: null })).toBeNull();
  });

  it('says nothing about the table to someone who may not rate anyway', () => {
    expect(rateBlocker(gm, { ...ready, firstSessionEnded: false })).toBe('forbidden');
    expect(rateBlocker(null, ready)).toBe('forbidden');
  });

  it('has no blocker when the player may rate', () => {
    expect(rateBlocker(member, ready)).toBeNull();
  });

  it('refuses a rating it is given no facts for', () => {
    expect(can(member, 'table:rate', undefined as never)).toBe(false);
  });
});

describe('table:confirm', () => {
  const waiting = { gmId: 'gm', tableStatus: 'awaiting_confirmation' as const };

  it.each([
    ['the GM of the table', gm, true],
    ['an admin', admin, true],
    ['another member', member, false],
    ['an anonymous visitor', null, false],
    ['a suspended GM', { ...gm, status: 'suspended' as const }, false],
  ])('%s: %s', (_who, who, allowed) => {
    expect(can(who, 'table:confirm', waiting)).toBe(allowed);
  });

  it.each(['active', 'disabled', 'concluded', 'not_held'] as const)(
    'is refused to the GM once the table is %s: the answer is only asked once',
    (tableStatus) => {
      expect(can(gm, 'table:confirm', { ...waiting, tableStatus })).toBe(false);
    },
  );
});

describe('report:file', () => {
  const facts = (over: { reporterSeated?: boolean } = {}) => ({
    gmId: 'gm',
    reporterSeated: false,
    ...over,
  });
  const player = (playerId: string, playerSeated = true) =>
    ({ type: 'player', playerId, playerSeated }) as const;

  it.each([
    ['anyone signed in reports a table', member, facts(), { type: 'table' } as const, true],
    ['the GM reports their own table', gm, facts(), { type: 'table' } as const, false],
    ['an anonymous visitor', null, facts(), { type: 'table' } as const, false],
    ['a suspended member', suspendedMember, facts(), { type: 'table' } as const, false],
    [
      'a seated player reports the GM',
      member,
      facts({ reporterSeated: true }),
      player('gm', false),
      true,
    ],
    [
      'a seated player reports another',
      member,
      facts({ reporterSeated: true }),
      player('other'),
      true,
    ],
    ['an outsider reports a seated player', member, facts(), player('other'), false],
    [
      'a seated player reports one who left',
      member,
      facts({ reporterSeated: true }),
      player('other', false),
      false,
    ],
    ['the GM reports a seated player', gm, facts(), player('member'), true],
    [
      'a seated player reports themselves',
      member,
      facts({ reporterSeated: true }),
      player('member'),
      false,
    ],
  ])('%s: %s', (_case, who, base, target, allowed) => {
    expect(can(who, 'report:file', { ...base, target })).toBe(allowed);
  });
});

describe('account:ban', () => {
  it.each([
    ['an admin bans a member', admin, member, true],
    ['an admin bans themselves', admin, admin, false],
    ['an admin bans another admin', admin, { ...admin, id: 'admin-2' }, false],
    ['a member bans someone', member, otherMember, false],
    ['a suspended admin', suspendedAdmin, member, false],
  ])('%s: %s', (_case, who, target, allowed) => {
    expect(can(who, 'account:ban', target)).toBe(allowed);
  });
});

describe('player:rate', () => {
  const facts = (
    over: Partial<{
      tableStatus: TableStatus;
      kind: 'campaign' | 'one_shot' | 'adventure' | 'open';
      markedPresent: boolean;
    }> = {},
  ) => ({
    gmId: 'gm',
    tableStatus: 'concluded' as TableStatus,
    kind: 'one_shot' as const,
    markedPresent: true,
    ...over,
  });

  it.each([
    ['the GM, a present player of a concluded one-shot', gm, facts(), true],
    ['an admin', admin, facts(), false],
    ['someone else', member, facts(), false],
    ['a suspended GM', suspendedGm, facts(), false],
    ['a player not marked present', gm, facts({ markedPresent: false }), false],
    ['a one-shot not yet confirmed', gm, facts({ tableStatus: 'awaiting_confirmation' }), false],
    ['a campaign that goes on', gm, facts({ kind: 'campaign', tableStatus: 'active' }), true],
    [
      'an adventure waiting for its next answer',
      gm,
      facts({ kind: 'adventure', tableStatus: 'awaiting_confirmation' }),
      true,
    ],
    [
      'a session that did not happen',
      gm,
      facts({ kind: 'campaign', tableStatus: 'not_held' }),
      false,
    ],
    ['a table taken down', gm, facts({ tableStatus: 'disabled' }), false],
  ])('%s: %s', (_case, who, resource, allowed) => {
    expect(can(who, 'player:rate', resource)).toBe(allowed);
  });

  it('opens the same way without a player in mind', () => {
    expect(playerRatingOpen({ tableStatus: 'concluded', kind: 'one_shot' })).toBe(true);
    expect(playerRatingOpen({ tableStatus: 'active', kind: 'one_shot' })).toBe(false);
    expect(playerRatingOpen({ tableStatus: 'active', kind: 'campaign' })).toBe(true);
    expect(playerRatingOpen({ tableStatus: 'draft', kind: 'campaign' })).toBe(false);
  });
});
