import { cn } from '@/lib/utils';
import { Skeleton } from '@/components/ui/skeleton';

export function LoadingPlot({ className }: { className?: string }) {
  return (
    <div
      aria-hidden
      className={cn(
        'grid min-w-0 grid-cols-[2.25rem_minmax(0,1fr)] grid-rows-[minmax(0,1fr)_1rem] gap-x-2 gap-y-3 py-3',
        className,
      )}
    >
      <div className="flex flex-col items-end justify-between">
        {['w-8', 'w-7', 'w-7', 'w-5.5', 'w-3.5'].map((width, i) => (
          <Skeleton key={i} className={cn('h-2', width)} />
        ))}
      </div>
      <div className="flex flex-col justify-between border-b border-l border-border">
        {[0, 1, 2, 3, 4].map((n) => (
          <div key={n} className="h-px border-t border-dashed border-border/70 last:border-none" />
        ))}
      </div>
      <div className="col-start-2 flex items-center justify-between">
        <Skeleton className="h-2 w-7" />
        {[1, 2, 3, 4].map((n) => (
          <Skeleton key={n} className="h-2 w-7" />
        ))}
      </div>
    </div>
  );
}
