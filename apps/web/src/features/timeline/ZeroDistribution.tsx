import { useTeamColors } from '@/lib/team-colors';
import { cn } from '@/lib/utils';
import { controlShapeClasses } from '@/lib/surfaces';
import { useRef } from 'react';
import { ChevronRight } from 'lucide-react';
import { Dialog } from '@/components/ui';
import { Button } from '@/components/ui/button';
import { TeamDot, UnitName, useTimeline } from './presentation';
import { fmt, lostInRange, unitState, type TradePoint, type Unit } from './model';

export function ZeroDistribution({
  points,
  select,
}: {
  points: TradePoint[];
  select: (point: TradePoint) => void;
}) {
  const { teamBackground } = useTeamColors();
  const { t, range, openUnit, prefs, inspect, selected } = useTimeline();
  const [group, setGroup] = prefs.zeroGroup;
  const offsets = useRef(new Map<string, number>());
  const scroll = (key: string) => ({
    ref: (node: HTMLDivElement | null) => {
      if (node) node.scrollTop = offsets.current.get(key) ?? 0;
    },
    onScroll: (event: React.UIEvent<HTMLDivElement>) => {
      offsets.current.set(key, event.currentTarget.scrollTop);
    },
  });
  if (!points.length) return null;
  const zero = points.flatMap((p) => p.units);
  const buckets: Record<string, Unit[]> = {};
  const net = prefs.tradeMetric[0] === 'net';
  for (const unit of zero) {
    const lost = lostInRange(unit, range);
    const state = lost && net ? 'even' : unit.death !== null && !lost ? 'outside' : unitState(unit);
    (buckets[state] ??= []).push(unit);
  }
  const statuses = ['lost', 'even', 'returned', 'alive', 'outside'].map(
    (k) =>
      buckets[k] && (
        <Button
          key={k}
          variant="ghost"
          size="sm"
          className="gap-1 px-2 text-xs font-normal"
          onClick={() => setGroup(k)}
        >
          <span className="text-muted-foreground">{t('timeline.' + k)}</span>
          <strong className="tabular-nums">{fmt(buckets[k]!.length)}</strong>
          <ChevronRight className="size-3" />
        </Button>
      ),
  );
  const label = t(net ? 'timeline.zeroNet' : 'timeline.zeroKills');
  const cost = points.find((p) => p.key === group);
  const units = cost?.units ?? (group ? buckets[group] : undefined);
  const title = cost
    ? t('timeline.cost') + ' ' + fmt(cost.cost)
    : units
      ? t('timeline.' + group)
      : '';
  const largest = points.reduce((max, p) => Math.max(max, p.units.length), 1);
  return (
    <div
      className="flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-border pt-2 text-xs"
      data-testid="zero-summary"
    >
      <h4 className="mr-1 font-semibold">
        {label} · {fmt(zero.length)}
      </h4>
      {statuses}
      <Button size="sm" variant="link" className="px-1 text-xs" onClick={() => setGroup('all')}>
        {t('timeline.zeroCosts')}
      </Button>
      {group && !inspect && (
        <Dialog
          open
          title={[label, title, fmt(units?.length ?? zero.length)].filter(Boolean).join(' · ')}
          onBack={units ? () => setGroup('all') : undefined}
          onClose={() => {
            offsets.current.clear();
            setGroup(null);
          }}
        >
          {units ? (
            <div
              key={group}
              {...scroll(group)}
              data-testid="zero-units"
              className="max-h-[55vh] divide-y divide-border overflow-y-auto px-3 text-sm"
            >
              {units.map((u) => (
                <button
                  key={u.id}
                  aria-current={selected === u.id}
                  className="grid w-full grid-cols-[minmax(0,1fr)_auto_1rem] items-center gap-2 px-1 py-2.5 text-left hover:bg-muted focus-visible:outline-ring aria-current:bg-muted"
                  onClick={() => openUnit(u)}
                >
                  <UnitName unit={u} />
                  <span className="text-right text-xs tabular-nums">
                    {t('timeline.cost')} {fmt(u.cost)}
                    <br />
                    <span className="font-mono text-muted-foreground">#{u.netId}</span>
                  </span>
                  <ChevronRight className="size-4" />
                </button>
              ))}
            </div>
          ) : (
            <div className="grid min-w-0 gap-2 px-3 pb-3 text-sm">
              <div className="flex flex-wrap gap-1">{statuses}</div>
              <div className="flex flex-wrap items-center gap-2 px-1 text-xs text-muted-foreground">
                <strong className="mr-auto font-medium">{t('timeline.zeroCosts')}</strong>
                <TeamDot team={0} />
                Alpha
                <TeamDot team={1} />
                Bravo
              </div>
              <div
                className="max-h-[48vh] divide-y divide-border overflow-y-auto"
                data-testid="zero-costs"
                {...scroll('all')}
              >
                {points.map((point) => {
                  const alpha = point.units.filter((u) => u.team === 0).length,
                    bravo = point.units.length - alpha;
                  return (
                    <button
                      key={point.key}
                      data-cost={point.cost}
                      className={cn(
                        controlShapeClasses,
                        'grid min-h-11 w-full grid-cols-[3rem_minmax(0,1fr)_auto_1rem] items-center gap-3 px-1 text-left tabular-nums hover:bg-muted focus-visible:outline-ring',
                      )}
                      onClick={() => {
                        select(point);
                        setGroup(point.key);
                      }}
                    >
                      <strong className="font-mono font-medium">
                        <span className="sr-only">{t('timeline.cost')} </span>
                        {fmt(point.cost)}
                      </strong>
                      <span
                        className="flex h-2 overflow-hidden rounded-full bg-foreground/5"
                        aria-hidden
                      >
                        {[alpha, bravo].map((count, team) => (
                          <span
                            key={team}
                            className={teamBackground(team)}
                            style={{ width: (count / largest) * 100 + '%' }}
                          />
                        ))}
                      </span>
                      <span className="flex items-center gap-1.5 text-xs">
                        <TeamDot team={0} />
                        <span className="sr-only">Alpha</span>
                        {alpha}
                        <TeamDot team={1} />
                        <span className="sr-only">Bravo</span>
                        {bravo}
                        <strong className="w-7 text-right">{point.units.length}</strong>
                      </span>
                      <ChevronRight className="size-4" />
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </Dialog>
      )}
    </div>
  );
}
