import { useEffect, useRef } from 'react';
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
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { clock, fmt, roi, teamName, within, type TimeRange } from './model';
import { Menu, TeamDot, useTimeline } from './presentation';
import { MomentRow, momentListClass, momentRowClass } from './OverviewLayout';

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
    case 'best-trade':
      return {
        title: moment.unit + ' · ' + roi(moment.sorties[0]!),
        detail:
          moment.player +
          ' · ' +
          t('timeline.trade', { cost: fmt(moment.sorties[0]!.cost), value: fmt(moment.value) }),
      };
  }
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
  useEffect(() => {
    const container = list.current;
    const selected = container?.querySelector<HTMLElement>('[aria-pressed=true]');
    if (!container || !selected) return;
    const outer = container.getBoundingClientRect(),
      item = selected.getBoundingClientRect();
    if (item.top < outer.top || item.bottom > outer.bottom)
      container.scrollTop += item.top - outer.top - 8;
  }, [active?.id, player, kind]);
  return (
    <Card size="sm" className="min-w-0 gap-2.5 py-4 @[59rem]/replay:[contain:size]">
      <div className="flex flex-wrap items-center justify-between gap-1 px-4">
        <h3 className="flex items-center gap-2 text-base font-semibold">
          {t('timeline.moments')}
          <span className="min-w-[2ch] text-xs font-normal tabular-nums text-muted-foreground">
            {visible.length}
          </span>
        </h3>
        <div className="flex items-center gap-1">
          <Menu
            className="max-w-30"
            label={t('timeline.filterPlayer')}
            value={player}
            onChange={setPlayer}
            items={[
              ['all', t('timeline.allPlayers')],
              ...data.players.map((p) => [p.id, p.name] as const),
            ]}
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
        </div>
      </div>
      <div
        className="flex flex-wrap items-center gap-1 border-b border-border px-3 pb-2.5"
        role="group"
        aria-label={t('timeline.filterType')}
      >
        {['all', 'turn', 'highlight', 'loss'].map((key) => (
          <Button
            key={key}
            variant={kind === key ? 'secondary' : 'ghost'}
            size="sm"
            className={cn('px-2.5 text-xs', kind !== key && 'text-muted-foreground')}
            aria-pressed={kind === key}
            onClick={() => setKind(key)}
          >
            {t('timeline.' + key)}
          </Button>
        ))}
      </div>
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
          const { title, detail } = momentText(moment, t);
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
                title={
                  <span className="truncate" title={title}>
                    {title}
                  </span>
                }
                detail={
                  <span className="truncate" title={detail}>
                    {detail}
                  </span>
                }
              />
            </button>
          );
        })}
      </div>
    </Card>
  );
}
