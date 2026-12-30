import { useAnalyticsSection } from '@/app/analytics';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ShieldCheck, RefreshCw, Search } from 'lucide-react';
import type { Ban } from '@ba/contracts';
import { TraceTable } from './TraceTable';
import { TrackingTable } from './TrackingTable';
import { cn } from '@/lib/utils';
import { useApp } from '../../app/state';
import { useI18n } from '../../hooks/useI18n';
import { useRequest } from '../../hooks/useRequest';
import { Button, Notice, Empty, Badge, Dialog, Toggle } from '../../components/ui';
import { LoadingStatus } from '../../components/LoadingState';
import { Pagination } from '../../components/Pagination';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Item } from '@/components/ui/item';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';

const PAGE_SIZE = 20;
export function BansPanel() {
  const { api, state, notify } = useApp(),
    { t } = useI18n();
  const request = useRequest<Ban[]>();
  const [page, setPage] = useState(1),
    [pageSize, setPageSize] = useState(PAGE_SIZE),
    [view, setView] = useState<'bans' | 'marks'>('bans'),
    [metOnly, setMetOnly] = useState(false),
    [query, setQuery] = useState(''),
    [syncing, setSyncing] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  useAnalyticsSection(`tracking_${view}`);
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
    activeFilter.current = metOnly;
    if (view === 'bans') void refresh();
  }, [api, view, metOnly, state.bansRevision]);
  useEffect(() => {
    if (list.current) list.current.scrollTop = 0;
  }, [currentPage, metOnly, query]);
  return (
    <section
      className="bans-panel @container/bans flex min-h-0 min-w-0 flex-1 flex-col"
      aria-label={t('bans')}
    >
      <Tabs
        value={view}
        onValueChange={(value) => {
          if (value === 'bans' || value === 'marks') {
            setView(value);
            setPage(1);
          }
        }}
        className="grid min-h-0 flex-1 grid-cols-[auto_minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)] gap-x-3 gap-y-3.5 @max-[42rem]/bans:grid-cols-1 @max-[42rem]/bans:grid-rows-[auto_auto_minmax(0,1fr)]"
      >
        <div className="flex min-w-0 items-center gap-4 [&>[data-slot=field-group]]:[container-type:normal] [&>[data-slot=field-group]]:w-auto [&>[data-slot=field-group]]:flex-none [&_[data-slot=field-content]]:flex-none">
          <TabsList size="lg" aria-label={t('bans')} className="min-w-0 @max-[42rem]/bans:flex-1">
            <TabsTrigger value="bans">{t('banHistory')}</TabsTrigger>
            <TabsTrigger value="marks">{t('trace.title')}</TabsTrigger>
          </TabsList>
          <Toggle
            id="bans-met-only"
            label={t('metOnly')}
            checked={metOnly}
            onChange={(checked) => {
              setMetOnly(checked);
              setPage(1);
            }}
          />
        </div>
        {view === 'marks' ? (
          <TraceTable metOnly={metOnly} />
        ) : (
          <>
            <div className="bans-toolbar flex min-w-0 items-center justify-end gap-3">
              <InputGroup
                size="lg"
                className="ban-search min-w-0 max-w-68 flex-1 @max-[42rem]/bans:max-w-none"
              >
                <InputGroupAddon>
                  <Search aria-hidden="true" />
                </InputGroupAddon>
                <InputGroupInput
                  type="search"
                  maxLength={200}
                  aria-label={t('filterPlayers')}
                  placeholder={t('playerFilterPlaceholder')}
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
            <TabsContent
              value={view}
              className="col-span-full flex min-h-0 min-w-0 flex-col gap-3.5"
            >
              {request.error && <Notice error>{request.error}</Notice>}
              {loading && <LoadingStatus />}
              <TrackingTable
                kind="bans"
                viewport={list}
                rows={visible}
                pending={request.pending}
                loadingRows={loading ? visible.length || pageSize : undefined}
                empty={
                  <Empty
                    icon={<ShieldCheck />}
                    description={t(metOnly ? 'metOnlyHint' : 'bansDescription')}
                    action={
                      query ? (
                        <Button onClick={() => setQuery('')}>{t('clearFilters')}</Button>
                      ) : undefined
                    }
                  >
                    {t(metOnly ? 'noMetPlayers' : 'empty')}
                  </Empty>
                }
              />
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
            </TabsContent>
          </>
        )}
      </Tabs>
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
