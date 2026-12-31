import { useCallback, useMemo } from 'react';
import { Button } from '@/components/ui/button';
import { useTable } from '@tanstack/react-table';
import type { Match } from '@ba/contracts';
import { DataTable, dataTableFeatures } from '../../components/DataTable';
import { useApp } from '../../app/state';
import { useI18n } from '../../hooks/useI18n';
import { archiveSummaryColumns } from '../matches/archive-summary-columns';

function RecentMapAction({ match, name }: { match: Match; name: string }) {
  const { openModal } = useApp();
  return (
    <Button
      variant="link"
      size="sm"
      className="flex h-auto min-h-5 max-w-full justify-start border-0 p-0 text-left"
      title={name}
      aria-haspopup="dialog"
      onClick={() => openModal({ type: 'match', fid: match.fid || match.id })}
    >
      <span className="truncate">{name}</span>
    </Button>
  );
}

export function RecentMatchTable({ matches, loading }: { matches: Match[]; loading: boolean }) {
  const { openModal } = useApp();
  const { locale, t } = useI18n();
  const open = useCallback(
    (match: Match) => openModal({ type: 'match', fid: match.fid || match.id }),
    [openModal],
  );
  const columns = useMemo(
    () => archiveSummaryColumns(locale, { MapAction: RecentMapAction }),
    [locale],
  );
  const table = useTable({
    data: matches,
    columns,
    features: dataTableFeatures,
    manualPagination: true,
    enableSorting: false,
  });
  return (
    <DataTable
      className="recent-matches [--table-skeleton-content-height:1.25rem] [scrollbar-gutter:auto] [&_table]:table-fixed [&_[data-slot='badge']]:flex [&_[data-slot='table-cell']]:px-2 [&_[data-slot='table-head']]:px-2"
      fillColumn="map"
      table={table}
      label={t('recent')}
      pending={loading}
      loading={loading}
      loadingRows={3}
      empty={null}
      onRowOpen={open}
    />
  );
}
