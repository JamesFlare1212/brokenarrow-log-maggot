import { useLayoutEffect, useRef } from 'react';
import {
  ArrowLeftRight,
  ChevronRight,
  Crosshair,
  ShieldOff,
  Star,
  ChevronLeft,
} from 'lucide-react';
import type { TimelineMoment } from '@ba/contracts';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { clock, fmt, roi, teamName, within, type TimeRange } from './model';
import { PlayerMenu, TeamDot, useTimeline } from './presentation';
import { MomentsCard, MomentRow, momentListClass, momentRowClass } from './OverviewLayout';

const icons = {
  'turning-point': ArrowLeftRight,
  'kill-streak': Crosshair,
  'loss-burst': ShieldOff,
  'best-trade': Star,
};
function momentText(moment: TimelineMoment, t: ReturnType<typeof useTimeline>['t']) {
  const side = teamName(moment.team);
  switch (moment.eventType) {
    case 'turning-point':
      return {
        title: t('timeline.takesLead', { side, value: fmt(Math.abs(moment.to!)) }),
        detail: t('timeline.reversal', {
          start: fmt(Math.abs(moment.from!)),
          value: fmt(moment.value),
        }),
      };
    case 'kill-streak':
      return {
        title: moment.player,
        detail: t('timeline.streak', { count: moment.sorties.length, value: fmt(moment.value) }),
      };
    case 'loss-burst':
      return {
        title: t('timeline.heavyLoss', { side, value: fmt(moment.value) }),
        detail: t('timeline.lostUnits', { count: moment.sorties.length }),
      };
    case 'best-trade': {
      const unit = moment.sorties[0]!;
      return {
        title: moment.unit,
        titleMetric: roi(unit),
        detail: moment.player,
        detailMetric: t('timeline.trade', { cost: fmt(unit.cost), value: fmt(moment.value) }),
      };
    }
  }
}

function MomentLabel({ text, metric }: { text: string; metric?: string }) {
  return (
    <span
      className="flex min-w-0 items-baseline gap-1"
      title={metric ? text + ' · ' + metric : text}
    >
      <span className="truncate">{text}</span>
      {metric && <span className="max-w-full shrink-0 truncate"> · {metric}</span>}
    </span>
  );
}

export function inWindow(moment: TimelineMoment, range: TimeRange) {
  return within(range, moment.start) && within(range, moment.end);
}
export function EventMarkers({
  moments,
  active,
  onSelect,
}: {
  moments: TimelineMoment[];
  active: TimelineMoment | undefined;
  onSelect: (value: TimelineMoment) => void;
}) {
  const {
    t,
    data,
    full,
    clear,
    eventFilter: { kind, player },
    setEventFilter,
  } = useTimeline();
  const setPlayer = (player: string) => setEventFilter((v) => ({ ...v, player }));
  const setKind = (kind: string) => setEventFilter((v) => ({ ...v, kind }));
  const list = useRef<HTMLDivElement>(null);
  const visible = moments.filter(
    (m) =>
      (kind === 'all' || m.kind === kind) &&
      (player === 'all' || m.playerId === player || m.sorties.some((u) => u.playerId === player)),
  );
  const offset = visible.findIndex((m) => m.id === active?.id);
  useLayoutEffect(() => {
    const container = list.current;
    const selected = container?.querySelector<HTMLElement>('[aria-pressed=true]');
    if (!container || !selected) return;
    const reveal = () => {
      const outer = container.getBoundingClientRect();
      const item = selected.getBoundingClientRect();
      if (item.top < outer.top) container.scrollTop += item.top - outer.top;
      else if (item.bottom > outer.bottom) container.scrollTop += item.bottom - outer.bottom;
    };
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(container);
    return () => observer.disconnect();
  }, [active?.id, player, kind]);
  return (
    <MomentsCard
      count={visible.length}
      kind={kind}
      onKindChange={setKind}
      controls={
        <>
          <PlayerMenu
            className="max-w-30"
            label={t('timeline.filterPlayer')}
            value={player}
            onChange={setPlayer}
            players={data.players}
          />
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={t('timeline.prev')}
            disabled={!visible.length}
            onClick={() => onSelect(visible[offset <= 0 ? visible.length - 1 : offset - 1]!)}
          >
            <ChevronLeft />
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={t('timeline.next')}
            disabled={!visible.length}
            onClick={() => onSelect(visible[(offset + 1) % visible.length]!)}
          >
            <ChevronRight />
          </Button>
        </>
      }
    >
      {!full && (
        <p className="px-4 text-xs text-muted-foreground">{t('timeline.completeMoments')}</p>
      )}
      <div
        ref={list}
        data-testid="moment-list"
        className={momentListClass}
        role="region"
        aria-label={t('timeline.moments')}
        tabIndex={0}
      >
        {!visible.length && (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 px-3 py-6 text-sm text-muted-foreground">
            {t('timeline.noMoments')}
            {(!full || player !== 'all' || kind !== 'all') && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  clear();
                  setKind('all');
                  setPlayer('all');
                }}
              >
                {t('timeline.reset')}
              </Button>
            )}
          </div>
        )}
        {visible.map((moment) => {
          const Icon = icons[moment.eventType],
            chosen = active?.id === moment.id;
          const { title, detail, titleMetric, detailMetric } = momentText(moment, t);
          return (
            <button
              key={moment.id}
              data-testid="moment"
              aria-pressed={chosen}
              onClick={() => onSelect(moment)}
              className={cn(
                momentRowClass,
                'group transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring',
                chosen
                  ? 'border-foreground/25 bg-foreground/[.075] shadow-xs'
                  : 'border-transparent hover:bg-foreground/[.035]',
              )}
            >
              <MomentRow
                time={clock(moment.start)}
                icon={
                  <Icon
                    className={cn('size-4', chosen ? 'text-foreground' : 'text-muted-foreground')}
                    aria-hidden
                  />
                }
                type={
                  <>
                    <TeamDot team={moment.team} />
                    {t('timeline.' + moment.eventType)}
                    <ChevronRight
                      className={cn(
                        'ml-auto size-3.5',
                        !chosen && 'opacity-0 group-hover:opacity-70',
                      )}
                    />
                  </>
                }
                title={<MomentLabel text={title} metric={titleMetric} />}
                detail={<MomentLabel text={detail} metric={detailMetric} />}
              />
            </button>
          );
        })}
      </div>
    </MomentsCard>
  );
}
