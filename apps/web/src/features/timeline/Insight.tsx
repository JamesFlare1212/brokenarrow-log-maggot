import { cn } from '@/lib/utils';
import { contributorClass } from './OverviewLayout';
import { ArrowUpRight, ChevronRight, Focus, X, ChevronLeft } from 'lucide-react';
import type { TimelineMoment } from '@ba/contracts';
import { Button } from '@/components/ui/button';
import { TeamDot, useTimeline, RangeText } from './presentation';
import { fmt, ink, roi, teamName, within, signed, valueFlow, type Unit } from './model';

export function Insight({
  moment,
  onZoom,
  onClear,
  onStep,
}: {
  moment: TimelineMoment;
  onZoom: () => void;
  onClear: () => void;
  onStep: (step: number) => void;
}) {
  const { t, data, locale } = useTimeline();
  const flow =
    moment.kind === 'turn'
      ? valueFlow(data.sorties, { ...moment, openStart: true }, moment.team)
      : null;
  const side = teamName(moment.team);
  const title =
    moment.kind === 'turn'
      ? t('timeline.turnTitle', {
          side,
          start: fmt(Math.abs(moment.from!)),
          end: fmt(Math.abs(moment.to!)),
        })
      : moment.kind === 'loss'
        ? t('timeline.lossTitle', { side, count: moment.sorties.length, value: fmt(moment.value) })
        : moment.eventType === 'best-trade'
          ? t('timeline.tradeTitle', {
              unit: moment.unit,
              player: moment.player,
              roi: roi(moment.sorties[0]!),
            })
          : t('timeline.streakTitle', {
              player: moment.player,
              count: moment.sorties.length,
              value: fmt(moment.value),
            });
  return (
    <div
      lang={locale}
      className="flex min-w-0 flex-wrap items-center justify-between gap-2 border-b border-border pb-3"
      data-testid="selected-moment"
    >
      <div className="min-w-0 flex-[1_1_15rem] space-y-1.5">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-medium">
          <span className="inline-flex items-center gap-1.5">
            <TeamDot team={moment.team} />
            {t('timeline.' + moment.eventType)}
          </span>
          <span className="text-muted-foreground">
            <RangeText range={moment} />
          </span>
          {moment.kind === 'turn' && (
            <span
              className="inline-flex items-center gap-0.5 font-semibold tabular-nums"
              style={{ color: ink(moment.team) }}
            >
              <ArrowUpRight className="size-3.5" />
              {t('timeline.swing', { value: fmt(moment.value) })}
            </span>
          )}
        </div>
        <h3 className="text-[1.125rem] leading-snug font-semibold tracking-tight wrap-anywhere @max-[33rem]/replay:text-base">
          {title}
        </h3>
        {flow && (
          <p
            className="text-[13px] leading-relaxed text-muted-foreground @max-[31rem]/replay:[&:lang(en)]:min-h-[2lh]"
            data-testid="swing-driver"
          >
            <strong className="font-medium text-foreground">
              {t('timeline.driver.' + flow.driver.key)}
            </strong>
            {' · '}
            {t(
              flow.net > 0 && flow.net >= flow.driver.value
                ? 'timeline.portion'
                : 'timeline.contribution',
              {
                value: fmt(flow.driver.value),
                ratio: Math.round((100 * flow.driver.value) / Math.max(1, flow.net)),
              },
            )}
          </p>
        )}
      </div>
      <div className="flex items-center gap-1">
        <Button
          size="icon-sm"
          className="@[59rem]/replay:hidden"
          variant="ghost"
          aria-label={t('timeline.prev')}
          onClick={() => onStep(-1)}
        >
          <ChevronLeft />
        </Button>
        <Button
          size="icon-sm"
          className="@[59rem]/replay:hidden"
          variant="ghost"
          aria-label={t('timeline.next')}
          onClick={() => onStep(1)}
        >
          <ChevronRight />
        </Button>
        <Button size="sm" variant="outline" onClick={onZoom}>
          <Focus data-icon="inline-start" />
          {t('timeline.zoom')}
        </Button>
        <Button
          size="icon-sm"
          variant="ghost"
          onClick={onClear}
          aria-label={t('timeline.clearMoment')}
        >
          <X />
        </Button>
      </div>
    </div>
  );
}

export function Contributions({ moment }: { moment: TimelineMoment }) {
  const { data, index, t, openUnit } = useTimeline();
  const interval = { start: moment.start, end: moment.end, openStart: moment.kind === 'turn' };
  const hasGaps = data.sorties.some((u) => u.refunded && u.returnedAt === null);
  const matches = (unit: Unit) =>
    moment.kind === 'turn'
      ? unit.team === moment.team
      : moment.kind === 'loss'
        ? unit.team !== moment.team
        : moment.eventType === 'best-trade'
          ? unit.id === moment.sorties[0]?.id
          : unit.playerId === moment.playerId;
  const values = new Map<Unit, number>();
  for (const e of index.events) {
    if (e.killer && !e.friendly && matches(e.killer) && within(interval, e.second))
      values.set(e.killer, (values.get(e.killer) ?? 0) + e.victim.cost);
  }
  const top = [...values].sort((a, b) => b[1] - a[1])[0];
  const { rows, factors } = valueFlow(data.sorties, interval, moment.team);
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-border pt-3 text-xs">
      {moment.kind === 'turn' && (
        <div className="grid min-w-0 flex-[1_1_16rem] grid-cols-[auto_repeat(3,1fr)] items-center gap-x-3 gap-y-1.5 text-right tabular-nums">
          <span className="text-left font-medium">{t('timeline.flows')}</span>
          {['deployed', 'loss', 'returned'].map((k) => (
            <span key={k} className="text-muted-foreground">
              {t('timeline.' + k)}
            </span>
          ))}
          {rows.map((row) => (
            <div key={row.team} className="contents" data-testid="flow">
              <span className="inline-flex items-center gap-1.5">
                <TeamDot team={row.team} />
                {teamName(row.team)}
              </span>
              <span>{signed(row.deploy)}</span>
              <span>{row.loss ? '−' + fmt(row.loss) : '0'}</span>
              <span>{row.refund ? '−' + fmt(row.refund) : hasGaps ? '—' : '0'}</span>
            </div>
          ))}
          <span className="text-left font-medium">{t('timeline.net')}</span>
          {factors.map((item) => (
            <span key={item.key} className="font-semibold">
              {hasGaps && item.key === 'refund' && !item.value ? '—' : signed(item.value)}
            </span>
          ))}
        </div>
      )}
      {top && (
        <button
          data-testid="top-contributor"
          className={cn(
            contributorClass,
            'flex items-center justify-between gap-2 text-left hover:bg-foreground/[.07] focus-visible:outline-ring',
          )}
          onClick={() => openUnit(top[0], interval)}
        >
          <span className="grid min-w-0 gap-1">
            <span className="text-xs text-muted-foreground">{t('timeline.highest')}</span>
            <strong className="truncate text-sm font-semibold">{top[0].unit}</strong>
            <span className="truncate">{top[0].player}</span>
          </span>
          <span className="inline-flex items-center gap-1 font-semibold tabular-nums text-success">
            +{fmt(top[1])}
            <ChevronRight className="size-3.5" />
          </span>
        </button>
      )}
    </div>
  );
}
