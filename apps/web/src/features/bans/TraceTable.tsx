import { panelShapeClasses, controlShapeClasses } from '@/lib/surfaces';
import { useEffect, useState } from 'react';
import type { RpcOutputs } from '@ba/contracts';
import { formatTime } from '@ba/shared';
import { Flag, Info, RefreshCw, Search } from 'lucide-react';
import { useApp } from '@/app/state';
import { useI18n } from '@/hooks/useI18n';
import { useRequest } from '@/hooks/useRequest';
import { Badge, Button, Empty, Notice } from '@/components/ui';
import { LoadingStatus, TableSkeletonRows } from '@/components/LoadingState';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import {
  Table,
  TableBody,
  TableHead,
  TableHeader,
  TableRow,
  TableCell,
} from '@/components/ui/table';
import { cn } from '@/lib/utils';

export function TraceTable({ tabs }: { tabs: React.ReactNode }) {
  const { api, openModal, state } = useApp();
  const { t, locale } = useI18n();
  const [query, setQuery] = useState('');
  const request = useRequest<RpcOutputs['bans.traces']>();
  const [lookup, setLookup] = useState<string | null>(null);
  const filter = query.trim().toLocaleLowerCase();
  const id = /^[1-9]\d{0,31}$/.test(filter) ? filter : undefined;
  const load = (sync = false, player?: string) => {
    setLookup(player ?? null);
    void request.load(
      () => api.invoke('bans.traces', { sync, ...(player && { id: player }) }),
      true,
    );
  };
  useEffect(() => {
    load();
  }, [api, state.bansRevision]);
  const data = request.data;
  const loading = !data && !request.error;
  const rows =
    data?.players.filter(
      (p) => !filter || p.id.includes(filter) || p.name.toLocaleLowerCase().includes(filter),
    ) ?? [];
  return (
    <>
      <div className="bans-toolbar flex flex-wrap items-center justify-between gap-3">
        {tabs}
        <form
          className="flex flex-[1_1_15rem] flex-wrap items-center justify-end gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (!request.pending) load(true, id);
          }}
        >
          <InputGroup size="lg" className="min-w-40 max-w-72 flex-1 viewport-max-767:max-w-none">
            <InputGroupAddon>
              <Search />
            </InputGroupAddon>
            <InputGroupInput
              type="search"
              aria-label={t('trace.search')}
              placeholder={t('trace.search')}
              value={query}
              maxLength={200}
              onChange={(e) => {
                setQuery(e.target.value);
                if (lookup) load();
              }}
            />
          </InputGroup>
          <Button
            size="lg"
            type="submit"
            variant="default"
            disabled={request.pending}
            aria-busy={request.pending}
          >
            {id ? <Search /> : <RefreshCw className={cn(request.pending && 'animate-spin')} />}
            {t(id ? 'trace.lookup' : 'trace.sync')}
          </Button>
        </form>
      </div>
      <div className="flex min-w-0 items-start gap-2 text-sm leading-relaxed text-muted-foreground">
        <Info className="mt-1 size-4 shrink-0" />
        <p>{t('trace.note')}</p>
      </div>
      {request.error && <Notice error>{request.error}</Notice>}
      {request.pending && !data && <LoadingStatus />}
      {data && (data.checked > 0 || data.failed > 0) && (
        <div className="text-xs text-muted-foreground" role="status">
          {t('trace.synced', { checked: data.checked, failed: data.failed })}
        </div>
      )}
      <div
        className={cn(
          panelShapeClasses,
          'min-h-0 flex-1 overflow-auto [scrollbar-gutter:stable] border border-border [&>[data-slot=table-container]]:overflow-visible',
        )}
        tabIndex={0}
        role="region"
        aria-label={t('trace.title')}
      >
        <Table
          stickyHeader
          stickyFirstColumn
          aria-busy={loading}
          className="min-w-[50rem] table-fixed text-sm [&_th]:px-4 [&_td]:px-4 [&_td]:py-3"
        >
          <colgroup>
            <col />
            <col className="w-28" />
            <col className="w-30" />
            <col className="w-46" />
            <col className="w-46" />
          </colgroup>
          <TableHeader>
            <TableRow>
              <TableHead>{t('banPlayer')}</TableHead>
              <TableHead>{t('trace.count')}</TableHead>
              <TableHead>{t('trace.banStatus')}</TableHead>
              <TableHead>{t('lastEncounterTime')}</TableHead>
              <TableHead>{t('trace.checked')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading && (
              <TableSkeletonRows
                columns={['identity', 'mark', 'ban', 'time', 'timeChecked']}
                rows={request.previewData?.players.length ?? 8}
              />
            )}
            {rows.map((p) => (
              <TableRow key={p.id}>
                <TableCell>
                  <button
                    className={cn(
                      controlShapeClasses,
                      'flex w-full max-w-64 min-w-0 flex-col gap-0.5 text-left hover:underline focus-visible:outline-ring',
                    )}
                    onClick={() => openModal({ type: 'profile', id: p.id, name: p.name })}
                  >
                    <strong className="max-w-full truncate font-medium">{p.name}</strong>
                    <span className="font-mono text-xs text-muted-foreground">#{p.id}</span>
                  </button>
                </TableCell>
                <TableCell>
                  {p.count === null ? (
                    <span className="text-muted-foreground">{t('unknown')}</span>
                  ) : p.count > 0 ? (
                    <Badge tone="warning">
                      <Flag />
                      {t('trace.times', { count: p.count })}
                    </Badge>
                  ) : (
                    t('trace.zero')
                  )}
                  {p.failedAt !== null && (
                    <p className="mt-1 text-xs text-warning">{t('trace.lastFailed')}</p>
                  )}
                </TableCell>
                <TableCell>
                  {p.banned ? (
                    <Badge tone="danger">{t('banned')}</Badge>
                  ) : (
                    <span className="text-muted-foreground">{t('trace.noBan')}</span>
                  )}
                </TableCell>
                <TableCell>{formatTime(p.lastEncounterAt, locale)}</TableCell>
                <TableCell>
                  <span className="text-muted-foreground">{formatTime(p.checkedAt, locale)}</span>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {!loading && !rows.length && (
          <Empty icon={<Flag />} description={t(id ? 'trace.lookupHint' : 'trace.emptyHint')}>
            {t('trace.empty')}
          </Empty>
        )}
      </div>
    </>
  );
}
