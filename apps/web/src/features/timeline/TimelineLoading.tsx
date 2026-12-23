import { cn } from '@/lib/utils';
import { ChevronLeft, ChevronRight, ChevronDown, Focus, Table2, X, ZoomIn } from 'lucide-react';
import { Tabs } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { LoadingStatus } from '@/components/LoadingState';
import { lossStep, plotLayout } from './plot-layout';
import {
  contributorClass,
  MomentRow,
  overviewGridClass,
  PlotCard,
  MomentsCard,
  momentListClass,
  momentRowClass,
  PlotTotals,
} from './OverviewLayout';
import { clock, timeTicks } from './model';
import { useI18n } from '@/hooks/useI18n';
import { TeamDot, useWidth } from './presentation';
import { LedgerLoading } from './LedgerLayout';
import { TimelineToolbar } from './TimelineToolbar';

function WaitingAxes({ duration }: { duration?: number | null }) {
  const { t } = useI18n();
  const { ref, width } = useWidth();
  const { left, right, top, bottom, inner, height, lossTop, lossBottom } = plotLayout(width);
  const ticks = duration && duration > 0 ? timeTicks({ start: 0, end: duration }, inner) : [0];
  return (
    <div ref={ref} className="relative min-w-0">
      <svg
        data-testid="timeline-wait-plot"
        width="100%"
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        className="block fill-muted-foreground text-[11px] tabular-nums"
      >
        {[0, 0.2, 0.4, 0.6, 0.8, 1].map((k, i) => (
          <g key={k} transform={`translate(0 ${bottom - k * (bottom - top)})`}>
            <path
              data-testid={k === 0 ? 'waiting-value-baseline' : undefined}
              d={`M${left},0H${right}`}
              stroke="var(--foreground)"
              opacity={k === 0 ? 0.26 : 0.1}
              strokeDasharray={k === 0 ? undefined : '3 3'}
            />
            {i === 0 ? (
              <text x={left - 9} textAnchor="end" dy="0.34em">
                0
              </text>
            ) : (
              <rect
                x={left - 9 - (22 + 2 * i)}
                y={-3.5}
                height={7}
                width={22 + 2 * i}
                rx="3.5"
                fill="var(--foreground)"
                opacity=".10"
              />
            )}
          </g>
        ))}
        {ticks.map((tick, i) => {
          const x = left + (inner * tick) / (duration || 1);
          return (
            <g key={tick}>
              {i > 0 && i < ticks.length - 1 && (
                <path d={`M${x},${top}V${bottom}`} stroke="var(--foreground)" opacity=".055" />
              )}
              <text
                x={x}
                y={lossBottom + 19}
                textAnchor={i === 0 ? 'start' : i === ticks.length - 1 ? 'end' : 'middle'}
              >
                {clock(tick)}
              </text>
            </g>
          );
        })}
        {duration ? (
          <text x={left} y={bottom + 43}>
            {t('timeline.lossBand', { step: lossStep(duration) })}
          </text>
        ) : (
          <rect x={left} y={bottom + 35} width="76" height="9" rx="4" opacity=".15" />
        )}
        <rect x={left - 36} y={lossTop - 3} width="27" height="7" rx="3.5" opacity=".2" />
        <text x={left - 9} textAnchor="end" y={lossBottom}>
          0
        </text>
        <path
          data-testid="waiting-loss-baseline"
          d={`M${left} ${lossBottom}H${right}`}
          stroke="var(--foreground)"
          opacity=".16"
        />
        <path
          d={`M${left} ${lossTop}H${right}`}
          stroke="var(--foreground)"
          strokeDasharray="3 3"
          opacity=".08"
        />
      </svg>
    </div>
  );
}
function PlotLoading({ duration }: { duration?: number | null }) {
  const { t } = useI18n();
  return (
    <PlotCard
      heading={
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
          <div className="min-w-0 flex-[1_1_15rem] space-y-1.5">
            <div className="flex h-4 items-center gap-2.5">
              <Skeleton className="h-2.5 w-15" />
              <Skeleton className="h-2.5 w-23" />
              <Skeleton className="h-2.5 w-20" />
            </div>
            <div className="flex h-[1.55rem] items-center @max-[33rem]/replay:h-[1.375rem]">
              <Skeleton className="h-4 w-4/5 max-w-72" />
            </div>
            <div className="flex h-[1.32rem] items-center @max-[31rem]/replay:[&:lang(en)]:h-[2.64rem]">
              <Skeleton className="h-3 w-3/5 max-w-60" />
            </div>
          </div>
          <div className="flex items-center gap-1">
            <Button disabled size="icon-sm" variant="ghost" className="@[59rem]/replay:hidden">
              <ChevronLeft />
            </Button>
            <Button disabled size="icon-sm" variant="ghost" className="@[59rem]/replay:hidden">
              <ChevronRight />
            </Button>
            <Button disabled size="sm" variant="outline">
              <Focus data-icon="inline-start" />
              {t('timeline.zoom')}
            </Button>
            <Button disabled size="icon-sm" variant="ghost">
              <X />
            </Button>
          </div>
        </div>
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1">
          {['value', 'difference', 'change'].map((key) => (
            <Button
              disabled
              key={key}
              size="sm"
              variant={key === 'value' ? 'secondary' : 'ghost'}
              className="px-2.5 text-[13px]"
            >
              {t('timeline.metric.' + key)}
            </Button>
          ))}
        </div>
        <Button disabled size="sm" variant="ghost" className="text-xs text-muted-foreground">
          <Table2 data-icon="inline-start" />
          {t('timeline.minuteData')}
        </Button>
      </div>
      <PlotTotals />
      <WaitingAxes duration={duration} />
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-1 text-xs text-muted-foreground @max-[34rem]/replay:flex-col @max-[34rem]/replay:items-start">
        <span className="inline-flex items-center gap-1.5">
          <ZoomIn className="size-3.5" />
          <span className="@max-[34rem]/replay:hidden">{t('timeline.hint')}</span>
          <span className="hidden @max-[34rem]/replay:inline">{t('timeline.tap')}</span>
        </span>
        <div className="flex h-4 items-center">
          <Skeleton className="h-2.5 w-40" />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-border pt-3 text-xs">
        <div className="grid min-w-0 flex-[1_1_16rem] grid-cols-[auto_repeat(3,1fr)] items-center gap-x-3 gap-y-1.5 text-right tabular-nums">
          <span className="text-left font-medium">{t('timeline.flows')}</span>
          {['deployed', 'loss', 'returned'].map((k) => (
            <span key={k} className="text-muted-foreground">
              {t('timeline.' + k)}
            </span>
          ))}
          {[0, 1].map((i) => (
            <div className="contents" key={i}>
              <span className="inline-flex items-center gap-1.5">
                <TeamDot team={i} />
                {i ? 'Bravo' : 'Alpha'}
              </span>
              {[1, 2, 3].map((n) => (
                <Skeleton className="h-2.5 w-8 justify-self-end" key={n} />
              ))}
            </div>
          ))}
        </div>
        <div className={cn(contributorClass, 'grid gap-1')}>
          <span className="text-xs text-muted-foreground">{t('timeline.highest')}</span>
          <div className="flex h-5 items-center justify-between">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-3 w-9" />
          </div>
          <div className="flex h-4 items-center">
            <Skeleton className="h-2.5 w-16" />
          </div>
        </div>
      </div>
    </PlotCard>
  );
}
function MomentsLoading() {
  const { t } = useI18n();
  return (
    <MomentsCard
      controls={
        <>
          <Button size="sm" variant="outline" className="min-w-0 max-w-30" disabled>
            <span className="truncate">{t('timeline.allPlayers')}</span>
            <ChevronDown data-icon="inline-end" />
          </Button>
          <Button size="icon-sm" variant="ghost" disabled>
            <ChevronLeft />
          </Button>
          <Button size="icon-sm" variant="ghost" disabled>
            <ChevronRight />
          </Button>
        </>
      }
    >
      <div data-testid="waiting-moment-list" className={momentListClass}>
        {[
          ['w-[55%]', 'w-[73%]'],
          ['w-[75%]', 'w-[93%]'],
          ['w-[66%]', 'w-[84%]'],
          ['w-[58%]', 'w-[76%]'],
          ['w-[77%]', 'w-[95%]'],
          ['w-[48%]', 'w-[66%]'],
          ['w-[73%]', 'w-[91%]'],
          ['w-[60%]', 'w-[78%]'],
          ['w-[52%]', 'w-[70%]'],
        ].map(([title, detail], i) => (
          <div key={i} className={momentRowClass + ' border-transparent'}>
            <MomentRow
              time={<Skeleton className="h-2.5 w-8" />}
              icon={<Skeleton className="size-4" />}
              type={
                <>
                  <Skeleton className="size-2 rounded-full [corner-shape:round]" />
                  <Skeleton className="h-2.5 w-12" />
                </>
              }
              title={<Skeleton className={cn('h-3 max-w-40', title)} />}
              detail={<Skeleton className={cn('h-2.5 max-w-52', detail)} />}
            />
          </div>
        ))}
      </div>
    </MomentsCard>
  );
}

export function TimelineLoading({ duration }: { duration?: number | null }) {
  return (
    <div
      className="@container/replay min-w-0 [&_button:disabled]:opacity-80"
      data-testid="timeline-loading"
      aria-busy
    >
      <LoadingStatus />
      <Tabs value="overview" className="min-w-0 gap-3.5" aria-hidden>
        <TimelineToolbar />
        <div className={overviewGridClass}>
          <PlotLoading duration={duration} />
          <MomentsLoading />
        </div>
        <LedgerLoading />
      </Tabs>
    </div>
  );
}
