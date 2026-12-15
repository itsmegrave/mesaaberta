import { afterEach, describe, expect, it, vi } from 'vitest';

const end = vi.fn(async () => undefined);
const postgres = vi.fn(() =>
  Object.assign(() => undefined, {
    end,
    unsafe: vi.fn(),
    begin: vi.fn(),
    options: { parsers: {}, serializers: {} },
  }),
);
vi.mock('postgres', () => ({ default: postgres }));

const { createDb, shareConnections } = await import('./client');

afterEach(() => {
  shareConnections(false);
  postgres.mockClear();
  end.mockClear();
});

describe('createDb', () => {
  it('opens a client per call and ends it on close, for the Workers (Hyperdrive pools)', async () => {
    await createDb('postgres://db').close();
    await createDb('postgres://db').close();

    expect(postgres).toHaveBeenCalledTimes(2);
    expect(end).toHaveBeenCalledTimes(2);
  });

  it('keeps one pool per connection string when shared, as a long-running server needs', async () => {
    shareConnections(true);

    await createDb('postgres://db').close();
    await createDb('postgres://db', { onQuery: () => undefined }).close();
    createDb('postgres://other');

    expect(postgres).toHaveBeenCalledTimes(2);
    expect(end).not.toHaveBeenCalled();
  });
});
