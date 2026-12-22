import { ChevronRight } from 'lucide-react';
import { memo } from 'react';
import { cn } from '@/lib/utils';
import { type Death, type Unit, fmt, clock } from './model';
import { UnitName, useTimeline } from './presentation';

const LossRow = memo(function LossRow({
  event,
  selected,
  onSelect,
}: {
  event: Death;
  selected: boolean;
  onSelect: (unit: Unit) => void;
}) {
  return (
    <button
      type="button"
      data-testid="map-loss"
      onClick={() => onSelect(event.victim)}
      className={cn(
        'grid w-full grid-cols-[minmax(0,1fr)_auto_1rem] items-center gap-2 py-2 text-sm hover:bg-foreground/[.04] focus-visible:outline-ring',
        selected && 'bg-foreground/[.07]',
      )}
    >
      <UnitName unit={event.victim} />
      <span className="grid text-right tabular-nums">
        <strong className="font-medium">{fmt(event.victim.cost)}</strong>
        <time className="font-mono text-xs text-muted-foreground">{clock(event.second)}</time>
      </span>
      <ChevronRight className="size-4 text-muted-foreground" />
    </button>
  );
});

export function LossList({ events, onSelect }: { events: Death[]; onSelect?: (u: Unit) => void }) {
  const { openUnit, selected } = useTimeline();
  return (
    <div className="max-h-72 divide-y divide-border overflow-y-auto overscroll-contain">
      {events.map((e) => (
        <LossRow
          key={e.victimId}
          event={e}
          selected={selected === e.victimId}
          onSelect={onSelect ?? openUnit}
        />
      ))}
    </div>
  );
}
