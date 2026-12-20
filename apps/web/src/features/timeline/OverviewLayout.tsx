import { cn } from '@/lib/utils';
import { contentShapeClasses } from '@/lib/surfaces';
import type { ReactNode } from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import { useI18n } from '@/hooks/useI18n';
import { ink, teamName } from './model';
import { TeamDot } from './presentation';

export const momentListClass =
  'flex max-h-80 min-h-0 flex-col gap-1 overflow-y-auto overscroll-contain px-2 [scrollbar-gutter:stable] @[59rem]/replay:max-h-none @[59rem]/replay:h-0 @[59rem]/replay:flex-1';
export const contributorClass = cn(
  contentShapeClasses,
  'min-w-0 flex-[1_1_12rem] bg-foreground/[.035] px-3 py-2',
);
export const momentRowClass = cn(
  contentShapeClasses,
  'grid w-full shrink-0 grid-cols-[2.8rem_minmax(0,1fr)] items-start gap-2.5 border p-2.5 text-left',
);
export function MomentRow({
  time,
  icon,
  type,
  title,
  detail,
}: {
  time: ReactNode;
  icon: ReactNode;
  type: ReactNode;
  title: ReactNode;
  detail: ReactNode;
}) {
  return (
    <>
      <span className="flex flex-col items-center gap-2">
        <span className="inline-flex h-4 items-center font-mono text-xs tabular-nums text-muted-foreground">
          {time}
        </span>
        {icon}
      </span>
      <span className="grid min-w-0 gap-1">
        <span className="flex h-4 items-center gap-1.5 text-xs text-muted-foreground">{type}</span>
        <span className="flex h-5 items-center font-semibold">{title}</span>
        <span className="flex h-4 items-center text-xs text-muted-foreground">{detail}</span>
      </span>
    </>
  );
}

export function PlotTotals({ values, difference }: { values?: string[]; difference?: string }) {
  const { t } = useI18n();
  return (
    <div
      className="flex min-w-0 flex-wrap items-center gap-x-6 gap-y-1 px-1 tabular-nums @max-[23rem]/replay:gap-x-3"
      data-testid="plot-totals"
    >
      {[0, 1].map((side) => (
        <div key={side} className="flex items-baseline gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <TeamDot team={side} />
            {teamName(side)}
          </span>
          <strong
            className="inline-block min-w-[5.5ch] text-[1.45rem] leading-tight font-semibold tracking-tight @max-[33rem]/replay:text-lg"
            style={{ color: ink(side) }}
          >
            {values?.[side] ?? <Skeleton className="inline-block h-[.77em] w-[5ch]" />}
          </strong>
        </div>
      ))}
      <span className="ml-auto whitespace-nowrap text-xs text-muted-foreground">
        {t('timeline.gap')}{' '}
        <strong className="ml-1 inline-block min-w-[6ch] text-right text-base font-semibold text-foreground">
          {difference ?? <Skeleton className="inline-block h-[.77em] w-[5.5ch]" />}
        </strong>
      </span>
    </div>
  );
}
