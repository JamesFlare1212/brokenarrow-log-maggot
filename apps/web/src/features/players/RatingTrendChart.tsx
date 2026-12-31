import { lazy, Suspense, useId, useState } from 'react';
import { ChartNoAxesCombined, ChevronDown } from 'lucide-react';
import type { PlayerReport } from '@ba/contracts';
import { formatDelta, formatMetric, formatTime } from '@ba/shared';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Empty } from '@/components/ui';
import { LoadingPlot } from '@/components/LoadingPlot';
import { Skeleton } from '@/components/ui/skeleton';
import { eloChangeClass } from '@/lib/elo';
import { useI18n } from '@/hooks/useI18n';
import { buildRatingTrend } from './rating-trend';

const RatingTrendPlot = lazy(() => import('./RatingTrendPlot'));

export function RatingTrendChart({
  report,
  pending = false,
}: {
  report: PlayerReport | null;
  pending?: boolean;
}) {
  const { t, locale } = useI18n();
  const [detailsOpen, setDetailsOpen] = useState(false);
  const id = useId();
  const loading = pending && !report;
  const trend = buildRatingTrend(report?.ratingTrend ?? []);
  const { data, latest, change, hasRatings } = trend;
  const range = data.length ? t('ratingTrendRange', { count: data.length }) : t('ratingTrendScope');
  const placeholder = (
    <div
      className="rating-trend-placeholder flex h-[200px] items-center justify-center"
      aria-label={t('loading')}
    >
      <LoadingPlot className="h-full w-full" />
    </div>
  );

  return (
    <Card
      size="sm"
      className="rating-trend-card min-w-0"
      role="region"
      aria-labelledby={`${id}-title`}
      aria-busy={loading}
    >
      <CardHeader>
        <CardTitle id={`${id}-title`} role="heading" aria-level={3}>
          {t('ratingTrend')}
        </CardTitle>
        <CardDescription>
          {hasRatings ? (
            <Button
              variant="link"
              className="h-auto max-w-full justify-start gap-1 border-0 p-0 text-left text-inherit font-normal whitespace-normal"
              aria-label={`${range} · ${t('ratingTrendDetails')}`}
              aria-expanded={detailsOpen}
              aria-controls={`${id}-view`}
              onClick={() => setDetailsOpen(!detailsOpen)}
            >
              {range}
              <ChevronDown aria-hidden="true" className={detailsOpen ? 'rotate-180' : undefined} />
            </Button>
          ) : (
            range
          )}
        </CardDescription>
        <CardAction>
          <dl className="rating-trend-summary flex flex-wrap items-center justify-end gap-y-1.5 gap-x-4 font-medium tabular-nums">
            <div>
              <dt className="sr-only">{t('ratingTrendLatest')}</dt>
              <dd>{loading ? <Skeleton className="h-5 w-16" /> : formatMetric(latest, 1)}</dd>
            </div>
            <div>
              <dt className="sr-only">{t('ratingTrendChange')}</dt>
              <dd className={eloChangeClass(change)}>
                {loading ? <Skeleton className="h-5 w-14" /> : formatDelta(change)}
              </dd>
            </div>
          </dl>
        </CardAction>
      </CardHeader>
      <CardContent id={`${id}-view`}>
        {loading ? (
          placeholder
        ) : !hasRatings ? (
          <div className="rating-trend-placeholder flex h-[200px] items-center justify-center">
            <Empty
              icon={<ChartNoAxesCombined aria-hidden="true" />}
              description={t('ratingTrendEmptyHint')}
            >
              {t('ratingTrendEmpty')}
            </Empty>
          </div>
        ) : detailsOpen ? (
          <div
            role="region"
            tabIndex={0}
            aria-label={t('ratingTrendDetails')}
            className="h-[200px] overflow-auto focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring [&>[data-slot=table-container]]:overflow-visible"
          >
            <Table
              stickyHeader
              className="tabular-nums viewport-max-767:text-xs viewport-max-767:[&_th]:px-1 viewport-max-767:[&_td]:px-1"
              aria-label={t('ratingTrendDetails')}
            >
              <TableHeader>
                <TableRow>
                  <TableHead scope="col">{t('matchId')}</TableHead>
                  <TableHead scope="col" className="text-right">
                    {t('matchRatingAfter')}
                  </TableHead>
                  <TableHead scope="col" className="text-right">
                    {t('eloDelta')}
                  </TableHead>
                  <TableHead scope="col">{t('time')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.map((point) => (
                  <TableRow key={point.matchNumber}>
                    <TableHead scope="row" className="whitespace-normal">
                      {t('ratingTrendMatch', { number: point.matchNumber })} · #{point.matchId}
                    </TableHead>
                    <TableCell className="text-right">
                      {formatMetric(point.ratingAfter, 2)}
                    </TableCell>
                    <TableCell className={`text-right ${eloChangeClass(point.change)}`}>
                      {formatDelta(point.change)}
                    </TableCell>
                    <TableCell className="whitespace-normal">
                      {formatTime(point.endTime, locale)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        ) : (
          <Suspense fallback={placeholder}>
            <RatingTrendPlot {...trend} />
          </Suspense>
        )}
      </CardContent>
    </Card>
  );
}
