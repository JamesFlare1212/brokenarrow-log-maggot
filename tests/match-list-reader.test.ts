import { expect, it, vi } from 'vitest';
import type { Bridge, Match } from '@ba/contracts';
import { createMatchListReader } from '../apps/web/src/app/match-list';

it('shares a pending archive read, isolates accounts, and retries failed or explicitly refreshed reads', async () => {
  let complete!: (matches: Match[]) => void;
  const invoke = vi
    .fn()
    .mockImplementationOnce(
      () =>
        new Promise<Match[]>((resolve) => {
          complete = resolve;
        }),
    )
    .mockResolvedValue([]);
  const read = createMatchListReader({ invoke, subscribe: () => () => {} } as Bridge);
  const first = read();
  expect(read()).toBe(first);
  await read('1');
  complete([]);
  await first;
  expect(read()).toBe(first);
  await read('1', true);
  await read();
  expect(invoke.mock.calls.map(([, input]) => input)).toEqual([
    {},
    { accountId: '1' },
    { accountId: '1' },
    {},
  ]);
  invoke.mockRejectedValueOnce(Error('offline'));
  await expect(read('2')).rejects.toThrow('offline');
  await expect(read('2')).resolves.toEqual([]);
});
