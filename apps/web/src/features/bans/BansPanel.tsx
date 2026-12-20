import { useEffect, useMemo, useRef, useState } from 'react';
import { ShieldCheck, RefreshCw, Search } from 'lucide-react';
import type { Ban } from '@ba/contracts';
import { TraceTable } from './TraceTable';
import { formatMetric, formatTime } from '@ba/shared';
import { cn } from '@/lib/utils';
import { useApp } from '../../app/state';
import { useI18n } from '../../hooks/useI18n';
import { useRequest } from '../../hooks/useRequest';
import { Button, Notice, Empty, Badge, Dialog } from '../../components/ui';
import { LoadingStatus, TableSkeletonRows } from '../../components/LoadingState';
import { Pagination } from '../../components/Pagination';
import { OverflowHint } from '../../components/OverflowHint';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { Item } from '@/components/ui/item';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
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
const PAGE_SIZE = 20;
export function BansPanel() {
  const { api, state, openModal, notify } = useApp(),
    { t, locale } = useI18n();
  const request = useRequest<Ban[]>();
  const [page, setPage] = useState(1),
    [pageSize, setPageSize] = useState(PAGE_SIZE),
    [view, setView] = useState('all'),
    [query, setQuery] = useState(''),
    [syncing, setSyncing] = useState(false);
  const metOnly = view === 'met';
  const list = useRef<HTMLDivElement>(null);
  const measuredPageSize = useRef(PAGE_SIZE);
  const activeFilter = useRef(metOnly);
  const refresh = () =>
    request.load(() => api.invoke('bans.list', { metOnly: activeFilter.current }), true);
  const bans = useMemo(() => {
    const value = query.trim().toLocaleLowerCase();
    return (request.data ?? request.previewData ?? []).filter(
      (ban) => !value || ban.name.toLocaleLowerCase().includes(value) || ban.id.includes(value),
    );
  }, [request.data, request.previewData, query]);
  const currentPage = Math.min(page, Math.max(1, Math.ceil(bans.length / pageSize)));
  const visible = bans.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const loading = !request.data && (request.pending || !request.error);
  useEffect(() => {
    const viewport = list.current;
    if (!viewport) return;
    const measure = () => {
      const header = viewport.querySelector('thead')?.getBoundingClientRect().height ?? 0;
      const row = viewport.querySelector('tbody tr')?.getBoundingClientRect().height ?? 0;
      if (!row || !viewport.clientHeight) return;
      const next = Math.max(PAGE_SIZE, Math.ceil((viewport.clientHeight - header) / row));
      if (next !== measuredPageSize.current) {
        measuredPageSize.current = next;
        setPageSize(next);
        setPage(1);
      }
    };
    const observer = new ResizeObserver(measure);
    observer.observe(viewport);
    if (bans.length) measure();
    return () => observer.disconnect();
  }, [bans.length, view]);
  useEffect(() => {
    if (view === 'marks') return;
    activeFilter.current = metOnly;
    void refresh();
  }, [api, view, metOnly, state.bansRevision]);
  useEffect(() => {
    if (list.current) list.current.scrollTop = 0;
  }, [currentPage, metOnly, query]);
  const tabs = (
    <ToggleGroup
      size="lg"
      deselectable={false}
      variant="outline"
      aria-label={t('metBans')}
      value={[view]}
      className="max-w-full flex-wrap"
      onValueChange={([value]) => {
        if (value) {
          setView(value);
          setPage(1);
        }
      }}
    >
      <ToggleGroupItem value="all">{t('allBans')}</ToggleGroupItem>
      <ToggleGroupItem value="met">{t('metBans')}</ToggleGroupItem>
      <ToggleGroupItem value="marks">{t('trace.title')}</ToggleGroupItem>
    </ToggleGroup>
  );
  if (view === 'marks')
    return (
      <section className="bans-panel flex flex-1 flex-col min-h-0 gap-3.5" aria-label={t('bans')}>
        <TraceTable tabs={tabs} />
      </section>
    );
  return (
    <section className="bans-panel flex flex-1 flex-col min-h-0 gap-3.5" aria-label={t('bans')}>
      <div className="bans-toolbar flex flex-wrap items-center gap-3 justify-between">
        {tabs}
        <InputGroup
          size="lg"
          className="ban-search [flex:1_1_12rem] w-auto min-w-[min(12rem,_100%)] max-w-68 ml-auto viewport-max-767:flex-1 viewport-max-767:ml-0 viewport-max-767:max-w-none viewport-max-767:min-w-40"
        >
          <InputGroupAddon>
            <Search aria-hidden="true" />
          </InputGroupAddon>
          <InputGroupInput
            type="search"
            maxLength={200}
            aria-label={t('filterPlayers')}
            placeholder={t('filterPlayers')}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setPage(1);
            }}
          />
        </InputGroup>
        <Button
          size="lg"
          variant="default"
          disabled={syncing}
          aria-busy={syncing}
          onClick={() => {
            setSyncing(true);
            void api
              .invoke('bans.sync', null)
              .then(refresh)
              .catch((e) => notify(String(e), true))
              .finally(() => setSyncing(false));
          }}
        >
          <RefreshCw
            data-icon="inline-start"
            className={cn(syncing && 'animate-spin')}
            aria-hidden="true"
          />
          {t('sync')}
        </Button>
      </div>
      {request.error && <Notice error>{request.error}</Notice>}
      {loading && <LoadingStatus />}
      <div className={dataTableFrameClasses}>
        <div
          className={cn(
            dataTableScrollClasses,
            'bans-table ban-list-paged [&_table]:min-w-192 [&_table]:table-fixed',
          )}
          ref={list}
          tabIndex={0}
          role="region"
          aria-label={`${t('bans')} · ${t('tableScrollHint')}`}
          aria-busy={request.pending}
        >
          <Table
            stickyHeader
            stickyFirstColumn
            aria-label={t('bans')}
            aria-busy={request.pending || loading}
          >
            <colgroup>
              <col />
              <col className="ban-id-column w-24" />
              <col className="ban-rating-column w-24" />
              <col className="ban-time-column w-50" />
              <col className="ban-time-column w-50" />
            </colgroup>
            <TableHeader>
              <TableRow>
                <TableHead>{t('banPlayer')}</TableHead>
                <TableHead>ID</TableHead>
                <TableHead className="text-right">ELO</TableHead>
                <TableHead>{t('lastEncounterTime')}</TableHead>
                <TableHead>{t('banFirstSeen')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {!loading && visible.length ? (
                visible.map((ban) => (
                  <TableRow key={ban.id}>
                    <TableCell>
                      <Button
                        variant="link"
                        size="sm"
                        className="ban-player-button min-w-0 justify-start max-w-full h-8 border-0 p-0 text-left"
                        title={ban.name.length > 18 ? ban.name : undefined}
                        aria-label={`${ban.name} #${ban.id}`}
                        onClick={() => openModal({ type: 'profile', id: ban.id, name: ban.name })}
                      >
                        <span className="line-clamp-2 whitespace-normal wrap-anywhere leading-4">
                          {ban.name}
                        </span>
                      </Button>
                    </TableCell>
                    <TableCell className="font-mono text-xs text-muted-foreground">
                      #{ban.id}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatMetric(ban.rating, 0)}
                    </TableCell>
                    <TableCell>
                      {ban.lastEncounterAt != null ? (
                        <time dateTime={new Date(ban.lastEncounterAt).toISOString()}>
                          {formatTime(ban.lastEncounterAt, locale)}
                        </time>
                      ) : (
                        <span className="muted text-muted-foreground">
                          {ban.encountered ? t('encounterTimeUnknown') : '—'}
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      <time>{formatTime(ban.firstSeenAt, locale)}</time>
                    </TableCell>
                  </TableRow>
                ))
              ) : loading ? (
                <TableSkeletonRows
                  columns={['player', 'id', 'elo', 'encounter', 'firstSeen']}
                  rows={visible.length || pageSize}
                  alignRight={['elo']}
                />
              ) : null}
            </TableBody>
          </Table>
          {!loading && !visible.length && (
            <div className="sticky left-0 w-full px-4 py-2.5">
              <Empty
                icon={<ShieldCheck />}
                description={t('bansDescription')}
                action={
                  query ? (
                    <Button onClick={() => setQuery('')}>{t('clearFilters')}</Button>
                  ) : undefined
                }
              >
                {t('empty')}
              </Empty>
            </div>
          )}
        </div>
        <OverflowHint viewport={list} />
      </div>
      {(bans.length > pageSize || (loading && !metOnly && !query)) && (
        <div className="results-pagination shrink-0 mt-auto [&_[data-slot='pagination']]:py-0.5">
          <Pagination
            page={currentPage}
            pageSize={pageSize}
            pending={loading}
            reserveSpace
            total={bans.length}
            label={t('bans')}
            onPageChange={(value) => {
              setPage(value);
              if (list.current) list.current.scrollTop = 0;
            }}
          />
        </div>
      )}
    </section>
  );
}
export function BanAlertDialog({ players }: { players: Ban[] }) {
  const { openModal, closeModal, backModal } = useApp(),
    { t } = useI18n();
  return (
    <Dialog open onClose={closeModal} onBack={backModal} title={t('banAlert')}>
      <div className="ban-list flex flex-col gap-2 p-3">
        {players.map((p) => (
          <Item
            variant="outline"
            className="ban-row grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2"
            key={p.id}
          >
            <strong className="min-w-0 wrap-anywhere">{p.name}</strong>
            <Badge tone="danger">{t('banned')}</Badge>
            <Button onClick={() => openModal({ type: 'profile', id: p.id, name: p.name })}>
              {t('investigate')}
            </Button>
          </Item>
        ))}
      </div>
    </Dialog>
  );
}
