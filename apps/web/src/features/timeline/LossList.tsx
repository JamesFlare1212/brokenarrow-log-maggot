import { ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { type Death, type Unit, fmt, clock } from './model';
import { UnitName, useTimeline } from './presentation';

export function LossList({ events, onSelect }: { events: Death[]; onSelect?: (u: Unit) => void }) {
  const { openUnit, selected } = useTimeline();
  return (
    <div className="max-h-72 divide-y divide-border overflow-y-auto overscroll-contain">
      {events.map((e) => (
        <button
          type="button"
          key={e.victimId}
          data-testid="map-loss"
          onClick={() => (onSelect ?? openUnit)(e.victim)}
          className={cn(
            'grid w-full grid-cols-[minmax(0,1fr)_auto_1rem] items-center gap-2 py-2 text-sm hover:bg-foreground/[.04] focus-visible:outline-ring',
            selected === e.victimId && 'bg-foreground/[.07]',
          )}
        >
          <UnitName unit={e.victim} />
          <span className="grid text-right tabular-nums">
            <strong className="font-medium">{fmt(e.victim.cost)}</strong>
            <time className="font-mono text-xs text-muted-foreground">{clock(e.second)}</time>
          </span>
          <ChevronRight className="size-4 text-muted-foreground" />
        </button>
      ))}
    </div>
  );
}
