import { useState } from 'react';
import type { TimelineMoment } from '@ba/contracts';
import { LedgerToolbar } from './LedgerLayout';
import { Card } from '@/components/ui/card';
import { KillLedger } from './KillLedger';
import { useTimeline } from './presentation';
import { within, type Death, type TimeRange } from './model';

function DeathRows({
  events,
  range,
  seek,
  grouped,
}: {
  events: Death[];
  range: TimeRange;
  seek: (time: number) => void;
  grouped: boolean;
}) {
  const { openUnit, t } = useTimeline();
  return (
    <div className="min-w-0 px-4 pb-3 @max-[32rem]/replay:px-2">
      {events.length > 0 ? (
        <KillLedger
          events={events}
          grouped={grouped}
          seek={seek}
          onTarget={(unit) => openUnit(unit, range)}
          onAttacker={(unit) => openUnit(unit, range)}
        />
      ) : (
        <p className="py-8 text-center text-sm text-muted-foreground">{t('timeline.noDeaths')}</p>
      )}
    </div>
  );
}

export function TimelineDeaths({
  range,
  moment,
  onSeek,
}: {
  range: TimeRange;
  moment?: TimelineMoment;
  onSeek: (time: number) => void;
}) {
  const { index, t, showLosses, prefs } = useTimeline();
  const [grouped, setGrouped] = prefs.grouped;
  const [all, setAll] = useState(false);
  const period = index.events.filter((e) => within(range, e.second));
  const events = period.filter((e) => {
    if (all || !moment || moment.kind === 'turn') return true;
    if (moment.kind === 'loss') return e.victim.team === moment.team;
    if (moment.eventType === 'best-trade')
      return e.killerId === moment.sorties[0]?.id && !e.friendly;
    return e.killer?.playerId === moment.playerId && !e.friendly;
  });
  const friendly = events.filter((e) => e.friendly).length;
  const unknown = events.filter((e) => !e.killer).length;
  const total = events.reduce((sum, event) => sum + event.victim.cost, 0);
  return (
    <Card size="sm" className="min-w-0 gap-1 pb-1" data-testid="death-records">
      <LedgerToolbar
        range={range}
        count={events.length}
        total={total}
        friendly={friendly}
        unknown={unknown}
        grouped={grouped}
        onGroup={setGrouped}
        event={!!moment && !all}
        onToggle={moment && moment.kind !== 'turn' ? () => setAll((v) => !v) : undefined}
        onShowLosses={() => {
          const name =
            moment && !all
              ? t('timeline.' + moment.eventType) + (moment.playerId ? ' · ' + moment.player : '')
              : t('timeline.allEvent');
          showLosses(
            name,
            events.map((e) => e.victimId),
            range,
          );
        }}
      />
      <DeathRows
        grouped={grouped}
        range={range}
        key={range.start + ':' + range.end + ':' + moment?.id}
        events={events}
        seek={onSeek}
      />
    </Card>
  );
}
