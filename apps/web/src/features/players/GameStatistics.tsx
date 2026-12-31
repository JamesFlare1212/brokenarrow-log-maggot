import { SectionView } from '@/app/analytics';
import { controlShapeClasses } from '@/lib/surfaces';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { ChartColumn, RefreshCw } from 'lucide-react';
import { FlagRandomIcon, FlagRusIcon, FlagUsaIcon } from '@ba/unit-icons/categories/flags';
import type { GameStatistics, PlayerReport } from '@ba/contracts';
import { formatMetric, formatTime } from '@ba/shared';
import { useApp } from '@/app/state';
import { useI18n } from '@/hooks/useI18n';
import { useRequest } from '@/hooks/useRequest';
import { Dialog, Empty, Notice } from '@/components/ui';
import { Button } from '@/components/ui/button';
import { LoadingStatus } from '@/components/LoadingState';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';

const flags = new Map([
  ['Russia', FlagRusIcon],
  ['USA', FlagUsaIcon],
  ['Random', FlagRandomIcon],
]);

function Faction({ name }: { name: string }) {
  const Flag = flags.get(name);
  if (!Flag) return name;
  return (
    <span className="inline-flex items-center gap-1.5 align-middle">
      <Flag size={24} />
      {name}
    </span>
  );
}

function Pairing({ name }: { name: string }) {
  const [left, right, extra] = name.split(' × ');
  if (!left || !right || extra !== undefined) return name;
  return (
    <>
      <Faction name={left} /> × <Faction name={right} />
    </>
  );
}

export function OfficialStats({
  report,
  preview = false,
  pending = false,
}: {
  report: PlayerReport | null;
  preview?: boolean;
  pending?: boolean;
}) {
  const { t } = useI18n();
  const stats = report?.official;
  if (!stats && !pending) return null;
  const waiting = pending || preview;
  return (
    <section
      aria-busy={waiting}
      aria-label={t('game.personal')}
      className="flex flex-wrap items-center gap-x-4 gap-y-2 px-1.5 text-xs"
    >
      <h4 className="font-semibold">{t('game.personal')}</h4>
      {(['rank', 'wins', 'losses', 'kd', 'captured', 'friendly', 'supplies'] as const).map(
        (key) => {
          const value = stats?.[key];
          return (
            <span key={key} className="inline-flex items-center gap-1.5 text-muted-foreground">
              {t('game.' + key)}{' '}
              <strong
                className={cn(
                  'inline-flex h-4 items-center font-medium text-foreground tabular-nums',
                  key === 'supplies'
                    ? 'min-w-[10ch]'
                    : key === 'rank' || key === 'captured'
                      ? 'min-w-[6ch]'
                      : 'min-w-[4ch]',
                )}
              >
                {waiting ? (
                  <Skeleton className="h-3 w-full" />
                ) : (
                  formatMetric(value ?? null, key === 'kd' ? 2 : 0)
                )}
              </strong>
            </span>
          );
        },
      )}
    </section>
  );
}

export function GameStatisticsButton({ onSelect }: { onSelect: (id: string) => void }) {
  const { api } = useApp(),
    { t, locale } = useI18n();
  const [open, setOpen] = useState(false);
  const { load, data, error, pending } = useRequest<GameStatistics>();
  const fetchStats = (force = false) =>
    load(() => api.invoke('players.statistics', { force }), true);
  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="lg"
        aria-label={t('game.stats')}
        className="players-max-30:aspect-square players-max-30:px-0"
        onClick={() => {
          setOpen(true);
          void fetchStats();
        }}
      >
        <ChartColumn />
        <span className="players-max-30:sr-only">{t('game.stats')}</span>
      </Button>
      {open &&
        createPortal(
          <Dialog
            open
            title={t('game.stats')}
            onClose={() => setOpen(false)}
            className="sm:max-w-2xl"
            headerActions={
              <Button
                size="icon-sm"
                variant="ghost"
                disabled={pending}
                aria-label={t('refresh')}
                onClick={() => void fetchStats(true)}
              >
                <RefreshCw className={cn(pending && 'animate-spin')} />
              </Button>
            }
          >
            <div className="grid min-w-0 gap-3 p-4 text-sm">
              {pending && <LoadingStatus />}
              {error && <Notice error>{error}</Notice>}
              {!data && pending && (
                <div aria-hidden className="grid min-w-0 gap-3">
                  <Tabs defaultValue="leaderboard" className="min-w-0">
                    <div className="min-w-0 overflow-hidden">
                      <TabsList variant="line">
                        {['leaderboard', 'maps', 'specs', 'countries'].map((key) => (
                          <TabsTrigger value={key} key={key} disabled>
                            {t('game.' + key)}
                          </TabsTrigger>
                        ))}
                      </TabsList>
                    </div>
                  </Tabs>
                  <div className="divide-y divide-border">
                    {Array.from({ length: 20 }, (_, i) => (
                      <div
                        key={i}
                        className="grid h-[2.5625rem] grid-cols-[2rem_minmax(0,1fr)_auto] items-center gap-3 p-2.5"
                      >
                        <span className="font-mono text-xs text-muted-foreground">{i + 1}</span>
                        <Skeleton className="h-3.5 w-32 max-w-full" />
                        <Skeleton className="h-3.5 w-14" />
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {data && (
                <>
                  <Tabs defaultValue="leaderboard" className="min-w-0 gap-3">
                    <div className="min-w-0 overflow-auto">
                      <TabsList aria-label={t('game.stats')} variant="line">
                        {['leaderboard', 'maps', 'specs', 'countries'].map((k) => (
                          <TabsTrigger key={k} value={k}>
                            {t('game.' + k)}
                          </TabsTrigger>
                        ))}
                      </TabsList>
                    </div>
                    <TabsContent value="leaderboard">
                      <SectionView section="statistics_leaderboard" />
                      {!data.leaderboard.length ? (
                        <Empty>{t('empty')}</Empty>
                      ) : (
                        <div className="divide-y divide-border">
                          {data.leaderboard.map((player) => (
                            <button
                              key={player.id}
                              className={cn(
                                controlShapeClasses,
                                'grid w-full grid-cols-[2rem_minmax(0,1fr)_auto] items-center gap-3 p-2.5 text-left hover:bg-muted focus-visible:outline-ring',
                              )}
                              onClick={() => {
                                setOpen(false);
                                onSelect(player.id);
                              }}
                            >
                              <span className="font-mono text-xs text-muted-foreground">
                                {player.place}
                              </span>
                              <span className="truncate font-medium">
                                {player.name}{' '}
                                <span className="text-xs text-muted-foreground">#{player.id}</span>
                              </span>
                              <span className="text-right font-semibold tabular-nums">
                                {formatMetric(player.rating, 0)}{' '}
                                <span className="text-xs font-normal text-muted-foreground">
                                  ELO
                                </span>
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                    </TabsContent>
                    <TabsContent value="maps" className="grid gap-3">
                      <SectionView section="statistics_maps" />
                      <div className="flex items-center justify-between text-xs text-muted-foreground">
                        <span>{t('game.mapCount')}</span>
                        <span>{t('game.sideWins')}</span>
                      </div>
                      {data.maps.map((map) => {
                        const sum = (map.alpha ?? 0) + (map.bravo ?? 0);
                        return (
                          <div
                            key={map.name}
                            className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4"
                          >
                            <span className="min-w-0 wrap-anywhere">
                              {map.name}{' '}
                              <span className="text-xs text-muted-foreground tabular-nums">
                                {formatMetric(map.matches, 0)}
                              </span>
                            </span>
                            {sum > 0 && map.alpha !== null && map.bravo !== null ? (
                              <span className="flex items-center gap-2 text-xs tabular-nums">
                                {formatMetric(map.alpha, 0)}
                                <span className="flex h-2 w-28 overflow-hidden rounded-full bg-muted-foreground/30 viewport-max-479:w-12">
                                  <span
                                    className="bg-muted-foreground"
                                    style={{ width: (100 * map.alpha) / sum + '%' }}
                                  />
                                </span>
                                {formatMetric(map.bravo, 0)}
                              </span>
                            ) : (
                              <span>—</span>
                            )}
                          </div>
                        );
                      })}
                      {!data.maps.length && <Empty>{t('empty')}</Empty>}
                    </TabsContent>
                    {(['specs', 'countries'] as const).map((k) => {
                      const max = Math.max(1, ...data[k].map((item) => item.count));
                      return (
                        <TabsContent key={k} value={k} className="grid gap-3">
                          <SectionView section={`statistics_${k}`} />
                          <p className="text-xs text-muted-foreground">
                            {t(k === 'specs' ? 'game.usage' : 'game.pairings')}
                          </p>
                          {data[k].map(({ name, count }) => (
                            <div
                              key={name}
                              className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-4 gap-y-1.5"
                            >
                              <span className="wrap-anywhere">
                                {k === 'countries' ? <Pairing name={name} /> : name}
                              </span>
                              <span className="font-medium tabular-nums">
                                {formatMetric(count, 0)}
                              </span>
                              <div className="col-span-2 h-1.5 overflow-hidden rounded-full bg-muted">
                                <div
                                  className="h-full rounded-full bg-muted-foreground"
                                  style={{ width: (100 * count) / max + '%' }}
                                />
                              </div>
                            </div>
                          ))}
                          {!data[k].length && <Empty>{t('empty')}</Empty>}
                        </TabsContent>
                      );
                    })}
                  </Tabs>
                  <p className="text-xs text-muted-foreground">
                    {t('game.source')} · {data.stale && t('stale') + ' · '}
                    {formatTime(data.updatedAt, locale)}
                  </p>
                </>
              )}
            </div>
          </Dialog>,
          document.body,
        )}
    </>
  );
}
