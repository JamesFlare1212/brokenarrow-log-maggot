import { cn } from '@/lib/utils';
import {
  segmentedControlClasses,
  contentShapeClasses,
  inheritedShapeClasses,
} from '@/lib/surfaces';
import { ArrowRight, ChevronRight, CornerDownRight } from 'lucide-react';
import { useI18n } from '@/hooks/useI18n';
import { Skeleton } from '@/components/ui/skeleton';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { fmt, type TimeRange } from './model';
import { silhouetteClass } from './UnitSilhouette';
import { RangeText } from './presentation';

export function LedgerOrder({
  grouped,
  onGroup,
}: {
  grouped: boolean;
  onGroup?: (value: boolean) => void;
}) {
  const { t } = useI18n();
  return (
    <div
      role="group"
      aria-label={t('timeline.ledgerOrder')}
      className={cn(segmentedControlClasses, 'inline-flex')}
    >
      {(['unit', 'time'] as const).map((order) => {
        const active = grouped === (order === 'unit');
        return (
          <Button
            key={order}
            size="sm"
            data-testid={'ledger-' + order}
            aria-pressed={active}
            variant={active ? 'secondary' : 'ghost'}
            className="h-6 px-2 text-xs"
            disabled={!onGroup}
            onClick={() => onGroup?.(order === 'unit')}
          >
            {t(order === 'unit' ? 'timeline.byAttacker' : 'timeline.byTime')}
          </Button>
        );
      })}
    </div>
  );
}

export function LedgerToolbar({
  range,
  count,
  total,
  unknown = 0,
  friendly = 0,
  grouped = true,
  onGroup,
  onShowLosses,
  event = true,
  onToggle,
}: {
  range?: TimeRange;
  count?: number;
  total?: number;
  unknown?: number;
  friendly?: number;
  grouped?: boolean;
  onGroup?: (value: boolean) => void;
  onShowLosses?: () => void;
  event?: boolean;
  onToggle?: () => void;
}) {
  const { t } = useI18n();
  return (
    <div
      className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 pb-2"
      data-testid="ledger-toolbar"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h3 className="text-base font-semibold">{t('timeline.ledger')}</h3>
        <span
          className="inline-flex items-center text-muted-foreground"
          data-testid="timeline-deaths-range"
        >
          {range ? <RangeText range={range} /> : <Skeleton className="h-3 w-23" />}
        </span>
        <span
          className="flex flex-wrap gap-x-2 gap-y-1 text-xs text-muted-foreground"
          data-testid="loss-count"
        >
          {count == null ? (
            <Skeleton className="h-3 w-20" />
          ) : (
            <span>{t('timeline.lossCount', { count: fmt(count) })}</span>
          )}
          {friendly > 0 && (
            <span className="text-warning">
              {t('timeline.friendlyLosses', { count: fmt(friendly) })}
            </span>
          )}
          {unknown > 0 && <span>{t('timeline.unknownLosses', { count: fmt(unknown) })}</span>}
        </span>
      </div>
      <LedgerOrder grouped={grouped} onGroup={onGroup} />
      <div className="ml-auto flex flex-wrap items-center gap-x-3 gap-y-2 @max-[36rem]/replay:ml-0">
        <span
          className="inline-flex items-center gap-1 text-xs tabular-nums text-muted-foreground"
          data-testid="loss-total"
        >
          {t('timeline.lossValue')}{' '}
          {total == null ? (
            <Skeleton className="h-3 w-10" />
          ) : (
            <strong className="font-medium text-foreground">{fmt(total)}</strong>
          )}
        </span>
        {onToggle && (
          <Button variant="outline" size="sm" onClick={onToggle}>
            {t(event ? 'timeline.allEvent' : 'timeline.onlyEvent')}
          </Button>
        )}
        <Button size="sm" variant="ghost" disabled={!count} onClick={onShowLosses}>
          {t(event ? 'timeline.eventMap' : 'timeline.periodMap')}
          <ChevronRight data-icon="inline-end" />
        </Button>
      </div>
    </div>
  );
}

export const ledgerGridClass =
  'grid min-w-0 gap-y-2 @[31rem]/ledger:grid-cols-[var(--ledger-left,minmax(0,1fr))_1.6rem_var(--ledger-right,minmax(0,1fr))]';
export const ledgerGroupClass =
  'grid min-w-0 items-start gap-y-1 @[31rem]/ledger:col-span-full @[31rem]/ledger:grid-cols-subgrid';
export const attackerClass = cn(
  contentShapeClasses,
  'flex min-h-14 min-w-0 w-full items-center justify-between gap-2 bg-striker/[.055] px-2 py-2 text-left @[44rem]/ledger:px-3',
);
export const targetRowClass = cn(
  contentShapeClasses,
  'flex min-h-14 min-w-0 gap-1 bg-target/[.045]',
);
export const targetClass = cn(
  inheritedShapeClasses,
  'flex min-w-0 flex-1 items-center gap-2 py-2 pl-1 text-left focus-visible:outline-ring @[31rem]/ledger:pl-2 @[44rem]/ledger:gap-3 @[44rem]/ledger:pl-3',
);
export const lossColumnClass =
  'grid w-13 shrink-0 items-center justify-start @[45rem]/ledger:w-16 @max-[31rem]/ledger:justify-end group-data-fit/ledger:justify-end @max-[25rem]/ledger:group-data-fit/ledger:w-auto';

export function LedgerColumns() {
  const { t } = useI18n();
  return (
    <>
      <div
        data-testid="ledger-key"
        className="flex items-center gap-2 px-2 text-xs text-muted-foreground @[31rem]/ledger:hidden"
      >
        <span className="font-medium text-striker">{t('timeline.attacker')}</span>
        <ArrowRight className="size-3.5" />
        <span className="font-medium text-target">{t('timeline.victim')}</span>
        <span className="ml-auto">
          {t('timeline.cost')} · {t('timeline.time')}
        </span>
      </div>
      <div
        data-testid="ledger-columns"
        className="col-span-full hidden grid-cols-subgrid items-center text-xs text-muted-foreground @[31rem]/ledger:grid"
      >
        <span className="flex items-center justify-between px-2 @[44rem]/ledger:px-3">
          <b className="font-medium text-striker">{t('timeline.attacker')}</b>
          {t('timeline.cost')}
        </span>
        <span />
        <span className="flex items-center gap-2 px-2 @[44rem]/ledger:gap-3 @[44rem]/ledger:px-3">
          <span className={lossColumnClass}>{t('timeline.loss')}</span>
          <b className="font-medium text-target">{t('timeline.victim')}</b>
          <span className="ml-auto">{t('timeline.time')}</span>
        </span>
      </div>
    </>
  );
}

function IdentitySlot() {
  return (
    <span className="flex min-w-0 items-center gap-2 @[45rem]/ledger:gap-3">
      <Skeleton className={silhouetteClass + ' aspect-[2/1]'} />
      <span className="grid min-w-0 gap-0.5">
        <span className="flex h-[1.125rem] items-center @[50rem]/ledger:h-5">
          <Skeleton className="h-3.5 w-24 max-w-full" />
        </span>
        <span className="flex h-4 items-center">
          <Skeleton className="h-2.5 w-16 max-w-full" />
        </span>
      </span>
    </span>
  );
}

export function LedgerLoading() {
  return (
    <Card size="sm" className="min-w-0 gap-1 pb-1">
      <LedgerToolbar />
      <div className="@container/ledger min-w-0 px-4 pb-3 @max-[32rem]/replay:px-2">
        <div className={ledgerGridClass}>
          <LedgerColumns />
          {Array.from({ length: 6 }, (_, index) => (
            <div className={ledgerGroupClass} key={index}>
              <div className={attackerClass}>
                <IdentitySlot />
                <Skeleton className="h-3.5 w-12 shrink-0" />
              </div>
              <span className="hidden h-14 items-center justify-center text-muted-foreground @[31rem]/ledger:flex">
                <ArrowRight className="size-3.5" />
              </span>
              <div className="relative grid min-w-0 pl-4 @[31rem]/ledger:pl-0">
                <CornerDownRight className="absolute top-5 left-0 size-3.5 text-muted-foreground @[31rem]/ledger:hidden" />
                <div className={cn(targetRowClass, 'items-center')}>
                  <div className={targetClass}>
                    <span className={lossColumnClass}>
                      <Skeleton className="h-3.5 w-12" />
                    </span>
                    <IdentitySlot />
                  </div>
                  <span className="flex min-w-12 shrink-0 justify-center @[45rem]/ledger:px-3">
                    <Skeleton className="h-2.5 w-9" />
                  </span>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </Card>
  );
}
