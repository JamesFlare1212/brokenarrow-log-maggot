import { Fragment, useLayoutEffect, useRef, type RefObject } from 'react';
import {
  Database,
  Info,
  List,
  Palette,
  Plug,
  Search,
  SlidersHorizontal,
  Users,
  Video,
  type LucideIcon,
} from 'lucide-react';
import { COLOR_SCHEMES } from '@ba/contracts';
import { Button } from '@/components/ui/button';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupClear,
  InputGroupInput,
} from '@/components/ui/input-group';
import { TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useI18n, translate } from '@/hooks/useI18n';
import { useApp } from '@/app/state';
import { cn } from '@/lib/utils';
import { SETTINGS_TABS, type SettingsTab } from './routes';

type Section = {
  label: string;
  icon: LucideIcon;
  group?: string;
  entries: [label: string, target: string, ...keywords: string[]][];
};

const sections: Record<SettingsTab, Section> = {
  general: {
    label: 'generalSettings',
    icon: SlidersHorizontal,
    entries: [
      ['language', 'settings-language', '中文', 'English'],
      ['autoQuery', 'setting-autoQueryCurrentMatch', 'automation', 'settingsSync'],
      ['matchSync', 'setting-matchSyncEnabled', 'automation', 'settingsSync'],
      ['banPolling', 'setting-banPollEnabled', 'automation', 'settingsSync'],
      ['analyticsDetails', 'analytics-details', 'analytics', 'Aptabase'],
      ['analyticsEnabled', 'setting-analyticsEnabled', 'analyticsEnabledShort'],
    ],
  },
  appearance: {
    label: 'appearance',
    icon: Palette,
    entries: [
      [
        'appearanceThemes',
        'settings-mode-heading',
        'themeMode.light',
        'themeMode.dark',
        'themeMode.system',
      ],
      [
        'appearanceColorScheme',
        'appearance-themes-heading',
        'colorScheme',
        ...COLOR_SCHEMES.map((color) => 'theme.' + color),
      ],
      ['glassOpacity', 'glass-opacity', 'appearanceGlass'],
      [
        'teamColorScheme',
        'appearance-team-heading',
        'teamColorScheme.relative',
        'teamColorScheme.fixed',
        'teamColorScheme.relativeHint',
        'teamColorScheme.fixedHint',
        'teamColorScheme.ally',
        'teamColorScheme.enemy',
      ],
      [
        'eloColorScheme',
        'appearance-elo-heading',
        'eloColorScheme.green-up',
        'eloColorScheme.red-up',
      ],
    ],
  },
  navigation: {
    label: 'navigationSettings',
    icon: List,
    entries: [
      ['sidebarWidth', 'sidebar-width'],
      [
        'panelOrder',
        'navigation-order-heading',
        'showInNavigation',
        'navigationOrderLabel',
        'sidebarSettings',
      ],
    ],
  },
  connection: {
    label: 'gameConnection',
    icon: Plug,
    group: 'settingsGame',
    entries: [
      ['logDirectory', 'settings-log', 'GameLogs', 'localFolders', 'detect'],
      ['decksDirectory', 'settings-decks', 'decks', 'localFolders'],
      ['health', 'settings-health-title', 'BATrace', 'healthCheck'],
    ],
  },
  accounts: {
    label: 'accounts',
    icon: Users,
    entries: [
      ['multiAccount', 'setting-multiAccountBond', 'settingsAccounts', '羁绊'],
      ['recognizedAccounts', 'account-list-title', 'delete'],
    ],
  },
  recording: {
    label: 'recordingSettings',
    icon: Video,
    entries: [
      ['autoRecord', 'rec-enabled', 'recordingBehavior'],
      ['recordingTest', 'rec-test'],
      ['display', 'rec-display', 'recordingVideo'],
      ['quality', 'rec-quality'],
      ['fps', 'rec-fps'],
      ['recordingQualityScore', 'rec-quality-score'],
      ['audio', 'rec-audio', 'recordingSound'],
      ['recordMicrophone', 'rec-microphone'],
      ['saveDirectory', 'rec-directory', 'recordingStorage'],
      ['migrateFilesOnChange', 'rec-migrate', 'migrateFiles', 'migration'],
    ],
  },
  cache: {
    label: 'cache',
    icon: Database,
    group: 'settingsSystem',
    entries: [
      ['cacheUsage', 'cache-usage-heading', 'cacheDataSize', 'cacheExpired'],
      ['cacheCleanup', 'cache-cleanup-heading', 'cacheClearAll', 'cacheClearExpired'],
    ],
  },
  about: {
    label: 'about',
    icon: Info,
    entries: [
      ['appUpdates', 'settings-update', 'version', 'updateCheck', 'updateDownload'],
      ['projectLinks', 'settings-links', 'GitHub', 'BATrace'],
    ],
  },
};

export function sectionFor(id: SettingsTab, retired: boolean): Section {
  return id === 'recording' && retired
    ? { label: 'recordingFiles', icon: Video, entries: [] }
    : sections[id];
}

export function SettingsNavigation({
  query,
  setQuery,
  search,
  select,
  show,
}: {
  query: string;
  setQuery: (value: string) => void;
  search: RefObject<HTMLInputElement | null>;
  select: (id: SettingsTab, target?: string) => void;
  show: boolean;
}) {
  const { t } = useI18n();
  const { recordingRetired, state } = useApp();
  const results = useRef<HTMLDivElement>(null);
  const navigation = useRef<HTMLDivElement>(null);
  const words = query.toLowerCase().trim().split(/\s+/);
  const searching = !!query.trim();
  useLayoutEffect(() => {
    const container = navigation.current;
    if (!container) return;
    if (query.trim()) container.scrollTop = 0;
    else container.querySelector('[aria-selected=true]')?.scrollIntoView?.({ block: 'nearest' });
  }, [query, show]);
  useLayoutEffect(() => {
    const list = navigation.current;
    if (!list) return;
    const update = () => {
      list.toggleAttribute('data-more-above', list.scrollTop > 1);
      list.toggleAttribute(
        'data-more-below',
        list.scrollHeight - list.clientHeight - list.scrollTop > 1,
      );
    };
    const observer = new ResizeObserver(update);
    observer.observe(list);
    for (const child of list.children) observer.observe(child);
    list.addEventListener('scroll', update);
    update();
    return () => {
      list.removeEventListener('scroll', update);
      observer.disconnect();
    };
  }, [searching]);
  const matches = (keys: string[]) => {
    const haystack = keys
      .flatMap((key) => [translate('zh', key), translate('en', key)])
      .join(' ')
      .toLowerCase();
    return words.every((word) => haystack.includes(word));
  };
  const items = SETTINGS_TABS.map((id) => ({ id, ...sectionFor(id, recordingRetired) }));
  const hits = searching
    ? items.flatMap(({ id, label, entries }) => {
        if (matches([label])) return [{ id, label, target: '', category: '' }];
        return entries
          .filter(([name, , ...keywords]) => matches([label, name, ...keywords]))
          .map(([name, target]) => ({ id, label: name, target, category: label }));
      })
    : [];
  return (
    <div
      id="settings-sidebar"
      className={cn(
        'settings-sidebar @container/navigation flex md:row-span-2 w-52 min-h-0 shrink-0 flex-col gap-[calc(var(--toolbar-inset)-var(--navigation-inset))] border-r border-foreground/8 bg-sidebar p-(--navigation-gutter) pt-(--toolbar-inset) viewport-max-767:w-full viewport-max-767:flex-1 viewport-max-767:border-0',
        !show && 'viewport-max-767:hidden',
      )}
    >
      <InputGroup className="mx-[calc(var(--toolbar-inset)-var(--navigation-gutter))] w-auto shrink-0 border-transparent bg-transparent hover:bg-foreground/5 focus-within:bg-background dark:bg-transparent dark:focus-within:bg-background">
        <InputGroupAddon align="inline-start">
          <Search aria-hidden="true" />
        </InputGroupAddon>
        <InputGroupInput
          ref={search}
          type="search"
          aria-label={t('settingsSearch')}
          placeholder={t('search')}
          aria-keyshortcuts="/"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing || !searching) return;
            if (event.key === 'Enter' && hits[0]) {
              event.preventDefault();
              select(hits[0].id, hits[0].target);
            }
            if (event.key === 'ArrowDown') {
              event.preventDefault();
              results.current?.querySelector('button')?.focus();
            }
          }}
        />
        {query ? (
          <InputGroupClear label={t('clearSearch')} onClear={() => setQuery('')} />
        ) : (
          <InputGroupAddon align="inline-end" className="viewport-max-767:hidden">
            <kbd aria-hidden="true" className="bg-foreground/7 text-center text-xs leading-5">
              /
            </kbd>
          </InputGroupAddon>
        )}
      </InputGroup>
      <div
        ref={navigation}
        className="-me-(--scrollbar-size) min-h-0 overflow-y-auto overscroll-contain scroll-py-4 data-[more-above]:[--fade-start:--spacing(4)] data-[more-below]:[--fade-end:--spacing(4)] mask-[linear-gradient(transparent,black_var(--fade-start,0px),black_calc(100%-var(--fade-end,0px)),transparent)] forced-colors:mask-none [&>*]:w-[100cqi] [&>*]:max-w-full"
      >
        <TabsList
          variant="navigation"
          aria-label={t('settingsCategories')}
          hidden={searching}
          className="settings-tabs"
        >
          {items.map(({ id, icon: TabIcon, label, group }) => (
            <Fragment key={id}>
              {group && (
                <span
                  aria-hidden="true"
                  className="mt-4 px-2 pb-1 text-xs font-medium text-muted-foreground"
                >
                  {t(group)}
                </span>
              )}
              <TabsTrigger
                value={id}
                id={'settings-tab-' + id}
                aria-controls={'settings-panel-' + id}
                aria-label={t(label)}
                onClick={() => select(id)}
              >
                <TabIcon aria-hidden="true" />
                <span>{t(label)}</span>
                {id === 'about' && (
                  <span
                    aria-hidden="true"
                    className="ml-auto text-xs font-normal tabular-nums text-muted-foreground"
                  >
                    v{state.updates.currentVersion}
                  </span>
                )}
              </TabsTrigger>
            </Fragment>
          ))}
        </TabsList>
        {searching && (
          <div
            className="flex flex-col gap-1 p-(--navigation-inset)"
            ref={results}
            onKeyDown={(event) => {
              if (!(event.target instanceof HTMLButtonElement)) return;
              if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault();
                const next =
                  event.key === 'ArrowDown'
                    ? event.target.nextElementSibling
                    : (event.target.previousElementSibling ?? search.current);
                if (next instanceof HTMLElement) next.focus();
              }
            }}
          >
            {hits.length === 0 && (
              <p role="status" className="px-2 py-3 text-sm text-muted-foreground">
                {t('settingsNotFound')}
              </p>
            )}
            {hits.map(({ id, label, target, category }) => (
              <Button
                variant="ghost"
                key={id + target}
                className="h-auto w-full flex-col items-start gap-0.5 px-2.5 py-2 text-left whitespace-normal wrap-anywhere hover:bg-foreground/5"
                onClick={() => select(id, target)}
              >
                <span>{t(label)}</span>
                {category && (
                  <span className="text-xs font-normal text-muted-foreground">{t(category)}</span>
                )}
              </Button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
