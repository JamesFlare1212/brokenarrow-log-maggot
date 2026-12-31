import type { ReactNode } from 'react';
import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, vi } from 'vitest';
import {
  type AppEvent,
  type Ban,
  type Bootstrap,
  type Bridge,
  type RpcInputs,
  type RpcMethod,
  type RpcOutputs,
  configSchema,
} from '@ba/contracts';
import { summarizeMaggot } from '@ba/shared';
import { App } from '@/app/App';
import { AppProvider } from '@/app/state';
import {
  capturedAccounts,
  capturedLocalMatch,
  capturedMatches,
  capturedPlayers,
  capturedReports,
  capturedProfiles,
  fixtureBootstrap,
} from '../fixtures/ui';
import { SidebarProvider } from '@/components/ui/sidebar';

type Handler<K extends RpcMethod> = (input: RpcInputs[K]) => RpcOutputs[K] | Promise<RpcOutputs[K]>;
type Handlers = { [K in RpcMethod]: Handler<K> };
interface Call {
  method: RpcMethod;
  input: RpcInputs[RpcMethod];
}
export const localPlayer = capturedPlayers.find(
  (p) => p.id === fixtureBootstrap.session.localPlayerId,
)!;
export const secondPlayer = capturedPlayers.find((p) => p.id !== localPlayer.id)!;
const missingHandlers: RpcMethod[] = [];

export function nativeFixture(
  initial = structuredClone(fixtureBootstrap),
  overrides: Partial<Handlers> = {},
) {
  const backend = structuredClone(initial);
  const defaults: Partial<Handlers> = {
    'matches.list': ({ accountId }) =>
      structuredClone(capturedMatches.filter((m) => !accountId || m.localPlayerId === accountId)),
    'matches.detail': ({ fid }) => {
      const match = capturedMatches.find((match) => match.fid === fid);
      if (!match) throw new Error('No recorded match fixture for ' + fid);
      return structuredClone(match);
    },
    'matches.local': ({ id }) => {
      if (id !== capturedLocalMatch.id)
        throw new Error('No recorded local match fixture for ' + id);
      return structuredClone(capturedLocalMatch);
    },
    'accounts.list': () => structuredClone(capturedAccounts),
    'players.search': ({ query }) => ({
      source: 'local',
      players: structuredClone(
        capturedPlayers.filter(
          (player) =>
            player.id.includes(query) || player.name.toLowerCase().includes(query.toLowerCase()),
        ),
      ),
    }),
    'players.report': ({ id }) => {
      const report = capturedReports[id];
      if (!report) throw new Error('No recorded player report for ' + id);
      return structuredClone(report);
    },
    'players.profile': ({ id }) => {
      const profile = capturedProfiles[id];
      if (!profile) throw new Error('No recorded player profile for ' + id);
      return structuredClone(profile);
    },
    'players.maggot': ({ id }) => summarizeMaggot(id, []),
    'bans.list': () => [],
    'decks.list': () => ({
      found: false,
      decksDir: 'test-profile/Decks',
      backupsDir: '',
      decks: [],
      backups: [],
    }),
    'replays.list': () => [],
    'replays.directory': () => ({ dir: 'test-profile/recordings', count: 0 }),
    'displays.list': () => [],
  };
  const listeners = new Set<(event: AppEvent) => void>();
  const calls: Call[] = [];
  const timeline: string[] = [];
  let subscriptions = 0;
  let unsubscriptions = 0;

  const emit = (event: AppEvent) => {
    if (event.revision > backend.revision) {
      backend.revision = event.revision;
      switch (event.type) {
        case 'config':
          backend.config = structuredClone(event.config);
          break;
        case 'session':
          backend.session = structuredClone(event.session);
          break;
        case 'watcher':
          backend.watcher = structuredClone(event.watcher);
          break;
        case 'recording':
          backend.recording = structuredClone(event.recording);
          break;
      }
    }
    for (const callback of listeners) callback(structuredClone(event));
  };

  const api: Bridge = {
    invoke: async <K extends RpcMethod>(method: K, input: RpcInputs[K]): Promise<RpcOutputs[K]> => {
      calls.push({ method, input: structuredClone(input) });
      timeline.push(`invoke:${method}`);
      const override = overrides[method] as Handler<K> | undefined;
      if (override) return override(input);
      if (method === 'app.bootstrap') return structuredClone(backend) as RpcOutputs[K];
      if (method === 'config.update') {
        const config = configSchema.parse({
          ...backend.config,
          ...(input as RpcInputs['config.update']),
        });
        emit({ type: 'config', config, revision: backend.revision + 1 });
        return structuredClone(config) as RpcOutputs[K];
      }
      const handler = defaults[method] as Handler<K> | undefined;
      if (handler) return handler(input);
      missingHandlers.push(method);
      throw new Error(`UI test must provide an RPC handler for ${method}`);
    },
    subscribe: (callback) => {
      subscriptions++;
      timeline.push('subscribe');
      listeners.add(callback);
      let active = true;
      return () => {
        if (!active) return;
        active = false;
        unsubscriptions++;
        listeners.delete(callback);
      };
    },
  };

  return {
    api,
    calls,
    callsFor(method: RpcMethod) {
      return calls.filter((call) => call.method === method);
    },
    timeline,
    emit,
    backend,
    get activeSubscriptions() {
      return listeners.size;
    },
    get subscriptions() {
      return subscriptions;
    },
    get unsubscriptions() {
      return unsubscriptions;
    },
  };
}

export function wrapper(api: Bridge) {
  return function TestProvider({ children }: { children: ReactNode }) {
    return (
      <AppProvider api={api}>
        <SidebarProvider>{children}</SidebarProvider>
      </AppProvider>
    );
  };
}

export function renderApp(api: Bridge) {
  return render(<App />, { wrapper: wrapper(api) });
}

export function bootstrapForApp(): Bootstrap {
  const bootstrap = structuredClone(fixtureBootstrap);
  bootstrap.config.panelOrder = ['current'];
  return bootstrap;
}

export function bannedPlayer(): Ban {
  return {
    id: '9000',
    name: 'Banned Arrow',
    steamId: '',
    rating: 2200,
    firstSeenAt: 1000,
    lastSeenAt: 2000,
    encountered: true,
  };
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', window.location.pathname + window.location.search);
  expect(missingHandlers.splice(0)).toEqual([]);
});
