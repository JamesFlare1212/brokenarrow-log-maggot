import { useTeamColors } from '@/lib/team-colors';
import { cn } from '@/lib/utils';
import {
  segmentedControlClasses,
  controlShapeClasses,
  glassTooltipSurfaceClasses,
} from '@/lib/surfaces';
import { memo, useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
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
import { ReplayMap, mapFrameClass } from './ReplayMap';
import { BrushOutline, mapScale, snapObjective, useMapPointer } from './MapBrush';
import { BrushHelp, BrushTools, useBrushEditor, type BrushEditor } from './MapTools';
import { LossTimes } from './LossTimes';
import { LossList } from './LossList';
import {
  battlefieldGrid,
  circleLosses,
  lossHotspots,
  defaultLossRadius,
  radiusStep,
  selectionLosses,
  type LossArea,
  paintSelection,
  type MapPoint,
  density,
  located,
  paintDensity,
  paintTracks,
  ramp,
  type Grid,
  type LocatedDeath,
} from './density';
import { heatContrast, legendValue } from './scales';
import { clamp, fmt, matchesFilter, within, type Unit } from './model';
import { ReplayFilters, NoResults, TeamDot, useTimeline, useWidth } from './presentation';

const distanceLabel = (meters: number) => (meters < 1000 ? meters + ' m' : meters / 1000 + ' km');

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

const LossMarkers = memo(function LossMarkers({
  grid,
  events,
}: {
  grid: Grid;
  events: LocatedDeath[];
}) {
  const { localTeam } = useTeamColors();
  return (
    <g
      data-testid="loss-markers"
      pointerEvents="none"
      aria-hidden
      stroke="#122439"
      strokeWidth=".8"
    >
      {events.map((e) => {
        const { x, y } = grid.project(e.position);
        return (
          <circle
            key={e.victimId}
            cx={mapScale * x}
            cy={mapScale * y}
            r={1.4 + Math.sqrt(e.victim.cost) / 10}
            fill={e.victim.team === localTeam ? '#a2dbff' : '#ffacae'}
            opacity=".85"
          />
        );
      })}
    </g>
  );
});

function SelectionRing({
  grid,
  area,
  preview = false,
  erase = false,
}: {
  grid: Grid;
  area: LossArea;
  preview?: boolean;
  erase?: boolean;
}) {
  const { x, y } = grid.project(area.center);
  const r = (mapScale * area.radius) / grid.step;
  return (
    <g
      transform={`translate(${x * mapScale} ${y * mapScale})`}
      pointerEvents="none"
      aria-hidden
      fill="none"
      strokeLinejoin="round"
      data-testid={preview ? 'map-preview-ring' : 'map-selection'}
      data-x={area.center.x}
      data-z={area.center.z}
      data-radius={area.radius}
      data-count={area.events.length}
      data-value={area.value}
    >
      <circle
        r={r}
        stroke="#09111e"
        strokeOpacity={preview ? 0.55 : 0.8}
        strokeWidth={preview ? 2.5 : 3.5}
        strokeDasharray={preview ? '4 3' : undefined}
        vectorEffect="non-scaling-stroke"
      />
      <circle
        r={r}
        data-testid={preview ? undefined : 'map-radius'}
        stroke={erase ? '#ff9588' : '#fff'}
        strokeWidth={preview ? 1.25 : 1.75}
        strokeDasharray={preview ? '4 3' : undefined}
        fill={erase ? '#ff53432b' : preview ? '#ffffff0d' : '#ffffff16'}
        vectorEffect="non-scaling-stroke"
      />
      {erase && <path d="M-4 0h8" stroke="#ffc1b8" strokeWidth="2" strokeLinecap="round" />}
      {!preview && r > 10 && (
        <>
          <circle r={3.1} stroke="#081423" fill="#fff" strokeWidth={1.4} />
          {[0, 90, 180, 270].map((turn) => (
            <path
              key={turn}
              transform={'rotate(' + turn + ')'}
              d={`M0 ${-r - 3}v6`}
              stroke="white"
              strokeLinecap="round"
              strokeWidth={1.6}
              vectorEffect="non-scaling-stroke"
            />
          ))}
        </>
      )}
    </g>
  );
}

function LossMap({
  grid,
  events,
  all,
  focus,
  hotspots,
  setFocus,
  editor,
  showPins,
  objectives,
  tracks,
}: {
  grid: Grid;
  events: LocatedDeath[];
  all: LocatedDeath[];
  focus: LossArea;
  hotspots: LossArea[];
  setFocus: (point: MapPoint) => void;
  editor: BrushEditor;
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
  const [hover, setHover] = useState<MapPoint | null>(null);
  const [cursor, setCursor] = useState<MapPoint | null>(null);
  const [radius] = prefs.mapRadius;
  const { erase, adjustRadius, base, commit } = editor;
  const center = project(cursor ?? focus.center);
  const hintPoint =
    hover && objectives && !editor.shift
      ? snapObjective(grid, hover, screenWidth)
      : (hover ?? cursor);
  const hint = hintPoint
    ? circleLosses(grid, erase ? focus.events : events, hintPoint, radius)
    : null;
  const preview = hover && hintPoint && project(hintPoint);
  const pointer = useMapPointer({
    grid,
    base: base!,
    radius,
    eraser: editor.eraser,
    objectives,
    commit,
    setDraft: editor.setDraft,
    setHover(point) {
      setCursor(null);
      setHover(point);
    },
  });
  const resize = useEffectEvent(adjustRadius);
  useEffect(() => {
    const frame = ref.current;
    if (!frame) return;
    let accumulated = 0;
    let previous = 0;
    const wheel = (event: WheelEvent) => {
      if (
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        Math.abs(event.deltaY) <= Math.abs(event.deltaX)
      )
        return;
      event.preventDefault();
      const delta = event.deltaY;
      const first = !previous || event.timeStamp - previous > 160 || accumulated * delta < 0;
      previous = event.timeStamp;
      if (!first && event.deltaMode === 0 && Math.abs(delta) < 40) {
        accumulated += delta;
        if (Math.abs(accumulated) < 60) return;
      }
      accumulated = Math.sign(delta);
      resize(-Math.sign(delta) * radiusStep);
    };
    frame.addEventListener('wheel', wheel, { passive: false });
    return () => frame.removeEventListener('wheel', wheel);
  }, [ref]);
  useEffect(() => {
    const context = canvas.current?.getContext('2d');
    if (!context) return;
    if (heatOn) paintDensity(context, heat, ceiling, scale);
    else context.clearRect(0, 0, heat.width, heat.height);
    if (tracks) paintTracks(context, grid, events, selected, scale);
  }, [heat, ceiling, events, tracks, grid, selected, scale, heatOn]);
  const size = mapScale,
    width = columns * size,
    height = rows * size;
  const diameter = (2 * mapScale * radius) / grid.step;
  const tipOffset = Math.min(
    (screenWidth * diameter) / (2 * width) + 10,
    (screenWidth * height) / (2 * width) - 40,
  );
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
          ref={editor.surface}
          viewBox={`0 0 ${width} ${height}`}
          className="absolute inset-0 h-full w-full cursor-crosshair touch-none text-[12px] tabular-nums outline-none select-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
          tabIndex={0}
          role="slider"
          aria-label={t('timeline.mapTitle')}
          aria-description={t('timeline.circleKeys')}
          aria-valuemin={1}
          aria-valuemax={columns * rows}
          aria-valuenow={
            clamp(Math.floor(center.y), 0, rows - 1) * columns +
            clamp(Math.floor(center.x), 0, columns - 1) +
            1
          }
          aria-valuetext={
            (cursor ? grid.cell(cursor) : areaName(focus, t)) +
            ' · ' +
            t(focus.strokes ? 'timeline.brushSize' : 'timeline.circleSize', {
              size: distanceLabel(focus.radius * 2),
            }) +
            ' · ' +
            t('timeline.units', { count: focus.events.length }) +
            ' · ' +
            fmt(focus.value)
          }
          {...pointer.handlers}
          onKeyDown={(e) => {
            if (pointer.drag.current) {
              e.preventDefault();
              e.stopPropagation();
              if (e.key === 'Escape') pointer.cancel();
              return;
            }
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              if (!e.repeat) {
                commit(
                  paintSelection(base!, {
                    points: [hintPoint ?? focus.center],
                    radius,
                    erase: erase || e.altKey,
                  }),
                );
              }
              return;
            }
            if (e.ctrlKey || e.metaKey || e.altKey) return;
            if (e.key === '+' || e.key === '=' || e.key === '-') {
              e.preventDefault();
              setHover(null);
              adjustRadius(e.key === '-' ? -radiusStep : radiusStep);
              return;
            }
            if (e.key === 'Home' || e.key === 'End') {
              e.preventDefault();
              setHover(null);
              setCursor(null);
              setFocus(hotspots[e.key === 'Home' ? 0 : hotspots.length - 1]!.center);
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
            setHover(null);
            const step = (e.shiftKey ? 25 : 100) / grid.step;
            const point = grid.unproject(
              center.x + direction[0] * step,
              center.y + direction[1] * step,
            );
            if (focus.strokes || erase || cursor) setCursor(point);
            else setFocus(point);
          }}
        >
          <defs>
            <pattern id="replay-grid" width={size} height={size} patternUnits="userSpaceOnUse">
              <path d={`M${size},0H0V${size}`} fill="none" stroke="#deefff" opacity=".13" />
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
            paintOrder="stroke"
            stroke="#0d192d"
            strokeWidth={2.1}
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
          {showPins && <LossMarkers grid={grid} events={events} />}
          {focus.strokes ? (
            <BrushOutline grid={grid} area={focus} ratio={width / screenWidth} />
          ) : (
            <SelectionRing grid={grid} area={focus} />
          )}
          {hint && <SelectionRing grid={grid} area={hint} preview erase={erase} />}
          {editor.draft && erase && <SelectionRing grid={grid} area={focus} preview erase />}
          {objectives &&
            grid.objectives.map((o) => {
              const { x, y } = project(o);
              const snapped =
                (!focus.strokes && focus.center.x === o.x && focus.center.z === o.z) ||
                (hint?.center.x === o.x && hint.center.z === o.z);
              const compact = snapped && diameter / 2 < sizeRatio * 13;
              return (
                <g
                  key={o.name}
                  data-objective={o.name}
                  transform={`translate(${x * size} ${y * size}) scale(${sizeRatio})`}
                >
                  {!compact && (
                    <rect
                      x="-8"
                      y="-8"
                      width="16"
                      height="16"
                      rx="3"
                      transform="rotate(45)"
                      fill={snapped ? '#fff' : '#101d2e'}
                      opacity={snapped ? 1 : 0.87}
                      stroke={snapped ? '#09111e' : '#eaf1fc'}
                      strokeWidth="1.1"
                    />
                  )}
                  <text
                    textAnchor="middle"
                    x={compact ? diameter / (2 * sizeRatio) + 9 : 0}
                    y="3.5"
                    fontSize="10"
                    fontWeight="700"
                    stroke={compact ? '#09111e' : 'none'}
                    strokeWidth="2.5"
                    paintOrder="stroke"
                    fill={snapped && !compact ? '#101d2e' : '#f4f7fd'}
                  >
                    {o.name}
                  </text>
                </g>
              );
            })}
          <g
            aria-hidden
            pointerEvents="none"
            transform={`translate(${36 * sizeRatio} ${height - 15 * sizeRatio})`}
            fill="#fff"
            stroke="#09111e"
            paintOrder="stroke"
            strokeWidth={2.5}
          >
            <path
              data-testid="map-scale-bar"
              d={`M0 -5V1H${diameter}V-5 M${diameter / 2} 1V-3`}
              fill="none"
              stroke="#fff"
              strokeWidth="1.6"
              vectorEffect="non-scaling-stroke"
              className="drop-shadow-[0_1px_1px_#09111e]"
            />
            <text
              data-testid="map-scale-label"
              x={Math.max(diameter / 2, 7 * sizeRatio)}
              y={-8 * sizeRatio}
              textAnchor="middle"
              fontSize={11 * sizeRatio}
              fontWeight="600"
              strokeWidth={2.5 * sizeRatio}
            >
              {distanceLabel(2 * radius)}
            </text>
          </g>
          {focus.events
            .filter((e) => e.victimId === selected)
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
        </svg>
        {hint && preview && screenWidth >= 360 && (
          <div
            data-testid="map-hover"
            className={cn(
              glassTooltipSurfaceClasses,
              'pointer-events-none absolute inline-flex items-center gap-2 bg-popover px-3 py-1.5 text-xs font-medium text-popover-foreground shadow-lg',
            )}
            style={{
              left: clamp((preview.x / columns) * 100, 24, 76) + '%',
              top: (preview.y / rows) * 100 + '%',
              transform:
                preview.y > rows / 2
                  ? 'translate(-50%,calc(-100% - ' + tipOffset + 'px))'
                  : 'translate(-50%,' + tipOffset + 'px)',
            }}
          >
            <strong>{erase ? t('timeline.mapErase') : hint.key}</strong>· {fmt(hint.value)} ·{' '}
            {t('timeline.units', { count: hint.events.length })}
          </div>
        )}
      </div>
      <div
        className="flex flex-wrap items-start justify-between gap-2 text-xs text-muted-foreground aria-hidden:invisible"
        aria-hidden={!heatOn}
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

function areaName(area: LossArea, t: ReturnType<typeof useTimeline>['t']) {
  if (!area.strokes) return area.key;
  if (area.strokes.length) return t('timeline.brushed');
  return t(area.full ? 'timeline.mapFull' : 'timeline.mapEmpty');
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
          <TeamDot team={0} /> Alpha {fmt(area.alpha)}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <TeamDot team={1} /> Bravo {fmt(area.bravo)}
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
  const byTime =
    mode === 'time' || (!waiting && (!all.length || (!events.length && !!filtered.length)));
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
                  tracks={tracks}
                  grid={grid}
                  events={events}
                  all={all}
                  focus={current}
                  hotspots={hotspots}
                  setFocus={setFocus}
                  editor={editor}
                  showPins={showPins}
                  objectives={objectives}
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
