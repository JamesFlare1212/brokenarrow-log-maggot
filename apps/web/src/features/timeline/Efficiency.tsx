import { useTeamColors } from '@/lib/team-colors';
import { controlShapeClasses } from '@/lib/surfaces';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronRight,
  TrendingUp,
  Layers,
  ArrowUpLeft,
  CornerDownLeft,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { Dialog } from '@/components/ui';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';
import { NoResults, ReplayFilters, TeamLabel, UnitName, useTimeline } from './presentation';
import { fmt, tradeRatio, tradePoints, clusterBounds, type TradePoint } from './model';

import { Scatter, PointTeams } from './ScatterPlot';
import { ZeroDistribution } from './ZeroDistribution';

export function Efficiency() {
  const { blueTeam } = useTeamColors();
  const { units, selected, t, setSelected, openUnit, full, prefs, range, scale } = useTimeline();
  const [trade, setTrade] = prefs.tradeMetric;
  const net = trade === 'net';
  const [only, setOnly] = prefs.scatterOnly;
  const [picked, setPicked] = prefs.scatterKey;
  const [zoom, setZoom] = prefs.scatterZoom;
  const [neighbors, setNeighbors] = useState<string[]>([]);
  const universe = useMemo(() => tradePoints(units, trade, range), [units, trade, range]);
  const [details, setDetails] = useState(false);
  const [, setZeroGroup] = prefs.zeroGroup;
  const list = useRef<HTMLDivElement>(null);
  const bounds = useMemo(() => clusterBounds(universe, only), [universe, only]);
  const points = useMemo(
    () =>
      zoom
        ? universe.filter((p) => p.cost <= bounds.cost && Math.abs(p.value) <= bounds.value)
        : universe,
    [universe, zoom, bounds],
  );
  const front = points.filter((p) => p.frontier);
  const current =
    points.find((p) => (!only || p.frontier) && p.units.some((u) => u.id === selected)) ??
    points.find((p) => (!only || p.frontier) && p.key === picked) ??
    [...front].sort(
      (a, b) => (b.cost ? b.value / b.cost : 0) - (a.cost ? a.value / a.cost : 0),
    )[0] ??
    (!only ? points[0] : undefined);
  const bestValue = [...front].sort((a, b) => b.value - a.value)[0];
  const bestReturn = [...front]
    .filter((p) => p.cost > 0)
    .sort((a, b) => b.value / b.cost - a.value / a.cost)[0];
  const visible = only ? front : points;
  const zeroPoints = visible.filter((p) => p.value === 0);
  const zeroCount = zeroPoints.reduce((sum, p) => sum + p.units.length, 0);
  const negative = visible.filter((p) => p.value < 0).reduce((n, p) => n + p.units.length, 0);
  const positive = visible.filter((p) => p.value > 0).reduce((n, p) => n + p.units.length, 0);
  const nearby = visible.filter((p) => neighbors.includes(p.key) && p !== current);
  useEffect(() => {
    const container = list.current;
    const row = container?.querySelector<HTMLElement>('[aria-current=true]');
    if (container && row)
      container.scrollTop = Math.max(
        0,
        row.offsetTop - container.clientHeight / 2 + row.offsetHeight / 2,
      );
  }, [current, selected, details]);
  function select(p: TradePoint) {
    setPicked(p.key);
    if (!p.units.some((u) => u.id === selected))
      setSelected(p.units.length === 1 ? p.units[0]!.id : null);
  }
  const group = current && (
    <div
      ref={list}
      className="relative max-h-60 divide-y divide-border overflow-auto overscroll-contain"
    >
      {current.units.map((unit) => (
        <button
          key={unit.id}
          data-testid="point-unit"
          aria-current={selected === unit.id}
          className={cn(
            controlShapeClasses,
            'flex w-full items-center justify-between gap-2 px-2 py-2 text-left hover:bg-foreground/5 focus-visible:outline-ring aria-current:bg-foreground/[.07] aria-current:ring-1 aria-current:ring-foreground/20 aria-current:ring-inset',
          )}
          onClick={() => {
            setDetails(false);
            openUnit(unit);
          }}
        >
          <UnitName unit={unit} />
          <span className="ml-auto font-mono text-xs text-muted-foreground">#{unit.netId}</span>
          <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
        </button>
      ))}
    </div>
  );
  return (
    <div className="grid min-w-0 gap-3">
      <ReplayFilters
        count={visible.reduce((sum, p) => sum + p.units.length, 0)}
        extra={[only && t('timeline.frontOnly'), zoom && t('timeline.dense')]}
        onClear={() => {
          setOnly(false);
          setZoom(false);
          setNeighbors([]);
        }}
      >
        <Button
          size="sm"
          variant={only ? 'secondary' : 'outline'}
          aria-pressed={only}
          onClick={() => setOnly((v) => !v)}
        >
          <TrendingUp />
          {t('timeline.frontOnly')}
        </Button>
      </ReplayFilters>
      {!full && <p className="text-xs text-muted-foreground">{t('timeline.intervalNote')}</p>}
      {!current ? (
        <NoResults
          message={!universe.length && units.length > 0 ? t('timeline.tradeExcluded') : undefined}
          onReset={() => {
            setZoom(false);
            setOnly(false);
          }}
        />
      ) : (
        <div className="grid min-w-0 items-start gap-3.5 @[55rem]/replay:grid-cols-[minmax(0,1fr)_minmax(18rem,29%)]">
          <Card className="@container/scatter min-w-0 gap-3 px-5 py-4 @max-[34rem]/replay:px-3">
            <Tabs
              value={trade}
              onValueChange={(metric) => {
                if (metric !== 'kills' && metric !== 'net') return;
                setTrade(metric);
                setNeighbors([]);
                setPicked('');
              }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <TabsList aria-label={t('timeline.returns')}>
                  {(['kills', 'net'] as const).map((metric) => (
                    <TabsTrigger
                      key={metric}
                      value={metric}
                      className="text-xs"
                      data-testid={'metric-' + metric}
                    >
                      {t(metric === 'kills' ? 'timeline.killValue' : 'timeline.netValue')}
                    </TabsTrigger>
                  ))}
                </TabsList>
                <Button
                  size="sm"
                  variant={zoom ? 'secondary' : 'outline'}
                  aria-pressed={zoom}
                  onClick={() => {
                    setZoom((v) => !v);
                    setNeighbors([]);
                  }}
                >
                  {zoom ? <ZoomOut /> : <ZoomIn />}
                  {t(zoom ? 'timeline.unzoom' : 'timeline.dense')}
                </Button>
              </div>
              <TabsContent
                value={trade}
                className="grid items-center gap-x-2 gap-y-1 text-xs text-muted-foreground @[34rem]/scatter:grid-cols-[1fr_auto]"
                data-testid={trade + '-summary'}
              >
                <span title={net ? t('timeline.netMethod') : undefined}>
                  {t(net ? 'timeline.netRule' : 'timeline.killRule')}
                </span>
                <span className="flex items-center gap-2 font-medium tabular-nums">
                  <span className="text-success">
                    {t('timeline.positive', { count: fmt(positive) })}
                  </span>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={!zeroCount}
                    className="gap-0.5 px-1.5 text-xs font-medium text-foreground underline decoration-muted-foreground/40 underline-offset-4 disabled:no-underline"
                    onClick={() => setZeroGroup('all')}
                    data-testid="open-zero"
                  >
                    {t('timeline.zeroCount', { count: fmt(zeroCount) })}
                    {!!zeroCount && <ChevronRight className="size-3" />}
                  </Button>
                  {net && (
                    <span className="text-destructive">
                      {t('timeline.negative', { count: fmt(negative) })}
                    </span>
                  )}
                </span>
              </TabsContent>
            </Tabs>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-muted-foreground [&>span]:inline-flex [&>span]:items-center [&>span]:gap-1.5">
              <TeamLabel team={0} />
              <TeamLabel team={1} />
              <span>
                <span
                  className={cn(
                    'size-2.5 rounded-full bg-linear-to-r from-50% to-50%',
                    blueTeam === 0 ? 'from-ally to-enemy' : 'from-enemy to-ally',
                  )}
                />
                {t('timeline.mixed')}
              </span>
              <span>
                <span className="w-5 border-t-2 border-success" />
                {t('timeline.pareto')}
              </span>
              <span className="min-w-24">
                <span className="w-5 border-t border-dashed border-muted-foreground" />
                {t(net ? 'timeline.balance' : 'timeline.breakEven')}
              </span>
            </div>
            <div className="flex flex-col gap-1 text-xs text-muted-foreground @[34rem]/scatter:flex-row @[34rem]/scatter:items-center @[34rem]/scatter:justify-between">
              <span className="inline-flex items-center gap-2">
                <ArrowUpLeft className="size-4" />
                {t(
                  zoom
                    ? net
                      ? 'timeline.netBounds'
                      : 'timeline.denseBounds'
                    : net
                      ? 'timeline.netIdeal'
                      : 'timeline.ideal',
                  { cost: fmt(bounds.cost), value: fmt(bounds.value) },
                )}
              </span>
              <div className="flex min-h-(--control-compact) flex-wrap items-center gap-2">
                {bestReturn && bestReturn.value > 0 && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-xs"
                    onClick={() => {
                      setNeighbors([]);
                      select(bestReturn);
                    }}
                  >
                    {t(net ? 'timeline.maxNetRoi' : 'timeline.maxRoi')}{' '}
                    <strong className="text-success">{tradeRatio(bestReturn)}</strong>
                  </Button>
                )}
                {bestValue && bestValue.value > 0 && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-xs"
                    onClick={() => {
                      setNeighbors([]);
                      select(bestValue);
                    }}
                  >
                    {t(net ? 'timeline.maxNet' : 'timeline.maxKills')}{' '}
                    <strong className="text-foreground">{fmt(bestValue.value)}</strong>
                  </Button>
                )}
              </div>
            </div>
            {details && (
              <Dialog
                open
                onClose={() => setDetails(false)}
                title={t('timeline.stack', { count: current.units.length })}
              >
                {group}
              </Dialog>
            )}
            <Scatter
              onGroup={() => setDetails(true)}
              onNearby={setNeighbors}
              points={points}
              current={current}
              only={only}
              select={select}
              onTouchZero={(point) => setZeroGroup(point.key)}
            />
            <ZeroDistribution points={zeroPoints} select={select} />
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <Layers className="size-3.5" />
                {t('timeline.sizeHint')}
                {scale === 'log' && ' · ' + t(net ? 'timeline.symLog' : 'timeline.logAxes')}
              </span>
              <span className="inline-flex items-center gap-1.5 @max-[34rem]/replay:hidden">
                <CornerDownLeft className="size-3.5" />
                {t('timeline.pointKeys')}
              </span>
            </div>
          </Card>
          <div className="grid min-w-0 gap-3.5">
            <Card size="sm" className="min-w-0 gap-2 px-4">
              {nearby.length > 0 && (
                <div className="flex max-h-28 flex-wrap items-center gap-1 overflow-y-auto pb-1 text-xs">
                  <span className="mr-1 text-muted-foreground">{t('timeline.nearby')}</span>
                  {nearby.map((p) => (
                    <Button
                      size="sm"
                      variant="outline"
                      key={p.key}
                      className="text-xs tabular-nums"
                      onClick={() => {
                        setNeighbors((other) => [current.key, ...other.filter((k) => k !== p.key)]);
                        select(p);
                      }}
                    >
                      {fmt(p.cost)} → {fmt(p.value)}
                    </Button>
                  ))}
                </div>
              )}
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-semibold">
                  {t('timeline.stack', { count: current.units.length })}
                </h3>
                <PointTeams point={current} />
                {current.frontier && (
                  <span className="text-xs font-medium text-success">{t('timeline.pareto')}</span>
                )}
              </div>
              <div className="grid grid-cols-3 gap-2 border-b border-border pb-2 text-xs text-muted-foreground">
                {[
                  [t('timeline.cost'), fmt(current.cost)],
                  [t(net ? 'timeline.netValue' : 'timeline.killValue'), fmt(current.value)],
                  [t(net ? 'timeline.netRatio' : 'timeline.roi'), tradeRatio(current)],
                ].map(([k, v]) => (
                  <span key={k} className="grid gap-1">
                    {k}
                    <strong className="text-lg font-semibold text-foreground tabular-nums">
                      {v}
                    </strong>
                  </span>
                ))}
              </div>
              {!details && group}
            </Card>
            <Card size="sm" className="min-w-0 gap-2.5 px-4">
              <h3 className="flex items-center gap-2 font-semibold">
                <TrendingUp className="size-4 text-success" />
                {t('timeline.pareto')}
              </h3>
              <p className="text-xs leading-relaxed text-muted-foreground">
                {t(net ? 'timeline.netPareto' : 'timeline.paretoHint')}
              </p>
              <div
                data-testid="pareto-list"
                className="grid max-h-72 grid-cols-[minmax(0,1fr)_auto] overflow-y-auto overscroll-contain"
              >
                {front.map((point) => (
                  <button
                    key={point.key}
                    aria-pressed={point.key === current.key}
                    onClick={() => select(point)}
                    className={cn(
                      controlShapeClasses,
                      'col-span-full grid w-full grid-cols-subgrid items-center gap-2 px-2 py-2 text-left text-xs hover:bg-foreground/[.035] focus-visible:outline-ring aria-pressed:bg-foreground/[.07]',
                    )}
                  >
                    <UnitName unit={point.units[0]!} secondary={false} />
                    <span className="text-right font-mono tabular-nums whitespace-nowrap">
                      {fmt(point.cost)} → {fmt(point.value)}
                    </span>
                  </button>
                ))}
              </div>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
