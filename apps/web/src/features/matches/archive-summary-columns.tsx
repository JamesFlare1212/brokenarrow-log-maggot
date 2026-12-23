import type { ColumnDef } from '@tanstack/react-table';
import type { Locale, Match } from '@ba/contracts';
import { formatDelta } from '@ba/shared';
import { eloChangeClass } from '@/lib/elo';
import { Badge } from '../../components/ui';
import type { ComponentType } from 'react';
import { translate } from '../../hooks/useI18n';
import { PendingReport, usePendingReports } from './PendingReport';

function MissingRating({ match }: { match: Match }) {
  const pending = usePendingReports(match);
  return pending.has(match.id) ? <PendingReport compact /> : <span>{formatDelta(null)}</span>;
}

export function archiveSummaryColumns(
  locale: Locale,
  recent?: { MapAction: ComponentType<{ match: Match; name: string }> },
): ColumnDef<Match>[] {
  const t = (key: string) => translate(locale, key);
  const sizes = recent
    ? { mode: locale === 'en' ? 88 : 68, map: 60, eloDelta: locale === 'en' ? 104 : 88 }
    : { mode: locale === 'en' ? 120 : 84, map: 160, eloDelta: locale === 'en' ? 128 : 112 };
  return [
    {
      id: 'mode',
      accessorKey: 'mode',
      header: t('mode'),
      size: sizes.mode,
      cell: ({ row }) => (
        <Badge>
          {t(
            !row.original.fid && row.original.mode === 'unknown'
              ? 'matchUnrecorded'
              : row.original.mode,
          )}
        </Badge>
      ),
    },
    {
      id: 'map',
      accessorKey: 'map',
      header: t('map'),
      size: sizes.map,
      cell: ({ row }) => {
        const match = row.original;
        const name = match.map || (match.fid ? '#' + match.fid : t('matchUnrecorded'));
        return recent ? (
          <recent.MapAction match={match} name={name} />
        ) : (
          <span className="archive-map-name whitespace-normal wrap-anywhere">{name}</span>
        );
      },
    },
    {
      id: 'eloDelta',
      accessorFn: (match) =>
        match.eloAfter !== null && match.eloBefore !== null
          ? match.eloAfter - match.eloBefore
          : undefined,
      header: t('eloDelta'),
      size: sizes.eloDelta,
      meta: { align: 'right' },
      sortUndefined: 'last',
      cell: ({ row }) => {
        const match = row.original,
          delta =
            match.eloAfter !== null && match.eloBefore !== null
              ? match.eloAfter - match.eloBefore
              : null;
        if (delta === null && recent) return <MissingRating match={match} />;
        return <span className={eloChangeClass(delta)}>{formatDelta(delta)}</span>;
      },
    },
  ];
}
