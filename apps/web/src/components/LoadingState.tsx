import { cn } from '@/lib/utils';
import { useI18n } from '../hooks/useI18n';
import { Skeleton } from './ui/skeleton';
import { Item, ItemActions, ItemContent, ItemGroup } from './ui/item';
import { TableCell, TableRow } from './ui/table';

export function LoadingStatus() {
  const { t } = useI18n();
  return (
    <span className="sr-only" role="status">
      {t('loading')}
    </span>
  );
}

const cellWidths: Record<string, string> = {
  id: 'w-14',
  player: 'w-24',
  elo: 'w-10',
  time: 'w-28',
  timeChecked: 'w-28',
  map: 'w-28',
  result: 'w-10',
  eloDelta: 'w-12',
  matchId: 'w-16',
  'K/D': 'w-7',
  DMR: 'w-7',
  destruction: 'w-10',
  losses: 'w-10',
  objectives: 'w-4',
  firstSeen: 'w-28',
  encounter: 'w-16',
  destructionScore: 'w-10',
  lossesScore: 'w-10',
  dlRatio: 'w-8',
  objectivesCaptured: 'w-4',
  damageDealt: 'w-9',
  damageReceived: 'w-9',
  killed: 'w-5',
  medals: 'w-4',
  supplyPoints: 'w-11',
  mark: 'w-12',
  ban: 'w-16',
};
export function TableSkeletonRows({
  columns,
  rows = 5,
  alignRight = [],
  compact = false,
  center = [],
}: {
  columns: readonly string[];
  rows?: number;
  alignRight?: readonly string[];
  compact?: boolean;
  center?: readonly string[];
}) {
  return Array.from({ length: rows }, (_, index) => (
    <TableRow key={index} aria-hidden="true">
      {columns.map((column) => (
        <TableCell key={column} data-column={column}>
          <div
            className={cn(
              'flex items-center',
              columns.includes('identity')
                ? 'h-[2.375rem]'
                : compact
                  ? 'h-6'
                  : 'h-(--table-skeleton-content-height,2rem)',
              alignRight.includes(column) && 'justify-end',
              center.includes(column) && 'justify-center',
            )}
          >
            {column === 'identity' ? (
              <div className="grid h-[2.375rem] w-full content-center gap-2">
                <Skeleton className="h-3 w-24 max-w-full" />
                <Skeleton className="h-2.5 w-14 max-w-full" />
              </div>
            ) : (
              <Skeleton className={cn('h-3 max-w-full', cellWidths[column] ?? 'w-16')} />
            )}
          </div>
        </TableCell>
      ))}
    </TableRow>
  ));
}

export function ListSkeletonRows({
  rows = 3,
  className,
  rowClassName,
}: {
  rows?: number;
  className?: string;
  rowClassName?: string;
}) {
  return (
    <ItemGroup className={className} aria-hidden="true">
      {Array.from({ length: rows }, (_, index) => (
        <Item size="xs" className={rowClassName} key={index}>
          <ItemContent>
            <Skeleton className="h-5 w-32 max-w-full" />
            <Skeleton className="h-4 w-40 max-w-full" />
          </ItemContent>
          <ItemActions>
            <Skeleton className="h-6 w-12" />
          </ItemActions>
        </Item>
      ))}
    </ItemGroup>
  );
}
