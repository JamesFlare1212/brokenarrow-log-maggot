import { useTeamColors } from '@/lib/team-colors';
import { cn } from '@/lib/utils';
import { segmentedControlClasses, controlShapeClasses } from '@/lib/surfaces';
import { useCallback, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Compass,
  ChevronRight,
  Map,
  Minus,
  Plus,
  Clock3,
  Layers,
  RefreshCw,
  ScanLine,
  Target,
  Crosshair,
} from 'lucide-react';
import { Dialog } from '@/components/ui';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { LossMap, PendingMap, areaName, distanceLabel } from './LossMap';
import { BrushHelp, BrushTools, useBrushEditor } from './MapTools';
import { LossTimes } from './LossTimes';
import { LossList } from './LossList';
import {
  battlefieldGrid,
  lossHotspots,
  defaultLossRadius,
  radiusStep,
  selectionLosses,
  type LossArea,
  type MapPoint,
  located,
} from './density';
import { clamp, fmt, matchesFilter, within, type Unit } from './model';
import { ReplayFilters, NoResults, TeamLabel, useTimeline } from './presentation';

function RadiusControl({
  radius,
  maximum,
  disabled,
  adjust,
}: {
  radius: number;
  maximum: number;
  disabled: boolean;
  adjust: (delta: number) => void;
}) {
  const { t } = useTimeline();
  const label = t('timeline.radius') + ' ' + distanceLabel(radius);
  return (
    <div className={cn(segmentedControlClasses, 'inline-flex')} role="group" aria-label={label}>
      <Button
        size="icon-xs"
        variant="ghost"
        aria-label={t('timeline.shrinkRadius')}
        disabled={disabled || radius <= radiusStep}
        onClick={() => adjust(-radiusStep)}
      >
        <Minus />
      </Button>
      <Button
        size="xs"
        variant="ghost"
        className="w-24 tabular-nums @max-[21rem]/maptools:w-16"
        title={t('timeline.resetRadius')}
        aria-label={label + ' · ' + t('timeline.resetRadius')}
        disabled={disabled}
        onClick={() => adjust(defaultLossRadius - radius)}
      >
        <span className="text-muted-foreground @max-[21rem]/maptools:hidden">
          {t('timeline.radius')}
        </span>
        {distanceLabel(radius)}
      </Button>
      <Button
        size="icon-xs"
        variant="ghost"
        aria-label={t('timeline.growRadius')}
        disabled={disabled || radius >= maximum}
        onClick={() => adjust(radiusStep)}
      >
        <Plus />
      </Button>
    </div>
  );
}

function CircleSummary({ area, reference }: { area: LossArea; reference?: string }) {
  const { t } = useTimeline();
  return (
    <div className="grid gap-2" aria-live="polite" aria-atomic="true" data-testid="map-summary">
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <h3 className="inline-flex items-center gap-1.5 font-semibold">
          <Crosshair className="size-4 text-primary" />
          {areaName(area, t)}
          {reference && ' · ' + reference}
        </h3>
        <span className="text-xs text-muted-foreground">
          {t(area.strokes ? 'timeline.brushSize' : 'timeline.circleSize', {
            size: distanceLabel(area.radius * 2),
          })}
        </span>
      </div>
      <div className="flex flex-wrap items-baseline justify-between gap-1.5 text-xs tabular-nums text-muted-foreground">
        <span>
          {t(area.strokes ? 'timeline.brushLoss' : 'timeline.actualLoss')}{' '}
          <strong
            data-testid="circle-total"
            className="ml-1 text-xl font-semibold tracking-tight text-foreground"
          >
            {fmt(area.value)}
          </strong>
        </span>
        <span>{t('timeline.units', { count: area.events.length })}</span>
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs tabular-nums text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <TeamLabel team={0} /> {fmt(area.alpha)}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <TeamLabel team={1} /> {fmt(area.bravo)}
        </span>
      </div>
    </div>
  );
}

const circleListClass = 'h-[clamp(10rem,30vh,18rem)] border-t border-border [&>div]:max-h-full';

function PendingAreas({ radius }: { radius: number }) {
  const { t } = useTimeline();
  const size = distanceLabel(radius * 2);
  return (
    <div className="grid min-w-0 gap-3.5">
      <Card size="sm" className="order-2 min-w-0 gap-2 px-4" aria-busy>
        <h3 className="inline-flex h-8 items-center gap-1.5 font-semibold">
          <Crosshair className="size-4" />
          {t('timeline.hotspots')}
        </h3>
        <p className="text-xs text-muted-foreground">{t('timeline.rawSum', { size })}</p>
        <div>
          {['w-[85%]', 'w-[73%]', 'w-[65%]', 'w-[59%]', 'w-[44%]'].map((w) => (
            <div
              key={w}
              className="grid h-9 grid-cols-[2rem_minmax(0,1fr)_3.8rem] items-center gap-2 px-2"
            >
              <Skeleton className="h-3 w-5" />
              <Skeleton className={cn('h-2', w)} />
              <Skeleton className="h-3 w-10 justify-self-end" />
            </div>
          ))}
        </div>
      </Card>
      <Card size="sm" className="hidden gap-3 px-4 @[53rem]/replay:flex" aria-busy>
        <div className="grid gap-2">
          <div className="flex h-5 items-center justify-between">
            <Skeleton className="h-4 w-24" />
            <span className="text-xs text-muted-foreground">
              {t('timeline.circleSize', { size })}
            </span>
          </div>
          <div className="flex h-7 items-center justify-between">
            <span className="inline-flex items-center gap-2 text-xs text-muted-foreground">
              {t('timeline.actualLoss')} <Skeleton className="h-5 w-16" />
            </span>
            <Skeleton className="h-3 w-16" />
          </div>
          <Skeleton className="h-4 w-40" />
        </div>
        <div className={cn(circleListClass, 'overflow-hidden')}>
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <div key={n} className="flex h-14 items-center justify-between gap-3">
              <Skeleton className="h-4 w-1/2" />
              <Skeleton className="h-4 w-10" />
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}

export function Battlefield({ pending, onRetry }: { pending: boolean; onRetry?: () => void }) {
  const { teamBackground } = useTeamColors();
  const { data, index, filter, range, selected, t, openUnit, prefs, mapScope, setView, setRange } =
    useTimeline();
  const all = useMemo(() => index.events.filter(located), [index]);
  const grid = useMemo(() => battlefieldGrid(data, all), [data, all]);
  const filtered = useMemo(
    () =>
      index.events.filter(
        (e) =>
          within(range, e.second) &&
          matchesFilter(e.victim, filter) &&
          (!mapScope || mapScope.ids.has(e.victimId)),
      ),
    [index, filter, range, mapScope],
  );
  const events = useMemo(() => filtered.filter(located), [filtered]);
  const [radius] = prefs.mapRadius;
  const size = distanceLabel(radius * 2);
  const maximum = clamp(
    Math.floor((grid.columns * grid.step * 0.4) / radiusStep) * radiusStep,
    defaultLossRadius,
    3000,
  );
  const hotspots = useMemo(() => lossHotspots(grid, events, radius), [grid, events, radius]);
  const [tracks, setTracks] = prefs.tracks;
  const [details, setDetails] = useState(false);
  const [showPins, setShowPins] = prefs.mapPins;
  const [heatOn, setHeatOn] = prefs.mapHeat;
  const [mode, setMode] = prefs.mapMode;
  const waiting = !all.length && pending && data.streamStatus === 'deferred';
  const missingPositions = !all.length && !waiting;
  const byTime =
    mode === 'time' || missingPositions || (!waiting && !events.length && !!filtered.length);
  const [objectives, setObjectives] = prefs.objectives;
  const [expanded, setExpanded] = prefs.mapExpanded;
  const selectedPoint = events.find((e) => e.victimId === selected)?.position;
  const automaticCenter = selectedPoint ?? hotspots[0]?.center;
  const editor = useBrushEditor(automaticCenter, maximum);
  const { target, draft, adjustRadius } = editor;
  const current = useMemo(() => {
    if (!events.length || !target) return undefined;
    return selectionLosses(grid, events, target, target.radius ?? radius);
  }, [target, grid, events, radius]);
  const setFocus = (center: MapPoint) => editor.commit({ center, radius });
  const nearest =
    current &&
    !current.strokes &&
    objectives &&
    grid.objectives
      .map((point) => ({
        name: point.name,
        distance: Math.hypot(point.x - current.center.x, point.z - current.center.z),
      }))
      .filter((o) => o.distance <= current.radius)
      .sort((a, b) => a.distance - b.distance)[0];
  const reference = nearest
    ? t(nearest.distance === 0 ? 'timeline.atObjective' : 'timeline.near', { point: nearest.name })
    : undefined;
  const total = events.reduce((s, e) => s + e.victim.cost, 0);
  const context = mapScope && (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <Button size="sm" variant="outline" onClick={() => setView(mapScope.back)}>
        <ArrowLeft />
        {t('timeline.backTo', { view: t('timeline.view.' + mapScope.back) })}
      </Button>
      <span className="font-medium">{mapScope.label}</span>
      <span className="text-muted-foreground">
        {t('timeline.units', { count: mapScope.ids.size })}
      </span>
      <Button size="sm" variant="ghost" onClick={() => setRange(range)}>
        {t('timeline.allEvent')}
      </Button>
    </div>
  );
  const history = mapScope ? prefs.scopedArea : prefs.area;
  const openLoss = useCallback(
    (unit: Unit) => {
      setDetails(false);
      if (!history.current && automaticCenter)
        history.replace({ center: automaticCenter, radius, automatic: true });
      openUnit(unit);
    },
    [history, automaticCenter, radius, openUnit],
  );
  const losses =
    current &&
    (current.events.length === 0 ? (
      <p className="flex min-h-20 h-full items-center justify-center text-center text-sm text-muted-foreground">
        {t(
          editor.disabled.clear && !draft
            ? 'timeline.startBrush'
            : current.strokes
              ? 'timeline.emptyBrush'
              : 'timeline.emptyCircle',
        )}
      </p>
    ) : (
      <LossList
        key={draft ? 'painting' : current.center.x + ':' + current.center.z + ':' + radius}
        events={current.events}
        onSelect={openLoss}
      />
    ));
  return (
    <div className="grid min-w-0 gap-3">
      {context}
      <ReplayFilters
        count={byTime || waiting ? filtered.length : events.length}
        compactAction={
          events.length > 0 ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="ml-auto gap-1.5 text-xs"
              data-testid="compact-heat-mode"
              onClick={() => setMode(byTime ? 'space' : 'time')}
            >
              {byTime ? <Map /> : <Clock3 />}
              {t(byTime ? 'timeline.heatSpace' : 'timeline.heatTime')}
            </Button>
          ) : undefined
        }
        extra={
          byTime
            ? []
            : [
                !heatOn && t('timeline.heatOff'),
                !showPins && t('timeline.pinsOff'),
                !tracks && t('timeline.tracksOff'),
                !objectives && t('timeline.objectivesOff'),
              ]
        }
        onClear={() => {
          setShowPins(true);
          setHeatOn(true);
          setTracks(true);
          setObjectives(true);
        }}
      >
        {!missingPositions && (
          <div
            role="group"
            aria-label={t('timeline.heatMode')}
            className={cn(segmentedControlClasses, 'hidden @[43rem]/replay:inline-flex')}
          >
            {(['space', 'time'] as const).map((key) => {
              const pressed = (key === 'time') === byTime;
              const Icon = key === 'time' ? Clock3 : Map;
              return (
                <Button
                  type="button"
                  data-testid={'heat-' + key}
                  key={key}
                  size="sm"
                  className="h-6 px-2 text-xs"
                  variant={pressed ? 'secondary' : 'ghost'}
                  aria-pressed={pressed}
                  disabled={key === 'space' && !events.length}
                  onClick={() => setMode(key)}
                >
                  <Icon />
                  {t(key === 'space' ? 'timeline.heatSpace' : 'timeline.heatTime')}
                </Button>
              );
            })}
          </div>
        )}
      </ReplayFilters>
      {byTime ? (
        <LossTimes
          grid={grid}
          events={filtered}
          missing={missingPositions}
          pending={pending}
          onRetry={onRetry}
        />
      ) : !current && !waiting ? (
        <NoResults message={t('timeline.noLocated')} />
      ) : (
        <div className="grid min-w-0 items-start gap-3.5 @[53rem]/replay:grid-cols-[minmax(0,1fr)_minmax(18rem,31%)]">
          <Card
            className="min-w-0 gap-3 px-5 py-4 @max-[34rem]/replay:px-3"
            onKeyDown={editor.onKeyDown}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="inline-flex flex-wrap items-center gap-2 text-base font-semibold">
                <Compass className="size-4" />
                {data.mapName}
                <span className="text-xs font-normal text-muted-foreground">
                  {data.streamOrigin === 'download'
                    ? t('timeline.downloaded')
                    : t('timeline.mapTitle')}
                </span>
                <BrushHelp />
              </h3>
              <span className="text-xs tabular-nums text-muted-foreground">
                {waiting ? (
                  <span className="inline-flex items-center gap-1.5" role="status">
                    <RefreshCw className="size-3.5 animate-spin" />
                    {t('timeline.streamLoading')}
                  </span>
                ) : (
                  <>
                    {t('timeline.coverage', { n: events.length, total: filtered.length })} ·{' '}
                    {t('timeline.loss')}{' '}
                    <strong className="text-sm text-foreground">{fmt(total)}</strong>
                  </>
                )}
              </span>
            </div>
            <div className="@container/maptools flex flex-wrap items-center gap-1.5">
              <div className="flex flex-wrap items-center gap-1.5 [&>button]:h-7 [&>button]:px-2 [&>button]:text-xs @max-[25rem]/maptools:gap-1 @max-[25rem]/maptools:[&>button]:px-1.5 @max-[25rem]/maptools:[&_svg]:hidden">
                <Button
                  size="sm"
                  variant={heatOn ? 'secondary' : 'outline'}
                  aria-pressed={heatOn}
                  data-testid="map-heat-layer"
                  disabled={waiting}
                  onClick={() => setHeatOn((v) => !v)}
                >
                  <Layers />
                  {t('timeline.heatLayer')}
                </Button>
                {(waiting || all.some((e) => e.track)) && (
                  <Button
                    size="sm"
                    disabled={waiting}
                    variant={tracks ? 'secondary' : 'outline'}
                    aria-pressed={tracks}
                    onClick={() => setTracks((v) => !v)}
                  >
                    {t('timeline.tracks')}
                  </Button>
                )}
                <Button
                  size="sm"
                  disabled={waiting}
                  variant={showPins ? 'secondary' : 'outline'}
                  aria-pressed={showPins}
                  onClick={() => setShowPins((v) => !v)}
                >
                  <ScanLine />
                  {t('timeline.pins')}
                </Button>
                {grid.objectives.length > 0 && (
                  <Button
                    size="sm"
                    variant={objectives ? 'secondary' : 'outline'}
                    aria-pressed={objectives}
                    onClick={() => setObjectives((v) => !v)}
                  >
                    <Target />
                    {t('timeline.objectives')}
                  </Button>
                )}
              </div>
              <div className="ml-auto flex flex-wrap items-center justify-between gap-1.5 @max-[44rem]/maptools:w-full">
                <BrushTools editor={editor} />
                <span
                  className="hidden items-center gap-1.5 px-1 text-xs whitespace-nowrap text-muted-foreground @[56rem]/maptools:inline-flex @[32rem]/maptools:@max-[44rem]/maptools:inline-flex"
                  title={t('timeline.circleKeys')}
                >
                  <Crosshair className="size-3.5" />
                  {editor.erase
                    ? t('timeline.eraseHint')
                    : nearest && nearest.distance === 0
                      ? t('timeline.snapped', { point: nearest.name })
                      : t('timeline.brushHint')}
                </span>
                <RadiusControl
                  radius={radius}
                  maximum={maximum}
                  disabled={waiting}
                  adjust={adjustRadius}
                />
              </div>
            </div>
            {!current ? (
              <PendingMap grid={grid} />
            ) : (
              <>
                <button
                  data-testid="map-active"
                  className={cn(
                    controlShapeClasses,
                    'flex w-full min-w-0 items-center justify-between gap-2 bg-muted px-2.5 py-2 text-left focus-visible:outline-ring @[53rem]/replay:hidden',
                  )}
                  onClick={() => setDetails(true)}
                >
                  <strong className="inline-flex shrink-0 items-center gap-1.5 text-xs">
                    <Crosshair className="size-3.5" />
                    {current.strokes
                      ? areaName(current, t)
                      : current.key +
                        ' · ' +
                        t('timeline.circleSize', { size: distanceLabel(current.radius * 2) })}
                  </strong>
                  <span className="inline-flex items-center gap-1.5 text-xs tabular-nums">
                    {t('timeline.units', { count: current.events.length })} ·{' '}
                    <strong className="text-sm">{fmt(current.value)}</strong>
                    <ChevronRight className="size-4" />
                  </span>
                </button>
                {details && (
                  <Dialog
                    open
                    title={t(current.strokes ? 'timeline.brushLoss' : 'timeline.actualLoss')}
                    onClose={() => setDetails(false)}
                  >
                    <div className="grid gap-3 p-4">
                      <CircleSummary area={current} reference={reference} />
                      {losses}
                    </div>
                  </Dialog>
                )}
                <LossMap
                  grid={grid}
                  events={events}
                  all={all}
                  focus={current}
                  hotspots={hotspots}
                  setFocus={setFocus}
                  editor={editor}
                />
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {tracks && events.some((e) => e.track) && <>{t('timeline.tracksNote')} </>}
                  {t('timeline.positionNote', {
                    max: Math.max(...events.map((e) => e.position.ageSeconds)).toFixed(1),
                  })}
                </p>
              </>
            )}
          </Card>
          {!current ? (
            <PendingAreas radius={radius} />
          ) : (
            <div className="grid min-w-0 gap-3.5">
              <Card size="sm" className="min-w-0 gap-2 px-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="inline-flex items-center gap-1.5 font-semibold">
                    <Crosshair className="size-4" />
                    {t('timeline.hotspots')}
                  </h3>
                  {hotspots.length > 5 && (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-xs text-muted-foreground"
                      onClick={() => setExpanded((v) => !v)}
                    >
                      {t(expanded ? 'timeline.collapse' : 'timeline.allAreas', {
                        count: hotspots.length,
                      })}
                    </Button>
                  )}
                </div>
                <p className="text-xs text-muted-foreground">{t('timeline.rawSum', { size })}</p>
                <div className="max-h-60 overflow-auto overscroll-contain">
                  {hotspots.slice(0, expanded ? hotspots.length : 5).map((cell) => (
                    <button
                      key={cell.key}
                      data-testid="map-hotspot"
                      data-cell={cell.key}
                      onClick={() => setFocus(cell.center)}
                      aria-pressed={
                        !current.strokes &&
                        cell.center.x === current.center.x &&
                        cell.center.z === current.center.z
                      }
                      className={cn(
                        controlShapeClasses,
                        'grid w-full grid-cols-[2rem_minmax(0,1fr)_3.8rem] items-center gap-2 px-2 py-2 text-sm hover:bg-foreground/[.04] focus-visible:outline-ring aria-pressed:bg-foreground/[.09] aria-pressed:ring-1 aria-pressed:ring-foreground/25 aria-pressed:ring-inset',
                      )}
                    >
                      <span className="text-left font-mono text-xs font-semibold">{cell.key}</span>
                      <span className="flex h-2 overflow-hidden rounded-full bg-muted">
                        {[cell.alpha, cell.bravo].map((n, i) => (
                          <span
                            key={i}
                            className={teamBackground(i)}
                            style={{
                              width: (100 * n) / Math.max(hotspots[0]!.value, 1) + '%',
                            }}
                          />
                        ))}
                      </span>
                      <span className="text-right font-semibold tabular-nums">
                        {fmt(cell.value)}
                      </span>
                    </button>
                  ))}
                </div>
              </Card>
              <Card
                size="sm"
                className="order-first hidden min-w-0 gap-3 px-4 @[53rem]/replay:flex"
              >
                <CircleSummary area={current} reference={reference} />
                {!details && <div className={circleListClass}>{losses}</div>}
              </Card>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
