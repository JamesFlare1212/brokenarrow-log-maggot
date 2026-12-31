import type { ReactNode, RefObject } from 'react';
import type { Ban, CommunityTrace } from '@ba/contracts';
import { formatMetric, formatTime } from '@ba/shared';
import { Flag } from 'lucide-react';
import { useApp } from '@/app/state';
import { useI18n } from '@/hooks/useI18n';
import { cn } from '@/lib/utils';
import { Badge, Button } from '@/components/ui';
import { OverflowHint } from '@/components/OverflowHint';
import { TableSkeletonRows } from '@/components/LoadingState';
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
  dataTableFrameClasses,
  dataTableScrollClasses,
} from '@/components/ui/table';

const timeCellClasses = 'whitespace-normal text-balance leading-4.5';

type TrackingTableProps = {
  viewport: RefObject<HTMLDivElement | null>;
  pending: boolean;
  loadingRows?: number;
  empty: ReactNode;
} & ({ kind: 'bans'; rows: Ban[] } | { kind: 'marks'; rows: CommunityTrace[] });

export function TrackingTable(props: TrackingTableProps) {
  const { t, locale } = useI18n();
  const { openModal } = useApp();
  const marks = props.kind === 'marks';
  const { viewport } = props;
  const label = t(marks ? 'trace.title' : 'bans');
  const busy = props.pending || props.loadingRows !== undefined;
  return (
    <div className={dataTableFrameClasses}>
      <div
        className={cn(
          dataTableScrollClasses,
          "bans-table [&_[data-slot='table-cell']]:py-3",
          !marks && 'ban-list-paged',
        )}
        ref={viewport}
        tabIndex={0}
        role="region"
        aria-label={marks ? label : label + ' · ' + t('tableScrollHint')}
        aria-busy={busy}
      >
        <Table
          stickyHeader
          stickyFirstColumn
          aria-label={label}
          aria-busy={busy}
          className="table-fixed"
        >
          <colgroup>
            <col className="w-32 @min-[21rem]/bans:w-36 @min-[47rem]/bans:w-auto" />
            {marks ? (
              <>
                <col className="w-24" />
                <col className="w-36" />
              </>
            ) : (
              <col className="w-24 @min-[38rem]/bans:w-auto @min-[47rem]/bans:w-60" />
            )}
            <col span={2} className="w-34 @min-[21rem]/bans:w-44 @min-[47rem]/bans:w-auto" />
          </colgroup>
          <TableHeader>
            <TableRow>
              <TableHead>{t('banPlayer')}</TableHead>
              {marks ? (
                <>
                  <TableHead>{t('trace.count')}</TableHead>
                  <TableHead>{t('trace.banStatus')}</TableHead>
                </>
              ) : (
                <TableHead className="text-center">ELO</TableHead>
              )}
              <TableHead>{t('lastEncounterTime')}</TableHead>
              <TableHead>{t(marks ? 'trace.checked' : 'banFirstSeen')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {props.loadingRows !== undefined ? (
              <TableSkeletonRows
                columns={
                  marks
                    ? ['identity', 'mark', 'ban', 'time', 'timeChecked']
                    : ['identity', 'elo', 'encounter', 'firstSeen']
                }
                rows={props.loadingRows}
                center={['elo']}
              />
            ) : (
              props.rows.map((player) => {
                const isBan = 'firstSeenAt' in player;
                const timestamp = isBan ? player.firstSeenAt : player.checkedAt;
                return (
                  <TableRow key={player.id}>
                    <TableCell>
                      <Button
                        variant="link"
                        className="ban-player-button flex h-auto w-full min-w-0 max-w-64 flex-col items-start gap-0.5 border-0 p-0 text-left text-foreground"
                        aria-label={player.name + ' #' + player.id}
                        onClick={() =>
                          openModal({ type: 'profile', id: player.id, name: player.name })
                        }
                      >
                        <strong className="max-w-full truncate font-medium">{player.name}</strong>
                        <span className="font-mono text-xs font-normal text-muted-foreground">
                          #{player.id}
                        </span>
                      </Button>
                    </TableCell>
                    {isBan ? (
                      <TableCell className="text-center tabular-nums">
                        {formatMetric(player.rating, 0)}
                      </TableCell>
                    ) : (
                      <>
                        <TableCell>
                          {player.count === null ? (
                            <span className="text-muted-foreground">{t('unknown')}</span>
                          ) : player.count > 0 ? (
                            <Badge tone="warning">
                              <Flag />
                              {t('trace.times', { count: player.count })}
                            </Badge>
                          ) : (
                            t('trace.zero')
                          )}
                          {player.failedAt !== null && (
                            <p className="mt-1 text-xs text-warning">{t('trace.lastFailed')}</p>
                          )}
                        </TableCell>
                        <TableCell>
                          {player.banned ? (
                            <Badge tone="danger">{t('banned')}</Badge>
                          ) : (
                            <span className="text-muted-foreground">{t('trace.noBan')}</span>
                          )}
                        </TableCell>
                      </>
                    )}
                    <TableCell className={timeCellClasses}>
                      {player.lastEncounterAt != null ? (
                        <time dateTime={new Date(player.lastEncounterAt).toISOString()}>
                          {formatTime(player.lastEncounterAt, locale)}
                        </time>
                      ) : (
                        <span className="text-muted-foreground">
                          {player.encountered ? t('encounterTimeUnknown') : '—'}
                        </span>
                      )}
                    </TableCell>
                    <TableCell className={cn(timeCellClasses, 'text-muted-foreground')}>
                      <time>{formatTime(timestamp, locale)}</time>
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
        {props.loadingRows === undefined && !props.rows.length && (
          <div className="sticky left-0 w-full px-4 py-2.5">{props.empty}</div>
        )}
      </div>
      <OverflowHint viewport={viewport} />
    </div>
  );
}
