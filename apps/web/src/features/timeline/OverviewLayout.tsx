import { useTeamColors } from '@/lib/team-colors';
import { cn } from '@/lib/utils';
import { contentShapeClasses } from '@/lib/surfaces';
import type { ReactNode } from 'react';
import { ZoomIn } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useI18n } from '@/hooks/useI18n';
import { TeamLabel } from './presentation';

export const overviewGridClass =
  'grid min-w-0 gap-3.5 text-sm @[59rem]/replay:grid-cols-[minmax(0,1fr)_minmax(19rem,29%)] @[59rem]/replay:grid-rows-[auto_1fr] @[59rem]/replay:gap-y-3';

const overviewCardClass =
  'min-w-0 gap-3 pt-4 @[59rem]/replay:row-span-2 @[59rem]/replay:grid @[59rem]/replay:grid-cols-1 @[59rem]/replay:grid-rows-subgrid';

export function PlotCard({ heading, children }: { heading?: ReactNode; children: ReactNode }) {
  const { locale } = useI18n();
  return (
    <Card lang={locale} className={cn(overviewCardClass, 'px-5 pb-4 @max-[34rem]/replay:px-3')}>
      {heading}
      <div className="flex min-w-0 flex-col gap-3 only:row-span-2">{children}</div>
    </Card>
  );
}

export function MomentsCard({
  count,
  controls,
  kind = 'all',
  onKindChange,
  children,
}: {
  count?: number;
  controls: ReactNode;
  kind?: string;
  onKindChange?: (kind: string) => void;
  children: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <Card
      size="sm"
      className={cn(
        overviewCardClass,
        '[--moment-inset:calc(var(--card-inner-radius)-var(--radius-content))] pb-(--moment-inset)',
      )}
    >
      <div
        data-testid="moment-header"
        className="flex flex-col justify-center gap-3 border-b border-border pb-3 @[59rem]/replay:gap-3.5 @[59rem]/replay:pt-0.5 @[59rem]/replay:pb-3.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-1 px-4">
          <h3 className="flex items-center gap-2 text-base font-semibold">
            {t('timeline.moments')}
            <span className="inline-flex min-w-[2ch] items-center text-xs font-normal tabular-nums text-muted-foreground">
              {count ?? <Skeleton className="h-3 w-[2ch]" />}
            </span>
          </h3>
          <div className="flex items-center gap-1">{controls}</div>
        </div>
        <div
          className="flex flex-wrap items-center gap-1 px-3"
          role="group"
          aria-label={t('timeline.filterType')}
        >
          {['all', 'turn', 'highlight', 'loss'].map((key) => (
            <Button
              key={key}
              disabled={!onKindChange}
              variant={kind === key ? 'secondary' : 'ghost'}
              size="sm"
              className={cn('px-2.5 text-xs', kind !== key && 'text-muted-foreground')}
              aria-pressed={kind === key}
              onClick={() => onKindChange?.(key)}
            >
              {t('timeline.' + key)}
            </Button>
          ))}
        </div>
      </div>
      <div className="@container/moments flex min-h-0 flex-col gap-2.5 @[59rem]/replay:[contain:size]">
        {children}
      </div>
    </Card>
  );
}

export const momentListClass = cn(
  'flex min-h-0 flex-col gap-1 overflow-y-auto overscroll-contain ps-(--moment-inset) [scrollbar-gutter:stable]',
  '[--moment-page:--spacing(80)] [--moment-rows:4] max-h-(--moment-page)',
  '@[59rem]/replay:[--moment-page:100%] @[59rem]/replay:[--moment-rows:7] @[59rem]/replay:flex-1',
);
export const contributorClass = cn(
  contentShapeClasses,
  'min-w-0 flex-[1_1_12rem] bg-foreground/[.035] px-3 py-2',
);
export const momentRowClass = cn(
  contentShapeClasses,
  'grid w-[calc(100cqi-2*var(--moment-inset))] max-w-full shrink-0 grid-cols-[2.8rem_minmax(0,1fr)] content-center items-start gap-2.5 border px-2.5 py-1 text-left',
  'basis-[calc((var(--moment-page)+var(--spacing))/var(--moment-rows)-var(--spacing))]',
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
      <span className="grid min-w-0 grid-cols-1 gap-1">
        <span className="flex h-4 items-center gap-1.5 text-xs text-muted-foreground">{type}</span>
        <span className="flex h-5 items-center font-semibold">{title}</span>
        <span className="flex h-4 items-center text-xs text-muted-foreground">{detail}</span>
      </span>
    </>
  );
}

export function PlotTotals({ values, difference }: { values?: string[]; difference?: string }) {
  const { teamText } = useTeamColors();
  const { t } = useI18n();
  return (
    <div
      className="flex min-w-0 flex-wrap items-center gap-x-6 gap-y-1 px-1 tabular-nums @max-[23rem]/replay:gap-x-3"
      data-testid="plot-totals"
    >
      {[0, 1].map((side) => (
        <div key={side} className="flex items-baseline gap-2">
          <span className="text-xs font-medium">
            <TeamLabel team={side} />
          </span>
          <strong
            className={cn(
              'inline-block min-w-[5.5ch] text-[1.45rem] leading-tight font-semibold tracking-tight @max-[33rem]/replay:text-lg',
              teamText(side),
            )}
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

export function PlotHint({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-1 text-xs text-muted-foreground @max-[34rem]/replay:flex-col @max-[34rem]/replay:items-start">
      <span className="inline-flex items-center gap-1.5">
        <ZoomIn className="size-3.5" />
        <span className="@max-[34rem]/replay:hidden">{t('timeline.hint')}</span>
        <span className="hidden @max-[34rem]/replay:inline">{t('timeline.tap')}</span>
      </span>
      {children}
    </div>
  );
}

export function FlowGrid({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  return (
    <div className="grid min-w-0 flex-[1_1_16rem] grid-cols-[auto_repeat(3,1fr)] items-center gap-x-3 gap-y-1.5 text-right tabular-nums">
      <span className="text-left font-medium">{t('timeline.flows')}</span>
      {['deployed', 'loss', 'returned'].map((k) => (
        <span key={k} className="text-muted-foreground">
          {t('timeline.' + k)}
        </span>
      ))}
      {children}
    </div>
  );
}
