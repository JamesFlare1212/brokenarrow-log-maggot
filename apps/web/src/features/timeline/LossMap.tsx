import { useTeamColors } from '@/lib/team-colors';
import { cn } from '@/lib/utils';
import {
  segmentedControlClasses,
  controlShapeClasses,
  glassTooltipSurfaceClasses,
} from '@/lib/surfaces';
import { memo, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { ReplayMap, mapFrameClass } from './ReplayMap';
import { BrushOutline, mapScale, snapObjective, useMapPointer } from './MapBrush';
import type { BrushEditor } from './MapTools';
import {
  circleLosses,
  radiusStep,
  type LossArea,
  paintSelection,
  type MapPoint,
  density,
  paintDensity,
  paintTracks,
  ramp,
  type Grid,
  type LocatedDeath,
} from './density';
import { heatContrast, legendValue } from './scales';
import { clamp, fmt } from './model';
import { useTimeline, useWidth } from './presentation';

export const distanceLabel = (meters: number) =>
  meters < 1000 ? meters + ' m' : meters / 1000 + ' km';

const mapMaxWidth = ({ columns, rows }: Grid) =>
  `max(290px, ${Math.round((61 * columns) / rows)}vh)`;

export function areaName(area: LossArea, t: ReturnType<typeof useTimeline>['t']) {
  if (!area.strokes) return area.key;
  if (area.strokes.length) return t('timeline.brushed');
  return t(area.full ? 'timeline.mapFull' : 'timeline.mapEmpty');
}

const LossMarkers = memo(function LossMarkers({
  grid,
  events,
}: {
  grid: Grid;
  events: LocatedDeath[];
}) {
  const { blueTeam } = useTeamColors();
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
            fill={e.victim.team === blueTeam ? '#a2dbff' : '#ffacae'}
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

export function LossMap({
  grid,
  events,
  all,
  focus,
  hotspots,
  setFocus,
  editor,
}: {
  grid: Grid;
  events: LocatedDeath[];
  all: LocatedDeath[];
  focus: LossArea;
  hotspots: LossArea[];
  setFocus: (point: MapPoint) => void;
  editor: BrushEditor;
}) {
  const { t, selected, scale, prefs, mapScope } = useTimeline();
  const [preference, setPreference] = prefs.mapDomain;
  const [heatOn] = prefs.mapHeat;
  const [showPins] = prefs.mapPins;
  const [tracks] = prefs.tracks;
  const [objectives] = prefs.objectives;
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
    <div className="mx-auto grid w-full gap-3" style={{ maxWidth: mapMaxWidth(grid) }}>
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

export function PendingMap({ grid }: { grid: Grid }) {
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
          maxWidth: mapMaxWidth(grid),
        }}
      >
        <ReplayMap grid={grid} />
      </div>
    </>
  );
}
