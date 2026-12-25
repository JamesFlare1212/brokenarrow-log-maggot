import { useTeamColors } from '@/lib/team-colors';
import { controlShapeClasses } from '@/lib/surfaces';
import { useId, useMemo, useRef, useState, type RefObject } from 'react';
import type { TimelineMoment, TimelinePoint } from '@ba/contracts';
import {
  RotateCcw,
  ZoomIn,
  Table2,
  ArrowLeftRight,
  Crosshair,
  ShieldOff,
  Star,
} from 'lucide-react';
import { lossStep, plotLayout } from './plot-layout';
import { overviewGridClass, PlotCard, PlotTotals } from './OverviewLayout';
import { Insight, Contributions } from './Insight';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui';
import { cn } from '@/lib/utils';
import { TeamLabel, useTimeline, useWidth } from './presentation';
import { valueScale, magnitude } from './scales';
import {
  clamp,
  clock,
  fmt,
  frameAt,
  signed,
  teamName,
  timeTicks,
  within,
  type TimeRange,
} from './model';
import { EventMarkers, inWindow } from './EventMarkers';
import { useBrush } from './PlotSelection';
import { TimelineDeaths } from './TimelineDeaths';

type Metric = 'value' | 'difference' | 'change';
const seriesKey = (team: number, metric: Metric) =>
  metric === 'difference'
    ? 'difference'
    : metric === 'change'
      ? team === 0
        ? 'alphaChange'
        : 'bravoChange'
      : team === 0
        ? 'alpha'
        : 'bravo';
const read = (point: TimelinePoint, side: number, metric: Metric) => point[seriesKey(side, metric)];
function MinuteData({ onSeek }: { onSeek: (second: number) => void }) {
  const { data, t } = useTimeline();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        size="sm"
        variant="ghost"
        className="text-xs text-muted-foreground"
        onClick={() => setOpen(true)}
      >
        <Table2 data-icon="inline-start" />
        {t('timeline.minuteData')}
      </Button>
      {open && (
        <Dialog open onClose={() => setOpen(false)} title={t('timeline.minuteData')}>
          <div className="max-h-[60vh] overflow-auto">
            <table className="w-full min-w-100 text-right text-sm tabular-nums [&_td]:px-3 [&_th]:px-3 [&_th]:py-2">
              <thead className="sticky top-0 bg-card">
                <tr>
                  <th rowSpan={2}>{t('timeline.time')}</th>
                  <th colSpan={2}>
                    <TeamLabel team={0} />
                  </th>
                  <th colSpan={2}>
                    <TeamLabel team={1} />
                  </th>
                </tr>
                <tr>
                  {[0, 1].flatMap((i) =>
                    ['value', 'loss'].map((k) => <th key={i + k}>{t('timeline.' + k)}</th>),
                  )}
                </tr>
              </thead>
              <tbody>
                {data.points.map((p) => (
                  <tr className="border-t border-border" key={p.second}>
                    <td>
                      <Button
                        size="sm"
                        variant="link"
                        onClick={() => {
                          onSeek(p.second);
                          setOpen(false);
                        }}
                      >
                        {clock(p.second)}
                      </Button>
                    </td>
                    {[p.alpha, p.alphaLoss, p.bravo, p.bravoLoss].map((n, i) => (
                      <td key={i}>{fmt(n)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Dialog>
      )}
    </>
  );
}

function ForceChart({
  metric,
  active,
  seek,
  second,
  zoom,
  hover,
  moments,
  choose,
  chartRef,
}: {
  chartRef: RefObject<SVGSVGElement | null>;
  moments: TimelineMoment[];
  choose: (moment: TimelineMoment) => void;
  hover: (second: number | null) => void;
  metric: Metric;
  active?: TimelineMoment;
  seek: (s: number) => void;
  second: number;
  zoom: (r: TimeRange) => void;
}) {
  const { ink, teamText } = useTeamColors();
  const { range, data, t, scale } = useTimeline(),
    { ref, width } = useWidth(),
    uid = useId().replaceAll(':', '');
  const { narrow, left, right, inner, top, bottom, lossTop, lossBottom, height } =
    plotLayout(width);
  const span = range.end - range.start;
  const x = (s: number) => left + (inner * (s - range.start)) / span;
  const { brush, handlers, label } = useBrush(range, left, inner, seek, zoom, hover);
  const plot = useMemo(() => {
    const frames = data.frames.filter((p) => p.second >= range.start && p.second <= range.end);
    const balanced = metric !== 'value';
    const vertical = valueScale(
      frames.flatMap((p) => [read(p, 0, metric), read(p, 1, metric)]),
      scale,
      bottom - top,
      { signed: balanced, steps: balanced ? 3 : 5, spacing: narrow ? 25 : 32 },
    );
    const y = (value: number) => bottom - vertical.ratio(value) * (bottom - top);
    const paths = [0, 1].map((side) => {
      let path = '',
        previous: number | null = null;
      for (const p of frames) {
        const value = read(p, side, metric);
        if (value === previous) continue;
        const at = x(p.second).toFixed(2),
          pos = y(value).toFixed(2);
        path += previous === null ? `M${at},${pos}` : `H${at}V${pos}`;
        previous = value;
      }
      return path + 'H' + right;
    });
    return { y, ticks: vertical.ticks, paths, zero: vertical.zeroRail };
  }, [metric, range, width, data.frames, scale]);
  const {
    index: { units: unitMap },
  } = useTimeline();
  const buckets = useMemo(() => {
    const steps = lossStep(span);
    const result: Array<{ start: number; end: number; alpha: number; bravo: number }> = [];
    for (let s = range.start; s < range.end; s += steps)
      result.push({ start: s, end: Math.min(range.end, s + steps), alpha: 0, bravo: 0 });
    for (const e of data.replayDeaths) {
      if (!within(range, e.second)) continue;
      const i = clamp(Math.ceil((e.second - range.start) / steps) - 1, 0, result.length - 1);
      const unit = unitMap.get(e.victimId);
      if (unit) result[i]![unit.team === 0 ? 'alpha' : 'bravo'] += unit.cost;
    }
    return { steps, result, peak: Math.max(1, ...result.map((b) => Math.max(b.alpha, b.bravo))) };
  }, [data, range, unitMap]);
  const current = frameAt(data.frames, second);
  const ticks = timeTicks(range, inner);
  const selected = brush ?? active;
  const markStart = selected && x(clamp(selected.start, range.start, range.end));
  const markEnd = selected && x(clamp(selected.end, range.start, range.end));
  const focus = x(second);
  const overlay = label ?? clock(second);
  const bubbleWidth = label ? 108 : 56;
  const anchor = clamp(
    brush ? (markStart! + markEnd!) / 2 : focus,
    left + bubbleWidth / 2 - 8,
    right - bubbleWidth / 2 + 8,
  );
  const pins: TimelineMoment[] = [];
  for (const marker of [active, ...moments.filter((m) => m.kind === 'turn'), ...moments]) {
    if (marker && pins.every((pin) => Math.abs(x(marker.end) - x(pin.end)) > 36)) pins.push(marker);
  }
  const keyStep = (key: string) =>
    (
      ({
        ArrowRight: 1,
        ArrowLeft: -1,
        ArrowUp: 10,
        ArrowDown: -10,
        PageUp: 60,
        PageDown: -60,
        Home: range.start - second,
        End: range.end - second,
      }) as Record<string, number>
    )[key];
  return (
    <div ref={ref} className="relative min-w-0">
      <svg
        ref={chartRef}
        className={cn(
          controlShapeClasses,
          'block w-full touch-pan-y overflow-visible outline-none select-none focus-visible:ring-2 focus-visible:ring-ring',
        )}
        data-testid="force-chart"
        role="slider"
        tabIndex={0}
        aria-label={t('timeline.metric.' + metric)}
        aria-valuemin={range.start}
        aria-valuemax={range.end}
        aria-valuenow={second}
        aria-valuetext={
          clock(second) + ' · Alpha ' + fmt(current.alpha) + ' · Bravo ' + fmt(current.bravo)
        }
        data-scale={scale}
        viewBox={`0 0 ${width} ${height}`}
        height={height}
        onKeyDown={(e) => {
          const step = keyStep(e.key);
          if (step === undefined) return;
          e.preventDefault();
          seek(clamp(second + step, range.start, range.end));
        }}
      >
        <defs>
          {[0, 1].map((side) => (
            <linearGradient
              key={side}
              id={uid + 'fill' + side}
              x1="0"
              y1={side && metric === 'difference' ? 1 : 0}
              x2="0"
              y2={side && metric === 'difference' ? 0 : 1}
            >
              <stop offset="0%" stopColor={ink(side)} stopOpacity=".17" />
              <stop offset="100%" stopColor={ink(side)} stopOpacity=".012" />
            </linearGradient>
          ))}
          <clipPath id={uid + 'upper'}>
            <rect width={width} height={plot.y(0)} />
          </clipPath>
          <clipPath id={uid + 'lower'}>
            <rect width={width} y={plot.y(0)} height={bottom - plot.y(0)} />
          </clipPath>
        </defs>
        <g className="fill-muted-foreground text-[11px] tabular-nums">
          {plot.ticks.map((v) => (
            <g key={v} transform={`translate(0 ${plot.y(v)})`}>
              <path
                data-testid={v === 0 ? 'value-baseline' : undefined}
                d={`M${left},0H${right}`}
                stroke="var(--foreground)"
                opacity={v === 0 ? 0.26 : 0.1}
                strokeDasharray={v === 0 ? undefined : '3 3'}
              />
              <text x={left - 9} textAnchor="end" dy="0.34em">
                {fmt(v)}
              </text>
            </g>
          ))}
          {ticks.map((s, i) => (
            <g key={s}>
              {i > 0 && i < ticks.length - 1 && (
                <path d={`M${x(s)},${top}V${bottom}`} stroke="var(--foreground)" opacity=".055" />
              )}
              <text
                x={x(s)}
                y={lossBottom + 19}
                textAnchor={i === 0 ? 'start' : i === ticks.length - 1 ? 'end' : 'middle'}
              >
                {clock(s)}
              </text>
            </g>
          ))}
        </g>
        {selected && (
          <rect
            x={markStart}
            y={top}
            width={Math.max(2, markEnd! - markStart!)}
            height={lossBottom - top}
            fill={brush ? 'var(--foreground)' : ink(active!.team)}
            opacity={brush ? 0.14 : 0.085}
            rx="2"
          />
        )}
        {[0, 1].map((side) => {
          const path = plot.paths[metric === 'difference' ? 0 : side]!;
          const val = read(current, side, metric);
          return (
            <g
              key={side}
              clipPath={
                metric === 'difference' ? `url(#${uid}${side ? 'lower' : 'upper'})` : undefined
              }
            >
              <path d={path + `V${plot.y(0)}H${left}Z`} fill={`url(#${uid}fill${side})`} />
              <path
                data-series={teamName(side)}
                d={path}
                fill="none"
                stroke={ink(side)}
                strokeWidth={narrow ? 1.75 : 2.15}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
              {!brush && (
                <circle
                  cx={focus}
                  cy={plot.y(val)}
                  r={4.6}
                  stroke="var(--card)"
                  strokeWidth={2}
                  fill={ink(side)}
                />
              )}
            </g>
          );
        })}
        <g className="fill-muted-foreground text-[11px] tabular-nums">
          <text x={left} y={bottom + 43}>
            {t('timeline.lossBand', { step: buckets.steps })}
          </text>
          {scale === 'log' && (
            <text x={right} y={bottom + 43} textAnchor="end">
              {t(
                metric !== 'value'
                  ? 'timeline.symLog'
                  : plot.zero
                    ? 'timeline.zeroRail'
                    : 'timeline.logY',
              )}
            </text>
          )}
          <text x={left - 9} textAnchor="end" y={lossTop + 4}>
            {fmt(buckets.peak)}
          </text>
          <text x={left - 9} textAnchor="end" y={lossBottom}>
            0
          </text>
          <path
            data-testid="loss-baseline"
            d={`M${left} ${lossBottom}H${right}`}
            stroke="var(--foreground)"
            opacity=".16"
          />
        </g>
        {buckets.result.map((b) => {
          const w = (x(b.end) - x(b.start)) / 2;
          return (
            <g key={b.start}>
              {[b.alpha, b.bravo].map((amount, side) => {
                const h = magnitude(amount, buckets.peak, scale) * (lossBottom - lossTop);
                return (
                  <rect
                    key={side}
                    x={x(b.start) + w * side + 0.75}
                    width={Math.max(1, w - 1.5)}
                    height={h}
                    y={lossBottom - h}
                    opacity={second >= b.start && second <= b.end ? 1 : 0.57}
                    rx="1"
                    fill={ink(side)}
                  />
                );
              })}
            </g>
          );
        })}
        {!brush && (
          <path
            d={`M${focus},${top}V${bottom}M${focus},${lossTop - 4}V${lossBottom}`}
            stroke="var(--foreground)"
            opacity=".5"
            strokeDasharray="3 3"
          />
        )}
        <rect
          x={anchor - bubbleWidth / 2}
          y={0}
          width={bubbleWidth}
          height={21}
          rx={6}
          fill="var(--foreground)"
        />
        <text
          x={anchor}
          y={14.5}
          fill="var(--background)"
          textAnchor="middle"
          className="font-mono text-[11px] font-semibold"
        >
          {overlay}
        </text>
        <rect
          data-testid="timeline-hit"
          x={left}
          width={inner}
          height={lossBottom + 2}
          fill="transparent"
          className="cursor-crosshair"
          {...handlers}
        />
      </svg>
      {pins.map((marker) => {
        const Icon =
          marker.kind === 'turn'
            ? ArrowLeftRight
            : marker.kind === 'loss'
              ? ShieldOff
              : marker.eventType === 'best-trade'
                ? Star
                : Crosshair;
        const label =
          clock(marker.end) + ' · ' + t('timeline.' + marker.eventType) + ' · ' + marker.player;
        return (
          <button
            key={marker.id}
            aria-label={label}
            title={label}
            aria-pressed={active?.id === marker.id}
            data-testid="chart-pin"
            className={cn(
              'absolute flex size-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-current/35 bg-card shadow-xs hover:scale-110 focus-visible:outline-ring aria-pressed:ring-2 aria-pressed:ring-current/30',
              teamText(marker.team),
            )}
            style={{ left: x(marker.end), top: bottom + 10 }}
            onClick={() => choose(marker)}
          >
            <Icon className="size-3.5" />
          </button>
        );
      })}
    </div>
  );
}

export function TimelinePlot({ missing }: { missing: number }) {
  const { data, range, setRange, full, t, time, setTime, picked, setPicked, eventFilter } =
    useTimeline();
  const chartRef = useRef<SVGSVGElement>(null);
  const focusChart = () =>
    requestAnimationFrame(() => {
      chartRef.current?.focus({ preventScroll: true });
      chartRef.current?.scrollIntoView?.({ block: 'nearest' });
    });
  const [hover, setHover] = useState<number | null>(null);
  const [metric, setMetric] = useTimeline().prefs.metric;
  const moments = useMemo(() => data.moments.filter((m) => inWindow(m, range)), [data, range]);
  const visible = moments.filter(
    (m) =>
      (eventFilter.kind === 'all' || eventFilter.kind === m.kind) &&
      (eventFilter.player === 'all' ||
        m.playerId === eventFilter.player ||
        m.sorties.some((u) => u.playerId === eventFilter.player)),
  );
  const best = [...visible].sort(
    (a, b) => Number(b.kind === 'turn') - Number(a.kind === 'turn') || b.weight - a.weight,
  )[0];
  const active = picked === '' ? undefined : (visible.find((m) => m.id === picked) ?? best);
  const second = clamp(hover ?? active?.end ?? time ?? range.end, range.start, range.end);
  const point = frameAt(data.frames, second);
  const seek = (s: number) => {
    setHover(null);
    setTime(s);
    setPicked('');
  };
  const zoom = (r: TimeRange) => {
    setPicked('');
    setRange(r);
  };
  const choose = (moment: TimelineMoment) => {
    setPicked(moment.id);
    setTime(clamp(moment.end, range.start, range.end));
  };
  const detail = active
    ? { start: active.start, end: active.end, openStart: active.kind === 'turn' }
    : range;
  return (
    <div className="grid min-w-0 gap-3.5">
      <div className={overviewGridClass}>
        <PlotCard
          heading={
            active && (
              <Insight
                moment={active}
                onClear={() => seek(second)}
                onStep={(step) => {
                  const i = visible.indexOf(active);
                  choose(visible[(i + visible.length + step) % visible.length]!);
                }}
                onZoom={() => {
                  const pad = Math.max(8, Math.round((detail.end - detail.start) / 5));
                  setRange({
                    start: Math.max(0, detail.start - pad),
                    end: Math.min(data.duration, detail.end + pad),
                  });
                  choose(active);
                }}
              />
            )
          }
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div
              role="group"
              aria-label={t('timeline.metric')}
              className="flex flex-wrap items-center gap-1"
            >
              {(['value', 'difference', 'change'] as const).map((key) => (
                <Button
                  key={key}
                  size="sm"
                  variant={metric === key ? 'secondary' : 'ghost'}
                  aria-pressed={metric === key}
                  className={cn('px-2.5 text-[13px]', metric !== key && 'text-muted-foreground')}
                  onClick={() => setMetric(key)}
                >
                  {t('timeline.metric.' + key)}
                </Button>
              ))}
            </div>
            <MinuteData
              onSeek={(s) => {
                if (!within(range, s)) setRange({ start: 0, end: data.duration });
                seek(s);
                focusChart();
              }}
            />
          </div>
          <PlotTotals
            values={[0, 1].map((side) =>
              metric === 'change'
                ? signed(read(point, side, metric))
                : fmt(read(point, side, 'value')),
            )}
            difference={signed(point.difference)}
          />
          <ForceChart
            chartRef={chartRef}
            moments={visible}
            choose={choose}
            hover={setHover}
            metric={metric}
            active={active}
            second={second}
            seek={seek}
            zoom={zoom}
          />
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-1 text-xs text-muted-foreground @max-[34rem]/replay:flex-col @max-[34rem]/replay:items-start">
            <span className="inline-flex items-center gap-1.5">
              <ZoomIn className="size-3.5" />
              <span className="@max-[34rem]/replay:hidden">{t('timeline.hint')}</span>
              <span className="hidden @max-[34rem]/replay:inline">{t('timeline.tap')}</span>
            </span>
            {missing > 0 ? (
              <span>{t('timeline.refundsMissing', { count: missing })}</span>
            ) : (
              full && (
                <span>
                  {t('timeline.recordedReturns', {
                    count: data.sorties.filter((u) => u.returnedAt !== null).length,
                  })}
                </span>
              )
            )}
            {!full && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => zoom({ start: 0, end: data.duration })}
              >
                <RotateCcw />
                {t('timeline.resetTime')}
              </Button>
            )}
          </div>
          {active && <Contributions moment={active} />}
        </PlotCard>
        <EventMarkers moments={moments} active={active} onSelect={choose} />
      </div>
      <TimelineDeaths
        key={active?.id ?? 'range'}
        range={detail}
        moment={active}
        onSeek={(s) => {
          seek(s);
          focusChart();
        }}
      />
    </div>
  );
}
