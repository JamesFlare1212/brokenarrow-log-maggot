import {
  createContext,
  useContext,
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useState,
  type ReactNode,
} from 'react';
import { toast, Toaster } from '@/components/ui/toast';
import { Button, Loading, Notice } from '../components/ui';
import { ConfirmationProvider } from '../components/Confirmation';
import type {
  AppEvent,
  Bootstrap,
  Bridge,
  Panel,
  Player,
  PublicConfig,
  RpcMethod,
  MiniInfo,
} from '@ba/contracts';
import { LocaleContext, translate } from '../hooks/useI18n';
import { TeamColorScheme } from '@/lib/team-colors';
import { AnalyticsBridge } from './analytics';
import { attachLongTasks } from './diagnostics';
import { hasAnalyticsChoice, isRecordingRetired, PANELS } from '@ba/contracts';
import { errorMessage } from '@ba/shared';
import { useMaggotRequests } from '../hooks/useMaggotRequests';
import { useAppearance } from '../hooks/useAppearance';
import { useSettingsAutosave } from '../hooks/useSettingsAutosave';
import { settingsTabFromHash, type SettingsTab } from '../features/settings/routes';
import { archiveMatchFromHash } from '../features/matches/routes';
import { createMatchListReader } from './match-list';
export type ModalRoute =
  | { type: 'profile'; id: string; name: string }
  | { type: 'match'; fid: string }
  | { type: 'recordingSettings'; enable?: boolean }
  | { type: 'replay'; id: string; title: string }
  | { type: 'banAlert'; players: import('@ba/contracts').Ban[] }
  | null;
interface RosterResult {
  player: Player;
  info: MiniInfo | null;
  error: string | null;
  cacheMiss?: true;
}
interface AppState extends Bootstrap {
  rosters: {
    current: { requestId: string; rows: Record<string, RosterResult> };
    previous: { requestId: string; rows: Record<string, RosterResult> };
  };
  preview: { sessionId: string; dataUrl: string; hasAudio: boolean } | null;
  matchesRevision: number;
  replaysRevision: number;
  decksRevision: number;
  bansRevision: number;
  maggotProgress: {
    requestId: string;
    id: string;
    done: number;
    scanned: number;
    total: number;
  } | null;
}
type Action = { type: 'bootstrap'; bootstrap: Bootstrap } | { type: 'event'; event: AppEvent };
function reduce(state: AppState | null, action: Action): AppState | null {
  if (action.type === 'bootstrap')
    return {
      ...action.bootstrap,
      activeAccountId: action.bootstrap.session.localPlayerId ?? action.bootstrap.activeAccountId,
      rosters: { current: { requestId: '', rows: {} }, previous: { requestId: '', rows: {} } },
      preview: null,
      matchesRevision: 0,
      replaysRevision: 0,
      decksRevision: 0,
      bansRevision: 0,
      maggotProgress: null,
    };
  if (!state || action.event.revision <= state.revision) return state;
  const e = action.event,
    next = { ...state, revision: e.revision };
  switch (e.type) {
    case 'updates':
      return { ...next, updates: e.updates };
    case 'config':
      return { ...next, config: e.config };
    case 'session':
      return {
        ...next,
        session: e.session,
        activeAccountId: e.session.localPlayerId ?? next.activeAccountId,
      };
    case 'watcher':
      return { ...next, watcher: e.watcher };
    case 'health':
      return { ...next, health: e.health };
    case 'recording':
      return {
        ...next,
        recording: e.recording,
        preview: e.recording.phase === 'recording' ? next.preview : null,
      };
    case 'preview':
      return next.recording.phase === 'recording' && e.sessionId === next.recording.sessionId
        ? { ...next, preview: e }
        : next;
    case 'matches':
      return { ...next, matchesRevision: next.matchesRevision + 1 };
    case 'replays':
      return { ...next, replaysRevision: next.replaysRevision + 1 };
    case 'decks':
      return { ...next, deckAlert: e.alert, decksRevision: next.decksRevision + 1 };
    case 'bans':
      return { ...next, bansRevision: next.bansRevision + 1 };
    case 'maggot':
      return { ...next, maggotProgress: e };
    case 'roster': {
      if (e.context === 'current' && e.generation !== next.session.generation) return next;
      const old = next.rosters[e.context],
        rows = old.requestId === e.requestId ? old.rows : {};
      return {
        ...next,
        rosters: {
          ...next.rosters,
          [e.context]: {
            requestId: e.requestId,
            rows: {
              ...rows,
              [e.player.id]: {
                player: e.player,
                info: e.info,
                error: e.error,
                cacheMiss: e.cacheMiss,
              },
            },
          },
        },
      };
    }
    default:
      return next;
  }
}
interface PageBreadcrumbDetail {
  label: string;
  compactLabel?: string;
  onBack: () => void;
}
interface RendererAccess {
  method: (method: RpcMethod) => boolean;
  preference: (key: keyof PublicConfig) => boolean;
}
const unrestricted: RendererAccess = { method: () => true, preference: () => true };
interface AppContextValue {
  recordingRetired: boolean;
  readMatches: ReturnType<typeof createMatchListReader>;
  access: RendererAccess;
  api: Bridge;
  state: AppState;
  page: Panel;
  setPage: (page: Panel) => void;
  breadcrumbs: Partial<Record<Panel, PageBreadcrumbDetail>>;
  setBreadcrumb: (page: Panel, detail: PageBreadcrumbDetail | null) => void;
  settingsTab: SettingsTab | null;
  openSettings: (tab?: SettingsTab) => void;
  closeSettings: () => void;
  settings: ReturnType<typeof useSettingsAutosave>;
  recordingPreferences: { moveFiles: boolean; setMoveFiles: (value: boolean) => void };
  modal: ModalRoute;
  openModal: (route: ModalRoute) => void;
  closeModal: () => void;
  backModal?: () => void;
  patchConfig: (patch: Partial<PublicConfig>) => Promise<void>;
  notify: (message: string, error?: boolean) => void;
  maggot: ReturnType<typeof useMaggotRequests>['maggot'];
  runMaggot: ReturnType<typeof useMaggotRequests>['runMaggot'];
}
const Context = createContext<AppContextValue | null>(null);
export function useApp(): AppContextValue {
  const value = useContext(Context);
  if (!value) throw new Error('App provider missing');
  return value;
}

function notify(message: string, error = false) {
  if (error) toast.error(message);
  else toast.success(message);
}

export function AppProvider({
  api,
  bootstrapApi = api,
  access = unrestricted,
  children,
}: {
  api: Bridge;
  bootstrapApi?: Bridge;
  access?: RendererAccess;
  children: ReactNode;
}) {
  const [state, dispatch] = useReducer(reduce, null),
    [page, updatePage] = useState<Panel>(
      () =>
        (archiveMatchFromHash(location.hash) ? 'archive' : undefined) ||
        PANELS.find((panel) => location.hash === `#${panel}`) ||
        PANELS.find((panel) => panel === history.state?.baSettingsFrom) ||
        'current',
    ),
    [settingsTab, updateSettingsTab] = useState<SettingsTab | null>(() =>
      settingsTabFromHash(location.hash),
    ),
    [modalStack, setModalStack] = useState<NonNullable<ModalRoute>[]>([]),
    [breadcrumbs, updateBreadcrumbs] = useState<Partial<Record<Panel, PageBreadcrumbDetail>>>({}),
    [error, setError] = useState<string | null>(null),
    [attempt, setAttempt] = useState(0),
    [moveRecordingFiles, setMoveRecordingFiles] = useState(false);
  const setBreadcrumb = useCallback((panel: Panel, detail: PageBreadcrumbDetail | null) => {
    updateBreadcrumbs((current) => {
      if (
        detail
          ? current[panel]?.label === detail.label &&
            current[panel]?.compactLabel === detail.compactLabel &&
            current[panel]?.onBack === detail.onBack
          : !current[panel]
      )
        return current;
      const next = { ...current };
      if (detail) next[panel] = detail;
      else delete next[panel];
      return next;
    });
  }, []);
  const { maggot, runMaggot } = useMaggotRequests(api);
  const settings = useSettingsAutosave(api, state?.config);
  const modal = modalStack.at(-1) ?? null;
  const readMatches = useMemo(() => createMatchListReader(api), [api, state?.matchesRevision]);
  const openModal = useCallback(
    (route: ModalRoute) =>
      setModalStack((stack) =>
        route === null
          ? []
          : JSON.stringify(stack.at(-1)) === JSON.stringify(route)
            ? stack
            : [...stack, route],
      ),
    [],
  );
  const setPage = (next: Panel) => {
    if (location.hash !== `#${next}`) history.pushState(null, '', `#${next}`);
    updateSettingsTab(null);
    updatePage(next);
    window.dispatchEvent(new PopStateEvent('popstate'));
  };
  const openSettings = (tab: SettingsTab = 'general') => {
    const hash = `#settings/${tab}`;
    if (settingsTab) history.replaceState(history.state, '', hash);
    else history.pushState({ baSettingsFrom: page }, '', hash);
    updateSettingsTab(tab);
  };
  const closeSettings = () => {
    if (PANELS.some((panel) => panel === history.state?.baSettingsFrom)) history.back();
    else setPage(page);
  };
  useEffect(() => {
    const navigate = () => {
      const tab = settingsTabFromHash(location.hash);
      if (tab && location.hash !== `#settings/${tab}`)
        history.replaceState(history.state, '', `#settings/${tab}`);
      updateSettingsTab(tab);
      if (tab) {
        const from = PANELS.find((panel) => panel === history.state?.baSettingsFrom);
        if (from) updatePage(from);
        return;
      }
      const panel = archiveMatchFromHash(location.hash)
        ? 'archive'
        : PANELS.find((candidate) => location.hash === `#${candidate}`);
      if (panel || !location.hash) updatePage(panel || 'current');
    };
    navigate();
    window.addEventListener('hashchange', navigate);
    window.addEventListener('popstate', navigate);
    return () => {
      window.removeEventListener('hashchange', navigate);
      window.removeEventListener('popstate', navigate);
    };
  }, []);
  useEffect(() => {
    let active = true,
      acceptedRevision = -1;
    let buffered: AppEvent[] | null = [];
    let unsubscribe: (() => void) | undefined;
    const dispose = () => {
      if (!active) return;
      active = false;
      buffered = null;
      unsubscribe?.();
      unsubscribe = undefined;
    };
    const handle = (event: AppEvent) => {
      if (!active || event.revision <= acceptedRevision) return;
      acceptedRevision = event.revision;
      dispatch({ type: 'event', event });
      if (event.type === 'bans' && event.newly.length)
        openModal({ type: 'banAlert', players: event.newly });
      if (event.type === 'error') toast.error(event.message);
    };
    setError(null);
    void (async () => {
      try {
        unsubscribe = bootstrapApi.subscribe((event) => {
          if (!active) return;
          if (buffered) buffered.push(event);
          else handle(event);
        });
        const bootstrap = await bootstrapApi.invoke('app.bootstrap', null);
        if (!buffered) return;
        dispatch({ type: 'bootstrap', bootstrap });
        acceptedRevision = bootstrap.revision;
        for (const event of buffered.sort((a, b) => a.revision - b.revision)) handle(event);
        buffered = null;
      } catch (e) {
        if (!active) return;
        dispose();
        setError(errorMessage(e));
      }
    })();
    return dispose;
  }, [bootstrapApi, attempt]);
  const appearance = settings.draft ?? state?.config;
  useAppearance(appearance);
  const analytics =
    window.assistant === api && state?.config.analyticsEnabled && hasAnalyticsChoice(state.config)
      ? api
      : null;
  useEffect(() => (analytics ? attachLongTasks(analytics) : undefined), [analytics]);
  useEffect(() => {
    if (!state) return;
    document.documentElement.lang = state.config.lang === 'zh' ? 'zh-CN' : state.config.lang;
    document.title = translate(state.config.lang, 'brand');
  }, [state?.config.lang]);
  if (error !== null || !state) {
    const locale =
      state?.config.lang ?? (navigator.language.toLowerCase().startsWith('zh') ? 'zh' : 'en');
    return (
      <LocaleContext.Provider value={locale}>
        {error !== null ? (
          <div
            lang={locale}
            className="startup-error flex w-[min(32rem,_100%)] my-[10svh] mx-auto flex-col items-start gap-3 p-8"
          >
            <Notice error>{error || translate(locale, 'error')}</Notice>
            <Button onClick={() => setAttempt((value) => value + 1)}>
              {translate(locale, 'retry')}
            </Button>
          </div>
        ) : (
          <div lang={locale} className="startup w-[min(32rem,_100%)] my-[10svh] mx-auto p-8">
            <Loading />
          </div>
        )}
      </LocaleContext.Provider>
    );
  }
  const value: AppContextValue = {
    readMatches,
    recordingRetired: isRecordingRetired(state.version.current),
    api,
    access,
    state,
    page,
    setPage,
    breadcrumbs,
    setBreadcrumb,
    settingsTab,
    openSettings,
    closeSettings,
    settings,
    recordingPreferences: { moveFiles: moveRecordingFiles, setMoveFiles: setMoveRecordingFiles },
    modal,
    openModal,
    closeModal: () => openModal(null),
    backModal:
      modalStack.length > 1 ? () => setModalStack((stack) => stack.slice(0, -1)) : undefined,
    patchConfig: async (patch) => {
      try {
        await api.invoke('config.update', patch);
      } catch (e) {
        notify(errorMessage(e), true);
        throw e;
      }
    },
    notify,
    maggot,
    runMaggot,
  };
  return (
    <Context.Provider value={value}>
      <LocaleContext.Provider value={state.config.lang}>
        <TeamColorScheme value={appearance?.teamColorScheme ?? 'relative'}>
          <Toaster>
            <AnalyticsBridge.Provider value={analytics}>
              <ConfirmationProvider>{children}</ConfirmationProvider>
            </AnalyticsBridge.Provider>
          </Toaster>
        </TeamColorScheme>
      </LocaleContext.Provider>
    </Context.Provider>
  );
}
