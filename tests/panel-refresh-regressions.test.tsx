'@vitest-environment jsdom';
import type { ReactNode } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import type {
  AppEvent,
  Ban,
  Bridge,
  DeckList,
  RpcInputs,
  RpcMethod,
  RpcOutputs,
} from '@ba/contracts';
import { AppProvider } from '../apps/web/src/app/state';
import { BansPanel } from '../apps/web/src/features/bans/BansPanel';
import { DecksPanel } from '../apps/web/src/features/decks/DecksPanel';
import { MatchArchive } from '../apps/web/src/features/matches/MatchArchive';
import { capturedAccounts, fixtureBootstrap, matchFixture } from './fixtures/ui';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

type Handler<K extends RpcMethod> = (input: RpcInputs[K]) => RpcOutputs[K] | Promise<RpcOutputs[K]>;
function show(panel: ReactNode, overrides: { [K in RpcMethod]?: Handler<K> }) {
  const handlers = { 'app.bootstrap': () => fixtureBootstrap, ...overrides };
  let emit!: (event: AppEvent) => void;
  const api: Bridge = {
    async invoke<K extends RpcMethod>(method: K, input: RpcInputs[K]) {
      const handle = handlers[method] as Handler<K> | undefined;
      if (!handle) throw new Error('Unexpected RPC: ' + method);
      return handle(input);
    },
    subscribe(callback) {
      emit = callback;
      return () => {};
    },
  };
  render(<AppProvider api={api}>{panel}</AppProvider>);
  return (event: AppEvent) => act(() => emit(event));
}
afterEach(cleanup);

it('reloads the active met-only filter after sync, even when its earlier list returns last', async () => {
  const met: Ban = {
    id: '1',
    name: 'Met',
    steamId: '',
    rating: null,
    firstSeenAt: 1,
    lastSeenAt: 2,
    encountered: true,
  };
  const other = { ...met, id: '2', name: 'Unmet', encountered: false };
  const sync = deferred<Ban[]>();
  const firstFiltered = deferred<Ban[]>();
  const list = vi
    .fn<Handler<'bans.list'>>()
    .mockReturnValueOnce([met, other])
    .mockReturnValueOnce(firstFiltered.promise)
    .mockImplementation(({ metOnly }) => (metOnly ? [{ ...met, name: 'Synced' }] : [met, other]));
  show(<BansPanel />, { 'bans.list': list, 'bans.sync': () => sync.promise });
  await screen.findByText('Unmet');
  fireEvent.click(screen.getByRole('button', { name: '同步' }));
  fireEvent.click(screen.getByRole('button', { name: '遇到过的封禁玩家' }));
  expect(list).toHaveBeenLastCalledWith({ metOnly: true });
  await act(async () => sync.resolve([met, other]));
  await act(async () => firstFiltered.resolve([met]));
  expect(list).toHaveBeenLastCalledWith({ metOnly: true });
  expect(screen.getByRole('button', { name: 'Synced #1' })).toBeTruthy();
  expect(screen.queryByText('Unmet')).toBeNull();
});

it.each(['scan', 'row refresh'] as const)(
  'reloads the selected account when a prior %s finishes',
  async (action) => {
    const account = capturedAccounts[0]!;
    const previous = matchFixture({ id: '10', fid: '10', outcome: 'win', map: 'Previous' });
    const next = matchFixture({ id: '11', fid: '11', outcome: 'win', map: 'Selected' });
    const gate = deferred<void>();
    const list = vi.fn(({ accountId }: RpcInputs['matches.list']) =>
      accountId === account.id ? [next] : [previous, next],
    );
    show(<MatchArchive />, {
      'accounts.list': () => [account],
      'matches.list': list,
      'matches.scan': async () => {
        await gate.promise;
        return null;
      },
      'matches.detail': async () => {
        await gate.promise;
        return previous;
      },
    });
    fireEvent.click(await screen.findByRole('button', { name: '列表视图' }));
    const row = (await screen.findByText('Previous')).closest('tr')!;
    fireEvent.click(
      action === 'scan'
        ? screen.getByRole('button', { name: '刷新' })
        : within(row).getByRole('button', { name: /^刷新/ }),
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole('combobox', { name: '账号' }));
    await user.click(screen.getByRole('option', { name: `${account.name} · #${account.id}` }));
    await waitFor(() => expect(screen.queryByText('Previous')).toBeNull());
    list.mockClear();
    await act(async () => gate.resolve());
    expect(list).toHaveBeenCalledExactlyOnceWith({ accountId: account.id });
    expect(screen.getByText('Selected')).toBeTruthy();
    expect(screen.queryByText('Previous')).toBeNull();
  },
);

function deckList(decks: string[], backups: string[], root = 'A'): DeckList {
  const file = (name: string) => ({ name, size: 100, modifiedAt: 1 });
  return {
    decks: decks.map(file),
    backups: backups.map(file),
    decksDir: root + '/Decks',
    backupsDir: root + '/Backups',
    found: true,
  };
}

it('preserves checked files on open-folder and submits only surviving names after refresh', async () => {
  const first = deckList(['keep.dek', 'gone.dek'], ['keep.zip', 'gone.zip']);
  const second = deckList(['keep.dek', 'new.dek'], ['keep.zip', 'new.zip']);
  const open = deferred<null>();
  const updated = deferred<DeckList>();
  const list = vi.fn(() => Promise.resolve(first));
  const remove = vi.fn(() => ({ removed: 1 }));
  show(<DecksPanel />, {
    'decks.list': list,
    'decks.open': () => open.promise,
    'decks.delete': remove,
  });
  const front = within(
    (await screen.findByRole('checkbox', { name: 'keep.dek' })).closest('section')!,
  );
  const back = within(screen.getByRole('checkbox', { name: 'keep.zip' }).closest('section')!);
  for (const files of [front, back]) fireEvent.click(files.getByRole('checkbox', { name: '全选' }));
  fireEvent.click(back.getByRole('button', { name: '打开目录' }));
  await act(async () => open.resolve(null));
  for (const files of [front, back])
    expect(files.getByRole('checkbox', { name: '全选' }).getAttribute('aria-checked')).toBe('true');
  list.mockReturnValueOnce(updated.promise);
  fireEvent.click(front.getByRole('button', { name: '刷新' }));
  await act(async () => updated.resolve(second));
  expect(back.getByRole('button', { name: '恢复到当前卡组' }).hasAttribute('disabled')).toBe(false);
  fireEvent.click(front.getByRole('button', { name: '删除' }));
  const confirm = within(await screen.findByRole('alertdialog'));
  expect(confirm.getByText('keep.dek')).toBeTruthy();
  expect(confirm.queryByText(/gone\.dek/)).toBeNull();
  fireEvent.click(confirm.getByRole('button', { name: '删除' }));
  await waitFor(() =>
    expect(remove).toHaveBeenCalledExactlyOnceWith({ kind: 'decks', names: ['keep.dek'] }),
  );
});

it('invalidates checked names and an open confirmation when changing to a directory with identical filenames', async () => {
  const next = deferred<DeckList>();
  const list = vi
    .fn(() => next.promise)
    .mockResolvedValueOnce(deckList(['same.dek'], ['same.zip']));
  const remove = vi.fn(() => ({ removed: 1 }));
  const emit = show(<DecksPanel />, { 'decks.list': list, 'decks.delete': remove });
  const first = await screen.findByRole('checkbox', { name: 'same.dek' });
  fireEvent.click(first);
  fireEvent.click(screen.getByRole('checkbox', { name: 'same.zip' }));
  fireEvent.click(within(first.closest('section')!).getByRole('button', { name: '删除' }));
  const confirm = within(await screen.findByRole('alertdialog'));
  emit({
    type: 'config',
    config: { ...fixtureBootstrap.config, decksDir: 'B/Decks' },
    revision: fixtureBootstrap.revision + 1,
  });
  fireEvent.click(confirm.getByRole('button', { name: '删除' }));
  await act(async () => next.resolve(deckList(['same.dek'], ['same.zip'], 'B')));
  expect(remove).not.toHaveBeenCalled();
  for (const name of ['same.dek', 'same.zip'])
    expect(screen.getByRole('checkbox', { name }).getAttribute('aria-checked')).toBe('false');
  for (const button of screen.getAllByRole('button', { name: '删除' }))
    expect(button.hasAttribute('disabled')).toBe(true);
});
