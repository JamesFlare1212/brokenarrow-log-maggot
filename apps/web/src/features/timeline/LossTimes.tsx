import {
  chartMarkShapeClasses,
  contentShapeClasses,
  detailShapeClasses,
  controlShapeClasses,
} from '@/lib/surfaces';
import { useMemo, useState, useLayoutEffect, type KeyboardEvent } from 'react';
import { Clock3, ChevronRight, MoveHorizontal } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Dialog } from '@/components/ui';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { type Grid } from './density';
import { clock, fmt, type Death } from './model';
import { ReplayRecovery, RecoveryPanel } from './ReplayRecovery';
import { lossWindows, type LossWindow } from './loss-windows';
import { heatContrast, magnitude } from './scales';
import { TeamDot, useWidth, useTimeline, NoResults, Menu } from './presentation';
import { LossList } from './LossList';

const cellClass = cn(detailShapeClasses, 'h-7 @[28rem]/matrix:h-8');

function interval(cell: LossWindow) {
  return clock(cell.start) + '–' + clock(cell.end);
}
function heatColor(fraction: number) {
  const stops = ['#234256', '#176d8a', '#149da1', '#69c8a4', '#f2d075', '#fa914e', '#dc492c'];
  const n = fraction * (stops.length - 1);
  const index = Math.min(stops.length - 2, Math.floor(n));
  return (
    'color-mix(in srgb, ' +
    stops[index] +
    ' ' +
    (100 - 100 * (n - index)) +
    '%, ' +
    stops[index + 1] +
    ')'
  );
}

export function LossTimes({
  grid,
  events,
  missing,
  pending,
  onRetry,
}: {
  grid: Grid;
  events: Death[];
  missing: boolean;
  pending: boolean;
  onRetry?: () => void;
}) {
  const { prefs, t, range, scale, selected, setSelected, openUnit } = useTimeline();
  const [details, showDetails] = useState(false);
  const [requestStep, setStep] = prefs.lossStep;
  const [key, setKey] = prefs.mapWindow;
  const [hover, setHover] = useState('');
  const { ref, width } = useWidth(660);
  const duration = Math.max(1, range.end - range.start);
  const choices = [
    5, 10, 15, 20, 30, 45, 60, 90, 120, 180, 240, 300, 450, 600, 900, 1200, 1800, 3600, 7200, 14400,
  ].filter((n) => duration / n >= 2 && duration / n <= 90);
  const fixed = choices.includes(requestStep) ? requestStep : 0;
  const { rows, totals, peak, playerPeak, step, count } = useMemo(
    () => lossWindows(events, range, 15, fixed),
    [events, range, fixed],
  );
  const available = [...new Set([...choices, step])].sort((a, b) => a - b);
  const labelWidth = width < 480 ? 86 : 125;
  const amountWidth = width < 480 ? 49 : 58;
  const minimum = labelWidth + amountWidth + 16 + Math.max(104, count * 30);
  const scrollable = width < minimum;
  const all = [...rows, totals];
  const values = all.flatMap((row) => row.cells.filter((cell) => cell.events.length));
  const current =
    values.find((c) => c.key === key) ??
    values.find((c) => c.events.some((e) => e.victimId === selected)) ??
    peak;
  const hint = values.find((c) => c.key === hover) ?? current;
  useLayoutEffect(() => {
    const wrap = ref.current;
    if (!wrap || !scrollable) return;
    const el = wrap.querySelector<HTMLElement>('[data-window="' + current.key + '"]');
    if (!el) return;
    const box = wrap.getBoundingClientRect(),
      target = el.getBoundingClientRect();
    const left = box.left + labelWidth + 4,
      right = box.right - amountWidth - 4;
    if (target.left < left || target.right > right)
      wrap.scrollLeft += (target.left + target.right - left - right) / 2;
  }, [current.key, ref, width, scrollable, labelWidth, amountWidth]);
  useLayoutEffect(() => {
    const wrap = ref.current;
    if (!wrap || !scrollable) return;
    const labels = Array.from(wrap.querySelectorAll<HTMLElement>('[data-time-tick]'));
    const align = () => {
      const bounds = wrap.getBoundingClientRect();
      const start = bounds.left + labelWidth + 2,
        end = bounds.right - amountWidth - 2;
      const visible = labels.map((label) => {
        const box = label.getBoundingClientRect();
        return box.left >= start && box.right <= end;
      });
      labels.forEach((label, i) => {
        label.classList.toggle('invisible', !visible[i]);
      });
    };
    align();
    wrap.addEventListener('scroll', align, { passive: true });
    document.fonts?.addEventListener('loadingdone', align);
    return () => {
      wrap.removeEventListener('scroll', align);
      document.fonts?.removeEventListener('loadingdone', align);
      for (const label of labels) label.classList.remove('invisible');
    };
  }, [
    ref,
    scrollable,
    width,
    count,
    labelWidth,
    amountWidth,
    step,
    range.start,
    range.end,
    events.length,
  ]);
  const choose = (cell: LossWindow) => {
    setHover('');
    setKey(cell.key);
    setSelected(null);
  };
  const aggregate = (c: LossWindow) => c.player || t('timeline.timeTotals');
  const summary = (c: LossWindow) =>
    aggregate(c) +
    ' · ' +
    interval(c) +
    ' · ' +
    t('timeline.units', { count: c.events.length }) +
    ' · ' +
    t('timeline.loss') +
    ' ' +
    fmt(c.value);
  const onKey = (e: KeyboardEvent<HTMLButtonElement>, cell: LossWindow, row: number) => {
    const directions: Record<string, [number, number]> = {
      ArrowUp: [-1, 0],
      ArrowDown: [1, 0],
      ArrowLeft: [0, -1],
      ArrowRight: [0, 1],
    };
    const dir = directions[e.key];
    if (!dir) return;
    e.preventDefault();
    const [dy, dx] = dir;
    let next: LossWindow | undefined;
    if (dx) {
      for (let col = cell.column + dx; col >= 0 && col < count; col += dx) {
        const candidate = all[row]!.cells[col]!;
        if (candidate.events.length) {
          next = candidate;
          break;
        }
      }
    } else {
      const choices = all[row + dy]?.cells.filter((c) => c.events.length) ?? [];
      next = choices.sort(
        (a, b) => Math.abs(a.column - cell.column) - Math.abs(b.column - cell.column),
      )[0];
    }
    if (next) {
      choose(next);
      ref.current?.querySelector<HTMLButtonElement>('[data-window="' + next.key + '"]')?.focus();
    }
  };
  if (!events.length) return <NoResults message={t('timeline.noDeaths')} />;
  const template = { gridTemplateColumns: labelWidth + 'px minmax(0,1fr) ' + amountWidth + 'px' };
  const ticks = Array.from({ length: count }, (_, i) => i).filter(
    (i) => i % 2 === 0 && i < count - 1,
  );
  return (
    <div
      className="grid min-w-0 items-start gap-3.5 @[53rem]/replay:grid-cols-[minmax(0,1fr)_minmax(18rem,31%)]"
      data-testid="loss-times"
    >
      <Card className="min-w-0 gap-4 px-5 py-4 @max-[34rem]/replay:px-3">
        <header className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="inline-flex items-center gap-2 font-semibold">
            <Clock3 className="size-4" />
            {t('timeline.timeLoss')}
          </h3>
          <span className="text-xs text-muted-foreground">
            {t('timeline.units', { count: events.length })} · {t('timeline.loss')}{' '}
            <strong className="text-sm tabular-nums text-foreground" data-testid="time-total">
              {fmt(totals.total)}
            </strong>
          </span>
        </header>
        {missing && <ReplayRecovery grid={grid} pending={pending} onRetry={onRetry} />}
        <div className="grid min-w-0 grid-cols-2 gap-2 text-xs">
          {[0, 1].map((team) => (
            <div
              key={team}
              className={cn(
                contentShapeClasses,
                'flex flex-wrap items-center justify-between gap-x-2 gap-y-1 bg-muted/65 px-3 py-2',
              )}
            >
              <span className="inline-flex items-center gap-1.5">
                <TeamDot team={team} />
                {team ? 'Bravo' : 'Alpha'}
              </span>
              <strong className="text-base font-semibold tabular-nums">
                {fmt(rows.reduce((s, row) => s + (row.team === team ? row.total : 0), 0))}
              </strong>
            </div>
          ))}
        </div>
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 text-xs">
          {available.length > 1 ? (
            <Menu
              label={t('timeline.bucket')}
              value={String(step)}
              items={available.map(
                (s) => [String(s), t('timeline.bucketLabel', { time: clock(s) })] as const,
              )}
              onChange={(v) => {
                setKey('');
                setStep(Number(v));
                setHover('');
              }}
            />
          ) : (
            <span>{t('timeline.bucketLabel', { time: clock(step) })}</span>
          )}
          {scrollable && (
            <span className="inline-flex items-center gap-1.5 text-muted-foreground">
              <MoveHorizontal className="size-4" />
              {t('timeline.scrollHeat')}
            </span>
          )}
        </div>
        <div
          ref={ref}
          className="@container/matrix min-w-0 overflow-x-auto overscroll-x-contain pb-1 text-xs tabular-nums"
          role="region"
          tabIndex={scrollable ? 0 : undefined}
          aria-label={t('timeline.timeLoss')}
          data-testid="time-grid"
          data-step={step}
        >
          <div className="grid gap-1" style={{ minWidth: minimum }}>
            <div
              className="grid items-end gap-2 pb-1 text-[11px] text-muted-foreground"
              style={template}
            >
              <span className={cn('sticky left-0 z-10 truncate', scrollable && 'bg-card')}>
                {t('player')}
              </span>
              <span className="relative h-4 font-mono">
                {ticks.map((i) => (
                  <span
                    key={i}
                    data-time-tick={i}
                    className="absolute"
                    style={{ left: (i / count) * 100 + '%' }}
                  >
                    {clock(range.start + i * step)}
                  </span>
                ))}
                <span data-time-tick="end" className="absolute right-0">
                  {clock(range.end)}
                </span>
              </span>
              <span className={cn('sticky right-0 z-10 text-right', scrollable && 'bg-card')}>
                {t('timeline.loss')}
              </span>
            </div>
            {all.map((r, i) => (
              <div
                key={r.id}
                className={cn(
                  'grid items-center gap-2',
                  i > 0 && r.team !== all[i - 1]?.team && 'mt-1 border-t border-border pt-2',
                )}
                style={template}
              >
                <span
                  className={cn(
                    'sticky left-0 z-10 flex h-full min-w-0 items-center gap-1.5 pr-1',
                    scrollable && 'bg-card',
                  )}
                  title={r.player}
                >
                  {r.team >= 0 && <TeamDot team={r.team} />}
                  <span className={cn('truncate', r.team < 0 && 'font-medium')}>
                    {r.player || t('timeline.timeTotals')}
                  </span>
                </span>
                <span
                  className="grid min-w-0 gap-0.5 @[25rem]/matrix:gap-1"
                  style={{ gridTemplateColumns: 'repeat(' + count + ',minmax(0,1fr))' }}
                >
                  {r.cells.map((cell) =>
                    cell.events.length ? (
                      <button
                        key={cell.key}
                        type="button"
                        data-testid="time-loss-cell"
                        data-window={cell.key}
                        data-value={cell.value}
                        data-row={r.id}
                        data-count={cell.events.length}
                        aria-label={summary(cell)}
                        aria-pressed={cell.key === current.key}
                        tabIndex={cell.key === current.key ? 0 : -1}
                        className={cn(
                          cellClass,
                          'focus-visible:outline-2 focus-visible:outline-ring aria-pressed:ring-2 aria-pressed:ring-foreground aria-pressed:ring-offset-1 aria-pressed:ring-offset-background',
                          hover === cell.key &&
                            hover !== current.key &&
                            'ring-1 ring-ring ring-offset-1 ring-offset-background',
                        )}
                        style={{
                          background: heatColor(
                            magnitude(
                              cell.value,
                              r.team === -1 ? peak.value : playerPeak,
                              scale,
                              heatContrast,
                            ),
                          ),
                        }}
                        onKeyDown={(e) => onKey(e, cell, i)}
                        onPointerMove={(event) => {
                          if (event.pointerType === 'mouse' && width >= 480 && event.buttons === 0)
                            setHover(cell.key);
                        }}
                        onPointerLeave={() => setHover('')}
                        onFocus={(e) => {
                          if (e.currentTarget.matches(':focus-visible')) setHover(cell.key);
                        }}
                        onBlur={() => setHover('')}
                        onClick={() => choose(cell)}
                      />
                    ) : (
                      <span key={cell.key} aria-hidden className={cn(cellClass, 'bg-muted')} />
                    ),
                  )}
                </span>
                <span
                  className={cn(
                    'sticky right-0 z-10 grid h-full items-center pl-1 text-right text-xs font-medium',
                    scrollable && 'bg-card',
                  )}
                >
                  {fmt(r.total)}
                </span>
              </div>
            ))}
          </div>
        </div>
        <div
          className={cn(
            controlShapeClasses,
            'flex min-h-10 flex-wrap items-center justify-between gap-x-3 gap-y-1 bg-muted/60 px-3 py-2 text-xs tabular-nums',
          )}
          aria-live="polite"
        >
          <span className="min-w-0 font-medium wrap-anywhere">
            {aggregate(hint)} · {interval(hint)}
          </span>
          <span>
            {t('timeline.units', { count: hint.events.length })} · {t('timeline.loss')}{' '}
            <strong>{fmt(hint.value)}</strong>
          </span>
        </div>
        <Button
          variant="outline"
          size="sm"
          data-testid="time-details"
          className="@[53rem]/replay:hidden"
          onClick={() => showDetails(true)}
        >
          {t('timeline.timeRecords')}
          <ChevronRight />
        </Button>
        {details && (
          <Dialog
            open
            title={aggregate(current) + ' · ' + interval(current)}
            onClose={() => showDetails(false)}
          >
            <div className="px-4 pb-3">
              <LossList
                events={current.events}
                onSelect={(u) => {
                  showDetails(false);
                  openUnit(u);
                }}
              />
            </div>
          </Dialog>
        )}
        <div className="grid gap-2 text-xs text-muted-foreground">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span>{t('timeline.low')}</span>
              <span className="flex gap-0.5">
                {[0, 0.17, 0.33, 0.5, 0.66, 0.83, 1].map((v) => (
                  <span
                    key={v}
                    className={cn(chartMarkShapeClasses, 'h-2.5 w-4')}
                    style={{ background: heatColor(v) }}
                  />
                ))}
              </span>
              <span>{t('timeline.high')}</span>
            </div>
            <button
              className={cn(
                controlShapeClasses,
                'inline-flex items-center gap-1 font-medium text-foreground hover:underline',
              )}
              onClick={() => choose(peak)}
            >
              {t('timeline.peakBucket', { time: clock(step) })} · {interval(peak)} ·{' '}
              {fmt(peak.value)} <ChevronRight className="size-3.5" />
            </button>
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1 tabular-nums">
            <span>
              {t('timeline.peakEach')}{' '}
              <strong className="font-medium text-foreground">{fmt(playerPeak)}</strong>
            </span>
            <span>
              {t('timeline.peakAll')}{' '}
              <strong className="font-medium text-foreground">{fmt(peak.value)}</strong>
            </span>
            <span>{t('timeline.' + scale)}</span>
          </div>
          <p className="leading-relaxed">{t('timeline.timeHeatNote')}</p>
        </div>
      </Card>
      <div className="grid min-w-0 gap-3.5">
        {missing && <RecoveryPanel grid={grid} />}
        <Card
          size="sm"
          className="min-w-0 gap-2 px-4 @max-[53rem]/replay:hidden"
          data-testid="time-selection"
        >
          <h3 className="flex flex-wrap items-center justify-between gap-1 text-sm font-semibold">
            <span className="truncate">{aggregate(current)}</span>
            <time className="font-mono text-xs font-normal text-muted-foreground">
              {interval(current)}
            </time>
          </h3>
          <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>{t('timeline.units', { count: current.events.length })}</span>
            <span>
              {t('timeline.loss')}{' '}
              <strong className="text-lg text-foreground tabular-nums">{fmt(current.value)}</strong>
            </span>
          </div>
          {!details && <LossList key={current.key} events={current.events} />}
        </Card>
      </div>
    </div>
  );
}
