import { useTeamColors } from '@/lib/team-colors';
import { cn } from '@/lib/utils';
import { controlShapeClasses, glassOverlaySurfaceClasses } from '@/lib/surfaces';
import { ChevronRight } from 'lucide-react';
import { useId, useState } from 'react';
import { TeamDot, useTimeline, useWidth } from './presentation';
import { clamp, fmt, tradeRatio, unitState, type TradePoint } from './model';
import { valueScale, netScale } from './scales';

export function PointTeams({ point }: { point: TradePoint }) {
  const groupTeams = [0, 1].map((team) => point.units.filter((u) => u.team === team).length);
  return point.units.length > 1 ? (
    <span className="inline-flex items-center gap-2 text-xs tabular-nums">
      {groupTeams.map((count, side) =>
        count > 0 ? (
          <span key={side} className="inline-flex items-center gap-1">
            <TeamDot team={side} />
            <span className="sr-only">{side ? 'Bravo' : 'Alpha'}</span>
            {count}
          </span>
        ) : null,
      )}
    </span>
  ) : null;
}

function PointLabel({ point }: { point: TradePoint }) {
  const { t, prefs } = useTimeline();
  return (
    <div className="grid min-w-0 gap-1.5 text-xs">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-medium tabular-nums">
        <span>
          {t('timeline.cost')} {fmt(point.cost)}
        </span>
        <span>
          {t(prefs.tradeMetric[0] === 'net' ? 'timeline.netValue' : 'timeline.killValue')}{' '}
          {fmt(point.value)}
        </span>
        <strong className="ml-auto">{tradeRatio(point)}</strong>
      </div>
      {point.units.slice(0, 3).map((unit) => (
        <span key={unit.id} className="flex min-w-0 items-center gap-1.5">
          <TeamDot team={unit.team} />
          <span className="truncate">
            {unit.unit} · {unit.player}
          </span>
          {point.value === 0 && (
            <span className="ml-auto shrink-0 text-muted-foreground">
              {t('timeline.' + unitState(unit))}
            </span>
          )}
        </span>
      ))}
      {point.units.length > 1 && (
        <span className="flex items-center gap-3 border-t border-border pt-1.5">
          {t('timeline.stack', { count: point.units.length })}
          <PointTeams point={point} />
          {[0, 1].map((side) => {
            const count = point.units.filter((unit) => unit.team === side).length;
            return count > 0 ? (
              <span className="inline-flex items-center gap-1.5 tabular-nums" key={side}>
                <TeamDot team={side} />
                {count}
              </span>
            ) : null;
          })}
        </span>
      )}
    </div>
  );
}

export function Scatter({
  points,
  current,
  select,
  only,
  onNearby,
  onTouchZero,
  onGroup,
}: {
  onGroup: () => void;
  onTouchZero: (p: TradePoint) => void;
  points: TradePoint[];
  current: TradePoint;
  select: (p: TradePoint) => void;
  only: boolean;
  onNearby: (keys: string[]) => void;
}) {
  const { ink } = useTeamColors();
  const { t, openUnit, selected, prefs, scale } = useTimeline(),
    { ref, width } = useWidth();
  const compact = width < 480;
  const [pointer, setPointer] = useState<{
    point: TradePoint;
    band: boolean;
  } | null>(null);
  const setHover = (point: TradePoint | null, band = false) => {
    if (!point) return setPointer(null);
    if (pointer?.point === point && pointer.band === band) return;
    setPointer({ point, band });
  };
  const uid = useId().replaceAll(':', '');
  const net = prefs.tradeMetric[0] === 'net';
  const front = points.filter((p) => p.frontier);
  const groups = only ? front : points;
  const zeros = groups.filter((p) => p.value === 0);
  const rail = zeros.length > 0;
  const bandHeight = 42;
  const top = 32;
  const bandSpace = bandHeight + 36;
  const base = (compact ? 275 : 356) + bandSpace;
  const bottom = rail ? base - bandSpace : base;
  const hover = pointer && groups.includes(pointer.point) ? pointer.point : null;
  const costs = groups.map((p) => p.cost);
  const results = groups.map((p) => p.value);
  const vertical = net
    ? netScale(results, scale, bottom - top)
    : valueScale(results, scale, bottom - top, { steps: 6, spacing: 32 });
  const left = Math.max(
    width < 440 ? 48 : 60,
    ...vertical.ticks.map((n) => 15 + fmt(n).length * 7),
  );
  const costWidth = fmt(costs.at(-1) ?? 0).length * 7;
  const right = width - Math.max(22, costWidth / 2 + 2);
  const horizontal = valueScale(costs, scale, right - left, {
    steps: Math.max(3, Math.floor(width / 95)),
    spacing: Math.max(width < 440 ? 39 : 48, costWidth + 6),
    fitEnd: true,
  });
  const x = (n: number) => left + (right - left) * horizontal.ratio(n);
  const y = (n: number) => bottom - (bottom - top) * vertical.ratio(n);
  const focus = hover ?? current;
  const preview = compact && focus !== current;
  const summary = preview ? focus : current;
  const chosen = summary.units.find((u) => u.id === selected) ?? summary.units[0]!;
  const equal = Math.min(horizontal.top, vertical.top);
  const highest = zeros.reduce((n, p) => Math.max(n, p.units.length), 1);
  const height = base + 50;
  const equalMin = Math.max(horizontal.positiveStart, vertical.positiveStart);
  const tooltipY = pointer?.band ? base - bandHeight / 2 : y(focus.value);
  const zeroBounds = new Map(
    zeros.map((p, i) => {
      const center = x(p.cost),
        before = zeros[i - 1],
        after = zeros[i + 1];
      return [
        p,
        {
          start: before ? Math.max(center - 12, (center + x(before.cost)) / 2) : center - 10,
          end: after ? Math.min(center + 12, (center + x(after.cost)) / 2) : center + 10,
        },
      ] as const;
    }),
  );
  const onKey = (e: React.KeyboardEvent) => {
    const i = groups.findIndex((p) => p.key === current.key);
    if (current.value === 0 && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      e.preventDefault();
      setHover(null);
      select(
        zeros[
          clamp(zeros.indexOf(current) + (e.key === 'ArrowRight' ? 1 : -1), 0, zeros.length - 1)
        ]!,
      );
      return;
    }
    const next = {
      ArrowRight: i + 1,
      ArrowUp: i + 1,
      ArrowLeft: i - 1,
      ArrowDown: i - 1,
      Home: 0,
      End: groups.length - 1,
    }[e.key];
    if (e.key === 'Enter') {
      e.preventDefault();
      openUnit(current.units.find((u) => u.id === selected) ?? current.units[0]!);
      return;
    }
    if (next === undefined) return;
    e.preventDefault();
    setHover(null);
    select(groups[clamp(next, 0, groups.length - 1)]!);
  };
  const r = (p: TradePoint) => Math.min(12, 4 + Math.log2(p.units.length) * 1.6);
  const centers = groups.map((point) => ({ point, x: x(point.cost), y: y(point.value) }));
  const nearestPoint = (event: React.MouseEvent<SVGGElement>, fallback: TradePoint) => {
    const matrix = event.currentTarget.ownerSVGElement?.getScreenCTM?.();
    if (!matrix || (!event.clientX && !event.clientY)) return fallback;
    const cursor = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    let best = fallback,
      distance = Infinity;
    for (const center of centers) {
      const squared = (center.x - cursor.x) ** 2 + (center.y - cursor.y) ** 2;
      if (squared < distance) {
        distance = squared;
        best = center.point;
      }
    }
    return best;
  };
  const clickPoint = (point: TradePoint) => {
    const distance = (p: TradePoint) =>
      Math.hypot(x(p.cost) - x(point.cost), y(p.value) - y(point.value));
    onNearby(
      groups
        .filter((p) => p !== point && distance(p) < (width < 440 ? 21 : 16))
        .sort((a, b) => distance(a) - distance(b))
        .map((p) => p.key),
    );
    select(point);
    setHover(null);
  };
  const tipWidth = Math.min(width - 12, 245);
  return (
    <div ref={ref} className="relative min-w-0" onPointerLeave={() => setHover(null)}>
      <svg
        width="100%"
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        role="slider"
        tabIndex={0}
        className={cn(
          controlShapeClasses,
          'block text-[11px] tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring',
        )}
        aria-label={t(net ? 'timeline.netScatterTitle' : 'timeline.scatterTitle')}
        aria-valuemin={1}
        aria-valuemax={groups.length}
        aria-valuenow={groups.indexOf(current) + 1}
        aria-valuetext={
          t(net ? 'timeline.netTrade' : 'timeline.trade', {
            cost: current.cost,
            value: current.value,
          }) +
          ' · ' +
          current.units[0]!.unit
        }
        data-testid="scatter-chart"
        data-scale={scale}
        data-metric={prefs.tradeMetric[0]}
        onKeyDown={onKey}
      >
        <g className="fill-muted-foreground">
          {horizontal.ticks.map((tick) => (
            <g key={tick} data-x-value={tick}>
              <path
                stroke="var(--foreground)"
                strokeDasharray="3 4"
                opacity=".115"
                d={`M${x(tick)},${top}V${bottom}`}
              />
              <text x={x(tick)} y={base + 19} textAnchor="middle">
                {fmt(tick)}
              </text>
            </g>
          ))}
          {vertical.ticks.map((tick) => (
            <g key={tick} data-y-value={tick}>
              <path
                stroke="var(--foreground)"
                strokeDasharray="3 4"
                opacity=".115"
                d={`M${left},${y(tick)}H${right}`}
              />
              <text x={left - 15} y={y(tick)} dy=".35em" textAnchor="end">
                {fmt(tick)}
              </text>
            </g>
          ))}
          <text className="text-xs font-medium" x={left - 5} y={13}>
            {t(prefs.tradeMetric[0] === 'net' ? 'timeline.netValue' : 'timeline.killValue')} ↑
          </text>
          <text className="text-xs font-medium" x={right} y={base + 42} textAnchor="end">
            {t('timeline.cost')} →
          </text>
        </g>
        {net ? (
          <path
            stroke="var(--muted-foreground)"
            strokeWidth="1.25"
            strokeDasharray="5 4"
            d={`M${left},${y(0)}H${right}`}
          />
        ) : (
          equalMin < equal && (
            <path
              d={`M${x(equalMin)},${y(equalMin)}L${x(equal)},${y(equal)}`}
              stroke="var(--muted-foreground)"
              strokeDasharray="5 4"
              opacity=".6"
            />
          )
        )}
        {rail && (
          <g data-testid="zero-rail">
            <text x={left} y={bottom + 22} className="fill-muted-foreground text-[11px]">
              {t(net ? 'timeline.breakEvenBand' : 'timeline.zeroBand')}
            </text>
            <path d={`M${left},${base}H${right}`} stroke="var(--foreground)" opacity=".22" />
            <path
              d={`M${left},${base - bandHeight}H${right}`}
              stroke="var(--foreground)"
              opacity=".12"
              strokeDasharray="3 4"
            />
            <text
              x={left - 15}
              y={base - bandHeight}
              dy=".35em"
              textAnchor="end"
              className="fill-muted-foreground"
            >
              {highest}
            </text>
            {zeros.map((p, i) => {
              const center = x(p.cost);
              const before = zeros[i - 1],
                after = zeros[i + 1];
              const barWidth = clamp(
                Math.min(
                  before ? center - x(before.cost) : 12,
                  after ? x(after.cost) - center : 12,
                ) * 0.82,
                0.8,
                9,
              );
              const count = p.units.length;
              const alpha = p.units.filter((u) => u.team === 0).length;
              const h = Math.max(1, (bandHeight * count) / highest);
              const { start, end } = zeroBounds.get(p)!;
              return (
                <g
                  key={p.key}
                  className="cursor-pointer"
                  data-testid="zero-bar"
                  data-selected={p === current}
                  data-frontier={p.frontier}
                  data-key={p.key}
                  data-count={count}
                  onPointerEnter={() => setHover(p, true)}
                  onPointerLeave={() => setHover(null)}
                  onClick={() => {
                    clickPoint(p);
                    if (width < 440) onTouchZero(p);
                  }}
                >
                  <rect
                    x={start}
                    y={base - bandHeight - 3}
                    width={end - start}
                    height={bandHeight + 5}
                    fill="transparent"
                  />
                  <g pointerEvents="none">
                    <rect
                      data-testid="zero-bar-segment"
                      x={center - barWidth / 2}
                      y={base - h}
                      width={barWidth}
                      height={h * (1 - alpha / count)}
                      fill={ink(1)}
                      opacity=".8"
                    />
                    <rect
                      x={center - barWidth / 2}
                      y={base - (h * alpha) / count}
                      width={barWidth}
                      height={(h * alpha) / count}
                      fill={ink(0)}
                      opacity=".8"
                    />
                    {focus === p && (
                      <rect
                        x={center - barWidth / 2 - 2}
                        y={base - h - 3}
                        width={barWidth + 4}
                        height={h + 5}
                        fill="none"
                        stroke="var(--foreground)"
                        rx={1.5}
                      />
                    )}
                  </g>
                </g>
              );
            })}
          </g>
        )}
        {front.length > 1 && (
          <path
            pointerEvents="none"
            data-testid="pareto-line"
            d={front
              .map((p, i) => (i ? `H${x(p.cost)}V${y(p.value)}` : `M${x(p.cost)},${y(p.value)}`))
              .join('')}
            stroke="var(--success)"
            strokeLinejoin="round"
            strokeLinecap="round"
            fill="none"
            strokeWidth="2"
            opacity=".9"
          />
        )}
        <path
          pointerEvents="none"
          d={`M${left},${y(focus.value)}H${x(focus.cost)}V${bottom}`}
          stroke="var(--foreground)"
          opacity=".5"
          strokeDasharray="3 3"
          fill="none"
        />
        {focus.value === 0 && (
          <path
            data-testid="zero-guide"
            pointerEvents="none"
            d={`M${x(focus.cost)},${y(0)}V${base - bandHeight}`}
            stroke="var(--foreground)"
            opacity=".52"
            strokeDasharray="3 3"
          />
        )}
        {[...groups]
          .sort(
            (a, b) =>
              Number(a.value === 0) - Number(b.value === 0) ||
              Number(a.frontier) - Number(b.frontier) ||
              b.units.length - a.units.length,
          )
          .map((p) => {
            const team = p.units[0]!.team;
            const fraction = p.units.filter((u) => u.team === 0).length / p.units.length;
            const mixed = fraction > 0 && fraction < 1;
            const bounds = zeroBounds.get(p);
            const radius =
              bounds && !p.frontier && p !== focus
                ? Math.min(3.6, 1.8 + Math.log2(p.units.length) * 0.45)
                : r(p);
            const clip = uid + 'clip' + p.key.replace(':', '-');
            return (
              <g
                key={p.key}
                transform={`translate(${x(p.cost)} ${y(p.value)})`}
                className="cursor-pointer"
                data-testid="trade-point"
                data-key={p.key}
                data-count={p.units.length}
                data-selected={p === current}
                data-value={p.value}
                pointerEvents={bounds ? 'none' : undefined}
                data-frontier={p.frontier}
                onPointerMove={(e) => setHover(nearestPoint(e, p))}
                onPointerLeave={() => setHover(null)}
                onClick={(e) => {
                  const hit = nearestPoint(e, p);
                  clickPoint(hit);
                  if (hit.value === 0 && width < 440) onTouchZero(hit);
                }}
              >
                {bounds ? (
                  <rect
                    data-testid="zero-point-hit"
                    pointerEvents="all"
                    x={bounds.start - x(p.cost)}
                    y={-7}
                    width={bounds.end - bounds.start}
                    height={14}
                    fill="transparent"
                  />
                ) : (
                  <circle r={Math.max(7, radius)} fill="transparent" />
                )}
                {p.frontier && (
                  <circle
                    r={radius + 3}
                    fill="var(--card)"
                    stroke="var(--success)"
                    strokeWidth="1.6"
                  />
                )}
                {!mixed && team === 1 ? (
                  <rect
                    x={-radius * 0.86}
                    y={-radius * 0.86}
                    width={radius * 1.72}
                    height={radius * 1.72}
                    rx="1"
                    transform="rotate(45)"
                    stroke="var(--card)"
                    fill={ink(1)}
                    opacity={p.frontier || p === focus ? 1 : 0.8}
                  />
                ) : (
                  <circle
                    r={radius}
                    stroke="var(--card)"
                    strokeWidth="1"
                    fill={ink(0)}
                    fillOpacity={p.frontier || p === focus || mixed ? 1 : 0.75}
                  />
                )}
                {mixed && (
                  <>
                    <clipPath id={clip}>
                      <circle r={radius} />
                    </clipPath>
                    <rect
                      clipPath={`url(#${clip})`}
                      x={radius * (2 * fraction - 1)}
                      y={-radius}
                      height={2 * radius}
                      width={2 * radius * (1 - fraction)}
                      fill={ink(1)}
                    />
                  </>
                )}
              </g>
            );
          })}
        <circle
          data-testid="trade-focus"
          data-key={focus.key}
          r={r(focus) + 6}
          cx={x(focus.cost)}
          cy={y(focus.value)}
          stroke="var(--foreground)"
          strokeWidth="1.5"
          fill="none"
          pointerEvents="none"
        />
      </svg>
      {hover && !compact && (
        <div
          data-testid="trade-preview"
          className={cn(
            glassOverlaySurfaceClasses,
            'pointer-events-none absolute z-10 p-3 text-popover-foreground shadow-lg',
            tooltipY > 188 && '-translate-y-full',
          )}
          style={{
            width: tipWidth,
            left: clamp(x(hover.cost) + 16, 4, width - tipWidth - 4),
            top: tooltipY > 188 ? tooltipY - 12 : tooltipY + 16,
          }}
        >
          <PointLabel point={hover} />
        </div>
      )}
      <button
        className={cn(
          controlShapeClasses,
          'mt-3 flex w-full min-w-0 items-center justify-between gap-2 bg-muted px-2.5 py-2 text-left focus-visible:outline-ring @[55rem]/replay:hidden',
        )}
        type="button"
        data-testid="scatter-active"
        data-key={summary.key}
        data-preview={preview ? 'true' : undefined}
        onFocus={() => setHover(null)}
        onClick={() => (summary.units.length > 1 ? onGroup() : openUnit(chosen))}
      >
        <span className="inline-flex min-w-0 items-center gap-2">
          {preview && (
            <span className="shrink-0 text-xs font-medium text-info">
              {t('timeline.pointPreview')}
            </span>
          )}
          {summary.units.every((u) => u.team === chosen.team) ? (
            <TeamDot team={chosen.team} />
          ) : (
            <PointTeams point={summary} />
          )}
          <span className="truncate font-medium">
            {summary.units.length > 1 && !summary.units.some((u) => u.id === selected)
              ? t('timeline.units', { count: summary.units.length })
              : chosen.unit}
          </span>
        </span>
        <span className="inline-flex shrink-0 items-center gap-1.5 text-xs tabular-nums">
          {fmt(summary.cost)} → {fmt(summary.value)} <b>{tradeRatio(summary)}</b>
          <ChevronRight className={cn('size-4', preview && 'invisible')} />
        </span>
      </button>
    </div>
  );
}
