import { cn } from '@/lib/utils';
import {
  segmentedControlClasses,
  controlShapeClasses,
  glassTooltipSurfaceClasses,
} from '@/lib/surfaces';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Compass,
  ChevronRight,
  Map,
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
import { ReplayMap, mapFrameClass } from './ReplayMap';
import { LossTimes } from './LossTimes';
import { LossList } from './LossList';
import {
  battlefieldGrid,
  cellsFor,
  density,
  located,
  paintDensity,
  ramp,
  type Grid,
  type LocatedDeath,
} from './density';
import { heatContrast, legendValue } from './scales';
import { clamp, fmt, ink, matchesFilter, within } from './model';
import { ReplayFilters, NoResults, TeamDot, useTimeline, useWidth } from './presentation';

function LossMap({
  grid,
  events,
  all,
  focus,
  setFocus,
  showPins,
  objectives,
  tracks,
}: {
  grid: Grid;
  events: LocatedDeath[];
  all: LocatedDeath[];
  focus: string;
  setFocus: (key: string) => void;
  showPins: boolean;
  objectives: boolean;
  tracks: boolean;
}) {
  const { t, selected, scale, prefs, mapScope } = useTimeline();
  const [preference, setPreference] = prefs.mapDomain;
  const [heatOn] = prefs.mapHeat;
  const scoped = events.length < all.length;
  const local = scoped && (preference ? preference === 'selection' : !!mapScope);
  const { ref, width: screenWidth } = useWidth(520);
  const canvas = useRef<HTMLCanvasElement>(null);
  const heat = useMemo(() => density(grid, events), [grid, events]);
  const matchPeak = useMemo(() => (scoped ? density(grid, all).peak : 0), [grid, all, scoped]);
  const ceiling = !scoped || local ? heat.peak : matchPeak;
  const { columns, rows, project } = grid;
  const [hover, setHover] = useState('');
  const cells = useMemo(() => cellsFor(grid, events), [grid, events]);
  const active = cells.find((c) => c.key === focus) ?? cells[0]!;
  const hint = cells.find((c) => c.key === hover);
  useEffect(() => {
    const context = canvas.current?.getContext('2d');
    if (!context) return;
    if (heatOn) paintDensity(context, heat, ceiling, scale);
    else context.clearRect(0, 0, heat.width, heat.height);
    if (!tracks) return;
    const factor = heat.width / grid.columns;
    for (const e of events) {
      const points = e.track;
      if (!points) continue;
      const highlighted = e.victimId === selected;
      context.beginPath();
      for (let i = 0; i + 2 < points.length; i += 3) {
        const x = points[i + 1]!,
          z = points[i + 2]!,
          pos = grid.project({ x, z });
        const jump =
          i === 0 ||
          points[i]! - points[i - 3]! > 20 ||
          Math.hypot(x - points[i - 2]!, z - points[i - 1]!) > 145;
        if (jump) context.moveTo(pos.x * factor, pos.y * factor);
        else context.lineTo(pos.x * factor, pos.y * factor);
      }
      context.lineWidth = highlighted ? 1.8 : 0.55;
      context.strokeStyle = highlighted ? '#ffffff' : 'rgba(206,230,255,0.21)';
      context.stroke();
    }
  }, [heat, ceiling, events, tracks, grid, selected, scale, heatOn]);
  const size = 48,
    width = columns * size,
    height = rows * size;
  const sizeRatio = clamp(width / screenWidth, 1, 1.85);
  const labels = Array.from({ length: columns }, (_, i) => String.fromCharCode(65 + i));
  return (
    <div
      className="mx-auto grid w-full gap-3"
      style={{ maxWidth: `max(290px, ${Math.round((61 * columns) / rows)}vh)` }}
    >
      {scoped && (
        <div
          className={cn(segmentedControlClasses, 'inline-flex w-fit')}
          role="group"
          aria-label={t('timeline.scaleRange')}
        >
          {(['match', 'selection'] as const).map((domain) => {
            const active = local === (domain === 'selection');
            return (
              <Button
                key={domain}
                size="sm"
                className="text-xs"
                variant={active ? 'secondary' : 'ghost'}
                aria-pressed={active}
                data-testid={'domain-' + domain}
                onClick={() => setPreference(domain)}
              >
                {t(domain === 'selection' ? 'timeline.localScale' : 'timeline.matchScale')}
              </Button>
            );
          })}
        </div>
      )}
      <div
        ref={ref}
        className={mapFrameClass}
        style={{ aspectRatio: columns + '/' + rows }}
        data-testid="loss-map"
        data-scale={scale}
        data-domain={local ? 'selection' : 'match'}
        data-peak={Math.round(ceiling)}
      >
        <ReplayMap grid={grid} />
        <canvas
          className="absolute inset-0 h-full w-full"
          aria-hidden
          ref={canvas}
          width={heat.width}
          height={heat.height}
        />
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="absolute inset-0 h-full w-full text-[12px] tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
          tabIndex={0}
          role="slider"
          aria-label={t('timeline.mapTitle')}
          aria-valuemin={1}
          aria-valuemax={cells.length}
          aria-valuenow={cells.indexOf(active) + 1}
          aria-valuetext={active.key + ' · ' + fmt(active.value)}
          onKeyDown={(e) => {
            if (e.key === 'Home' || e.key === 'End') {
              e.preventDefault();
              setFocus(cells[e.key === 'Home' ? 0 : cells.length - 1]!.key);
              return;
            }
            const direction = (
              {
                ArrowRight: [1, 0],
                ArrowLeft: [-1, 0],
                ArrowUp: [0, -1],
                ArrowDown: [0, 1],
              } as const
            )[e.key];
            if (!direction) return;
            e.preventDefault();
            const [dx, dy] = direction;
            const next = cells
              .map((c) => {
                const x = c.col - active.col,
                  y = c.row - active.row;
                const advance = x * dx + y * dy,
                  cross = Math.abs(x * dy - y * dx);
                return { cell: c, advance, cost: advance + cross * 3 };
              })
              .filter((item) => item.advance > 0)
              .sort((a, b) => a.cost - b.cost)[0];
            if (next) setFocus(next.cell.key);
          }}
        >
          <defs>
            <pattern id="replay-grid" width={size} height={size} patternUnits="userSpaceOnUse">
              <path d={`M${size},0H0V${size}`} fill="none" stroke="#deefff" opacity=".21" />
              <path d="M0 5V0H5" stroke="#deefff" opacity=".4" fill="none" />
            </pattern>
          </defs>
          <rect width={width} height={height} fill="url(#replay-grid)" />
          {grid.scene && (
            <rect
              x={project({ x: 0, z: 0 }).x * size}
              y={project({ x: 0, z: grid.scene.height }).y * size}
              width={(size * grid.scene.width) / grid.step}
              height={(size * grid.scene.height) / grid.step}
              stroke="#e8f1ff"
              fill="none"
              opacity=".35"
              strokeDasharray="8 5"
            />
          )}
          <g
            style={{ paintOrder: 'stroke', stroke: '#0d192d', strokeWidth: 2.1 }}
            fill="#f2f6fd"
            opacity=".92"
            textAnchor="middle"
            fontSize={10 * sizeRatio}
            className="font-mono"
          >
            {labels.map((label, i) => (
              <text key={label} x={(i + 0.5) * size} y={16}>
                {label}
              </text>
            ))}
            {Array.from({ length: rows }, (_, i) => (
              <text key={i} x={12} y={(i + 0.5) * size + 4}>
                {i + 1}
              </text>
            ))}
          </g>
          <g
            transform={`translate(${width - 24 * sizeRatio} ${34 * sizeRatio}) scale(${sizeRatio})`}
            opacity=".92"
          >
            <path d="M0 -10L6 6 0 3 -6 6Z" fill="#d5e6f6" />
            <text textAnchor="middle" y="18" fill="#d5e6f6" fontSize="10">
              +Z
            </text>
          </g>
          {showPins &&
            events.map((e) => {
              const { x, y } = project(e.position);
              return (
                <circle
                  key={e.victimId}
                  cx={size * x}
                  cy={size * y}
                  r={1.4 + Math.sqrt(e.victim.cost) / 10}
                  stroke="#122439"
                  strokeWidth=".8"
                  fill={e.victim.team === 0 ? '#a2dbff' : '#ffd4ab'}
                  opacity=".85"
                />
              );
            })}
          {objectives &&
            grid.objectives.map((o) => {
              const { x, y } = project(o);
              return (
                <g
                  key={o.name}
                  transform={`translate(${x * size} ${y * size}) scale(${sizeRatio})`}
                >
                  <rect
                    x="-8"
                    y="-8"
                    width="16"
                    height="16"
                    rx="3"
                    transform="rotate(45)"
                    fill="#101d2e"
                    opacity=".87"
                    stroke="#eaf1fc"
                    strokeWidth="1.1"
                  />
                  <text textAnchor="middle" y="3.5" fontSize="10" fontWeight="700" fill="#f4f7fd">
                    {o.name}
                  </text>
                </g>
              );
            })}
          {events
            .filter((e) => e.victimId === selected && grid.cell(e.position) === active.key)
            .map((e) => {
              const { x, y } = project(e.position);
              return (
                <circle
                  key={e.victimId}
                  cx={size * x}
                  cy={size * y}
                  r={7}
                  fill="none"
                  stroke="#fff"
                  strokeWidth="2"
                />
              );
            })}
          {cells.map((cell) => (
            <rect
              key={cell.key}
              data-testid="map-cell"
              data-cell={cell.key}
              className="cursor-pointer"
              x={cell.col * size + 1}
              y={cell.row * size + 1}
              width={size - 2}
              height={size - 2}
              rx={4}
              fill={hover === cell.key ? '#ffffff18' : 'transparent'}
              stroke={focus === cell.key ? '#fff' : hover === cell.key ? '#ffffff90' : 'none'}
              strokeWidth="2"
              onClick={() => {
                setHover('');
                setFocus(cell.key);
              }}
              onPointerMove={(event) => {
                if (event.pointerType === 'mouse' && screenWidth >= 440 && event.buttons === 0)
                  setHover(cell.key);
              }}
              onPointerLeave={() => setHover('')}
            />
          ))}
        </svg>
        {hint && (
          <div
            data-testid="map-hover"
            className={cn(
              glassTooltipSurfaceClasses,
              'pointer-events-none absolute inline-flex items-center gap-2 bg-popover px-3 py-1.5 text-xs font-medium text-popover-foreground shadow-lg',
            )}
            style={{
              left: clamp(((hint.col + 0.5) / columns) * 100, 24, 76) + '%',
              top: ((hint.row + (hint.row > 1 ? 0 : 1)) / rows) * 100 + '%',
              transform: hint.row > 1 ? 'translate(-50%,-110%)' : 'translate(-50%,10%)',
            }}
          >
            <strong>{hint.key}</strong>· {fmt(hint.value)} ·{' '}
            {t('timeline.units', { count: hint.events.length })}
          </div>
        )}
      </div>
      <div
        className="flex flex-wrap items-start justify-between gap-2 text-xs text-muted-foreground"
        aria-hidden={!heatOn}
        style={{ visibility: heatOn ? 'visible' : 'hidden' }}
      >
        <span>
          {t(local ? 'timeline.localPeak' : 'timeline.smoothScale')} · {t('timeline.' + scale)}
        </span>
        <div
          className="relative mt-0.5 h-8 min-w-50 flex-1 max-w-72"
          aria-label={t(local ? 'timeline.localScale' : 'timeline.fullScale')}
        >
          <div
            className="h-2 w-full rounded-full"
            style={{ background: `linear-gradient(90deg,${ramp.join(',')})` }}
          />
          {[0, 0.33, 0.66, 1].map((fraction) => (
            <span
              key={fraction}
              className="absolute top-3 font-mono text-[11px] tabular-nums"
              style={{ left: 100 * fraction + '%', transform: `translateX(${-100 * fraction}%)` }}
            >
              {fmt(Math.round(legendValue(fraction, ceiling, scale, heatContrast)))}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

function PendingMap({ grid }: { grid: Grid }) {
  return (
    <>
      <div
        className={cn(
          controlShapeClasses,
          'flex h-9 items-center justify-between bg-muted px-2.5 @[53rem]/replay:hidden',
        )}
      >
        <Skeleton className="h-4 w-10" />
        <Skeleton className="h-4 w-28" />
      </div>
      <div
        className={cn(mapFrameClass, 'mx-auto w-full')}
        style={{
          aspectRatio: grid.columns + '/' + grid.rows,
          maxWidth: `max(290px, ${Math.round((61 * grid.columns) / grid.rows)}vh)`,
        }}
      >
        <ReplayMap grid={grid} />
      </div>
    </>
  );
}

function PendingAreas() {
  const { t } = useTimeline();
  return (
    <div className="grid min-w-0 gap-3.5">
      <Card size="sm" className="min-w-0 gap-2 px-4" aria-busy>
        <h3 className="inline-flex h-8 items-center gap-1.5 font-semibold">
          <Crosshair className="size-4" />
          {t('timeline.hotspots')}
        </h3>
        <p className="text-xs text-muted-foreground">{t('timeline.rawSum')}</p>
        <div>
          {[85, 73, 65, 59, 44].map((w) => (
            <div
              key={w}
              className="grid h-9 grid-cols-[2rem_minmax(0,1fr)_3.8rem] items-center gap-2 px-2"
            >
              <Skeleton className="h-3 w-5" />
              <Skeleton className="h-2" style={{ width: w + '%' }} />
              <Skeleton className="h-3 w-10 justify-self-end" />
            </div>
          ))}
        </div>
      </Card>
      <Card size="sm" className="gap-2 px-4" aria-busy>
        <h3 className="font-semibold">{t('timeline.actualLoss')}</h3>
        {[1, 2, 3, 4].map((n) => (
          <div className="flex h-12 items-center justify-between gap-3" key={n}>
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-4 w-10" />
          </div>
        ))}
      </Card>
    </div>
  );
}

export function Battlefield({ pending, onRetry }: { pending: boolean; onRetry?: () => void }) {
  const {
    data,
    index,
    filter,
    range,
    selected,
    setSelected,
    t,
    openUnit,
    mapScope,
    setView,
    setRange,
  } = useTimeline();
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
  const cells = useMemo(() => cellsFor(grid, events), [grid, events]);
  const { prefs } = useTimeline();
  const [scopedArea, setScopedArea] = useState('');
  const [area, setArea] = mapScope ? ([scopedArea, setScopedArea] as const) : prefs.area;
  const [tracks, setTracks] = prefs.tracks;
  const [details, setDetails] = useState(false);
  const [showPins, setShowPins] = prefs.mapPins;
  const [heatOn, setHeatOn] = prefs.mapHeat;
  const [mode, setMode] = prefs.mapMode;
  const waiting = !all.length && pending && data.streamStatus === 'deferred';
  const byTime =
    mode === 'time' || (!waiting && (!all.length || (!events.length && !!filtered.length)));
  const [objectives, setObjectives] = prefs.objectives;
  const [expanded, setExpanded] = prefs.mapExpanded;
  const current =
    cells.find((c) => c.key === area) ??
    cells.find((c) => c.events.some((e) => e.victimId === selected)) ??
    cells[0];
  const setFocus = (key: string) => {
    setArea(key);
    setSelected(null);
  };
  const reference = (cell: (typeof cells)[number]) => {
    const nearest = grid.objectives
      .map((point) => {
        const at = grid.project(point);
        return {
          name: point.name,
          distance: Math.hypot(at.x - cell.col - 0.5, at.y - cell.row - 0.5),
        };
      })
      .sort((a, b) => a.distance - b.distance)[0];
    return nearest && nearest.distance <= 1.25 ? nearest.name : null;
  };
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
  const losses = current && (
    <LossList
      key={current.key}
      events={current.events}
      onSelect={(u) => {
        setDetails(false);
        openUnit(u);
      }}
    />
  );
  return (
    <div className="grid min-w-0 gap-3">
      {context}
      <ReplayFilters
        count={byTime || waiting ? filtered.length : events.length}
        compactAction={
          all.length > 0 && events.length > 0 && !waiting ? (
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
                showPins && t('timeline.pins'),
                !tracks && t('timeline.tracksOff'),
                !objectives && t('timeline.objectivesOff'),
              ]
        }
        onClear={() => {
          setShowPins(false);
          setHeatOn(true);
          setTracks(true);
          setObjectives(true);
        }}
      >
        {(waiting || all.length > 0) && (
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
          missing={!all.length && !waiting}
          pending={pending}
          onRetry={onRetry}
        />
      ) : !current && !waiting ? (
        <NoResults message={t('timeline.noLocated')} />
      ) : (
        <div className="grid min-w-0 items-start gap-3.5 @[53rem]/replay:grid-cols-[minmax(0,1fr)_minmax(18rem,31%)]">
          <Card className="min-w-0 gap-3 px-5 py-4 @max-[34rem]/replay:px-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="inline-flex flex-wrap items-center gap-2 text-base font-semibold">
                <Compass className="size-4" />
                {data.mapName}
                <span className="text-xs font-normal text-muted-foreground">
                  {data.streamOrigin === 'download'
                    ? t('timeline.downloaded')
                    : t('timeline.mapTitle')}
                </span>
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
            <div className="flex flex-wrap gap-1.5 [&_button]:h-7 [&_button]:px-2 [&_button]:text-xs">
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
            {!current ? (
              <PendingMap grid={grid} />
            ) : (
              <>
                {' '}
                <button
                  data-testid="map-active"
                  className={cn(
                    controlShapeClasses,
                    'flex w-full min-w-0 items-center justify-between gap-2 bg-muted px-2.5 py-2 text-left focus-visible:outline-ring @[53rem]/replay:hidden',
                  )}
                  onClick={() => setDetails(true)}
                >
                  <strong className="text-sm">
                    {current.key}
                    {reference(current) &&
                      ' · ' + t('timeline.near', { point: reference(current)! })}
                  </strong>
                  <span className="inline-flex items-center gap-1.5 text-xs tabular-nums">
                    {t('timeline.units', { count: current.events.length })} ·{' '}
                    {t('timeline.actualLoss')} {fmt(current.value)}{' '}
                    <ChevronRight className="size-4" />
                  </span>
                </button>
                {details && (
                  <Dialog
                    open
                    title={current.key + ' · ' + t('timeline.loss') + ' ' + fmt(current.value)}
                    onClose={() => setDetails(false)}
                  >
                    {losses}
                  </Dialog>
                )}
                <LossMap
                  tracks={tracks}
                  grid={grid}
                  events={events}
                  all={all}
                  focus={current.key}
                  setFocus={setFocus}
                  showPins={showPins}
                  objectives={objectives}
                />
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {tracks && events.some((e) => e.track) && <>{t('timeline.tracksNote')} </>}
                  {t('timeline.positionNote', {
                    max: Math.max(...events.map((e) => e.position.ageSeconds)).toFixed(1),
                    step: grid.step,
                  })}
                </p>
              </>
            )}
          </Card>
          {!current ? (
            <PendingAreas />
          ) : (
            <div className="grid min-w-0 gap-3.5">
              <Card size="sm" className="min-w-0 gap-2 px-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="inline-flex items-center gap-1.5 font-semibold">
                    <Crosshair className="size-4" />
                    {t('timeline.hotspots')}
                  </h3>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-xs text-muted-foreground"
                    onClick={() => setExpanded((v) => !v)}
                  >
                    {t(expanded ? 'timeline.collapse' : 'timeline.allAreas', {
                      count: cells.length,
                    })}
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">{t('timeline.rawSum')}</p>
                <div className="max-h-60 overflow-auto overscroll-contain">
                  {cells.slice(0, expanded ? cells.length : 5).map((cell) => (
                    <button
                      key={cell.key}
                      onClick={() => setFocus(cell.key)}
                      aria-pressed={cell.key === current.key}
                      className={cn(
                        controlShapeClasses,
                        'grid w-full grid-cols-[2rem_minmax(0,1fr)_3.8rem] items-center gap-2 px-2 py-2 text-sm hover:bg-foreground/[.04] focus-visible:outline-ring aria-pressed:bg-foreground/[.09] aria-pressed:ring-1 aria-pressed:ring-foreground/25 aria-pressed:ring-inset',
                      )}
                    >
                      <span className="text-left font-mono text-xs font-semibold">{cell.key}</span>
                      <span className="flex h-2 overflow-hidden rounded-sm bg-muted">
                        {[cell.alpha, cell.bravo].map((n, i) => (
                          <span
                            key={i}
                            style={{
                              width: (100 * n) / Math.max(cells[0]!.value, 1) + '%',
                              background: ink(i),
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
              <Card size="sm" className="min-w-0 gap-2.5 px-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-base font-semibold">
                    {current.key}
                    {reference(current) &&
                      ' · ' + t('timeline.near', { point: reference(current)! })}{' '}
                    · {t('timeline.units', { count: current.events.length })}
                  </h3>
                  <span className="text-xs text-muted-foreground">
                    {t('timeline.actualLoss')}{' '}
                    <strong className="text-lg text-foreground tabular-nums">
                      {fmt(current.value)}
                    </strong>
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
                  <span className="inline-flex items-center gap-1.5">
                    <TeamDot team={0} />
                    Alpha {fmt(current.alpha)}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <TeamDot team={1} />
                    Bravo {fmt(current.bravo)}
                  </span>
                </div>
                {!details && losses}
              </Card>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
