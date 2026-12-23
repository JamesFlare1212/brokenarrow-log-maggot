import { dataTableFrameClasses } from '@/components/ui/table';
import {
  getCoreRowModel,
  getSortedRowModel,
  getPaginationRowModel,
  useReactTable,
  type ColumnDef,
  type SortingState,
} from '@tanstack/react-table';
import { DataTable } from '../../components/DataTable';
import { Input } from '@/components/ui/input';
import {
  Field as FormField,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from '@/components/ui/field';
import { Spinner } from '@/components/ui/spinner';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import {
  Archive as faBoxArchive,
  Plus as faPlus,
  RefreshCw as faArrowsRotate,
  LayoutGrid,
  List,
  SlidersHorizontal,
} from 'lucide-react';
import { Icon } from '../../components/Icon';
import type { Match, Account } from '@ba/contracts';
import { awaitingMatchReport, formatTime, formatDuration, outcomeTone } from '@ba/shared';
import { archiveSummaryColumns } from './archive-summary-columns';
import { cn } from '@/lib/utils';
import { useApp } from '../../app/state';
import { usePanelVisible } from '../../app/panel-visibility';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useI18n } from '../../hooks/useI18n';
import { useRequest } from '../../hooks/useRequest';
import {
  Button,
  Badge,
  Field,
  Notice,
  Empty,
  Toggle,
  Dialog,
  DialogActions,
} from '../../components/ui';
import { Pagination } from '../../components/Pagination';
import { OverflowHint } from '../../components/OverflowHint';
import { useIsMobile } from '@/hooks/use-mobile';
import {
  Popover,
  PopoverTrigger,
  PopoverContent,
  PopoverHeader,
  PopoverTitle,
  PopoverDescription,
} from '@/components/ui/popover';
import { MatchArchiveCard, MatchArchiveCardSkeleton } from './MatchArchiveCard';
import { MatchArchiveActions } from './MatchArchiveActions';
import { LoadingStatus } from '../../components/LoadingState';
import { Skeleton } from '@/components/ui/skeleton';
import { MatchDetails } from './MatchDetails';
import { PendingReport, usePendingReports } from './PendingReport';
import { archiveMatchFromHash, archiveMatchHash } from './routes';
import { usePageBreadcrumb } from '../../hooks/usePageBreadcrumb';
function ArchiveTableHints({ children }: { children: ReactNode }) {
  const [hint, setHint] = useState('');
  return (
    <Tooltip
      delay={400}
      type="description"
      onPayloadChange={(value) => setHint(String(value ?? ''))}
    >
      {children}
      <TooltipContent>{hint}</TooltipContent>
    </Tooltip>
  );
}

const PAGE_SIZE = 50;
export function MatchArchive({ actionsHost }: { actionsHost?: HTMLElement | null }) {
  const visible = usePanelVisible();
  const { api, state, notify, openModal, readMatches } = useApp(),
    { t, locale } = useI18n(),
    matches = useRequest<Match[]>(),
    [accounts, setAccounts] = useState<Account[]>([]),
    [account, setAccount] = useState(''),
    [fid, setFid] = useState(''),
    [adding, setAdding] = useState(false),
    [addError, setAddError] = useState<string | null>(null),
    [addDialog, setAddDialog] = useState(false),
    [scanning, setScanning] = useState(false),
    [hideUnknown, setHideUnknown] = useState(true),
    [view, setView] = useState<'grid' | 'list'>('grid'),
    [page, setPage] = useState(1),
    [sorting, setSorting] = useState<SortingState>([{ id: 'time', desc: true }]),
    [outcome, setOutcome] = useState<'all' | 'win' | 'loss'>('all');
  const compact = useIsMobile();
  const gridEdgeSpacing =
    view === 'grid' && '-my-1 shrink-0 overflow-hidden p-1 [scrollbar-gutter:stable]';
  const table = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLElement>(null);
  const detailPage = useRef<HTMLDivElement>(null);
  const [detailId, setDetailId] = useState(() => archiveMatchFromHash(location.hash));
  const previousDetail = useRef(detailId);
  const returnState = useRef<{ id: string; scrollTop: number; opener: HTMLElement | null }>({
    id: '',
    scrollTop: 0,
    opener: null,
  });
  useEffect(() => {
    const navigate = () => setDetailId(archiveMatchFromHash(location.hash));
    window.addEventListener('popstate', navigate);
    window.addEventListener('hashchange', navigate);
    return () => {
      window.removeEventListener('popstate', navigate);
      window.removeEventListener('hashchange', navigate);
    };
  }, []);
  useLayoutEffect(() => {
    if (detailId && detailPage.current) detailPage.current.scrollTop = 0;
    if (previousDetail.current && !detailId) {
      if (table.current) table.current.scrollTop = returnState.current.scrollTop;
      const opener = Array.from(
        panel.current?.querySelectorAll<HTMLButtonElement>('[data-match-open]') ?? [],
      ).find((button) => button.dataset.matchOpen === returnState.current.id);
      (returnState.current.opener?.isConnected
        ? returnState.current.opener
        : (opener ?? panel.current)
      )?.focus({ preventScroll: true });
    }
    previousDetail.current = detailId;
  }, [detailId]);
  const openMatch = useCallback((match: Match) => {
    const matchId = match.fid || match.id;
    const active = document.activeElement;
    const triggerId = active?.closest('[role="menu"]')?.getAttribute('aria-labelledby');
    const opener = triggerId
      ? document.getElementById(triggerId)
      : active instanceof HTMLElement && active.dataset.matchOpen === match.id
        ? active
        : null;
    returnState.current = { id: match.id, scrollTop: table.current?.scrollTop ?? 0, opener };
    history.pushState({ baArchiveDetail: true }, '', archiveMatchHash(matchId));
    setDetailId(matchId);
  }, []);
  const returnToArchive = useCallback(() => {
    if (history.state?.baArchiveDetail) history.back();
    else {
      history.replaceState(null, '', '#archive');
      setDetailId(null);
    }
  }, []);
  usePageBreadcrumb(
    'archive',
    detailId
      ? /^\d+$/.test(detailId)
        ? `${t('matchDetail')} #${detailId}`
        : `${t('matchDetail')} · ${t('matchLocalOnly')}`
      : null,
    returnToArchive,
    detailId && /^\d+$/.test(detailId) ? `#${detailId}` : t('matchLocalOnly'),
  );
  const navigateMatch = (matchId: string) => {
    history.replaceState(history.state, '', archiveMatchHash(matchId));
    setDetailId(matchId);
  };
  const validFid = /^\d+$/.test(fid.trim());
  const fidError = addError || (fid.trim() && !validFid ? t('matchIdInvalid') : null);
  const gridData = matches.data ?? matches.previewData;
  const pendingReports = usePendingReports(gridData);
  const filtered = useMemo(
    () =>
      [...(gridData || [])]
        .sort((a, b) => (b.endedAt || b.startedAt || 0) - (a.endedAt || a.startedAt || 0))
        .filter(
          (m) =>
            (outcome === 'all' || m.outcome === outcome) &&
            (!hideUnknown || m.outcome !== 'unknown' || pendingReports.has(m.id)),
        ),
    [gridData, outcome, hideUnknown, pendingReports],
  );
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, pages);
  const loading = !matches.data && (matches.pending || !matches.error);
  useLayoutEffect(() => {
    if (table.current) table.current.scrollTop = 0;
  }, [currentPage, account, outcome, hideUnknown, sorting, view]);
  const source = useRef({ readMatches, account });
  useLayoutEffect(() => {
    source.current = { readMatches, account };
  }, [readMatches, account]);
  const refresh = useCallback(
    () => matches.load(() => source.current.readMatches(source.current.account, true), true),
    [matches.load],
  );
  const scan = async () => {
    setScanning(true);
    try {
      await api.invoke('matches.scan', null);
    } catch (error) {
      notify(String(error), true);
    } finally {
      refresh();
      setScanning(false);
    }
  };
  useEffect(() => {
    if (!visible) return;
    void matches.load(() => readMatches(account), true);
  }, [visible, readMatches, account, matches.load]);
  useEffect(() => {
    if (!visible) return;
    void api
      .invoke('accounts.list', null)
      .then(setAccounts)
      .catch((e) => notify(String(e), true));
  }, [api, visible, state.matchesRevision]);
  const columns = useMemo<ColumnDef<Match>[]>(
    () => [
      {
        id: 'result',
        accessorKey: 'outcome',
        header: t('result'),
        size: locale === 'en' ? 120 : 84,
        cell: ({ row }) =>
          awaitingMatchReport(row.original) ? (
            <PendingReport compact />
          ) : (
            <Badge tone={outcomeTone(row.original.outcome)}>
              {t(
                row.original.restarted
                  ? 'restarted'
                  : !row.original.fid && row.original.outcome === 'unknown'
                    ? 'matchUnrecorded'
                    : row.original.outcome,
              )}
            </Badge>
          ),
      },
      ...archiveSummaryColumns(locale),
      {
        id: 'duration',
        accessorKey: 'durationSec',
        header: t('duration'),
        size: locale === 'en' ? 112 : 88,
        cell: ({ row }) => formatDuration(row.original.durationSec),
      },
      {
        id: 'time',
        accessorFn: (match) => match.endedAt ?? match.startedAt ?? 0,
        header: t('time'),
        size: locale === 'en' ? 184 : 168,
        cell: ({ row }) => formatTime(row.original.endedAt ?? row.original.startedAt, locale),
      },
      {
        id: 'account',
        accessorKey: 'localPersona',
        header: t('account'),
        size: 120,
        cell: ({ row }) =>
          row.original.localPersona ? (
            <TooltipTrigger
              payload={row.original.localPersona}
              render={
                <span
                  role="group"
                  className="block truncate"
                  tabIndex={0}
                  aria-label={row.original.localPersona}
                />
              }
            >
              {row.original.localPersona}
            </TooltipTrigger>
          ) : (
            '—'
          ),
      },
      {
        id: 'actions',
        header: t('actions'),
        size: locale === 'en' ? 144 : 128,
        meta: { align: 'right' },
        enableSorting: false,
        cell: ({ row }) => (
          <MatchArchiveActions
            match={row.original}
            onOpen={() => openMatch(row.original)}
            onUpdated={refresh}
          />
        ),
      },
    ],
    [api, account, locale, openMatch, matches.load],
  );
  const dataTable = useReactTable({
    data: filtered,
    columns,
    getRowId: (match) => match.id,
    state: { sorting, pagination: { pageIndex: currentPage - 1, pageSize: PAGE_SIZE } },
    onSortingChange: (updater) => {
      setSorting(updater);
      setPage(1);
    },
    onPaginationChange: (updater) => {
      const next =
        typeof updater === 'function'
          ? updater({ pageIndex: currentPage - 1, pageSize: PAGE_SIZE })
          : updater;
      setPage(next.pageIndex + 1);
    },
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    autoResetPageIndex: false,
  });
  const sequence = dataTable.getPrePaginationRowModel().rows.map((row) => row.original);
  const detailIndex = sequence.findIndex((match) => (match.fid || match.id) === detailId);
  const previous = sequence[detailIndex - 1];
  const next = detailIndex >= 0 ? sequence[detailIndex + 1] : undefined;
  const detailSummary = gridData?.find((match) => (match.fid || match.id) === detailId);
  const empty = (
    <Empty
      icon={<Icon icon={faBoxArchive} size={26} />}
      description={t('noMatchesHint')}
      action={
        outcome !== 'all' || account || hideUnknown ? (
          <Button
            onClick={() => {
              setOutcome('all');
              setAccount('');
              setHideUnknown(false);
              setPage(1);
            }}
          >
            {t('clearFilters')}
          </Button>
        ) : undefined
      }
    >
      {t(outcome !== 'all' || account || hideUnknown ? 'noFilteredMatches' : 'empty')}
    </Empty>
  );
  const accountOptions = [
    { value: 'all', label: t('allAccounts') },
    ...accounts.map((a) => ({ value: a.id, label: `${a.name} · #${a.id}` })),
  ];
  const filters = (
    <div className="archive-filters flex flex-wrap items-center gap-3 min-w-0 max-w-full [&>[data-slot='field-group']]:[container-type:normal] [&>[data-slot='field-group']]:w-auto [&>[data-slot='field-group']]:max-w-full [&>[data-slot='field-group']]:flex-none [&>[data-slot='field-group']:has(#archive-account)]:w-44 [&_[data-slot='field-content']]:flex-none [.archive-filter-popover_&]:flex-col [.archive-filter-popover_&]:items-stretch [.archive-filter-popover_&]:gap-4 [.archive-filter-popover_&>[data-slot='field-group']:has(#archive-account)]:w-full viewport-max-479:w-full viewport-max-479:[&>[data-slot='field-group']:has(#archive-account)]:w-full">
      <Field id="archive-account" label={t('account')} labelHidden>
        <Select
          items={accountOptions}
          value={account || 'all'}
          onValueChange={(value) => {
            if (value === null) return;
            setAccount(value === 'all' ? '' : value);
            setPage(1);
          }}
        >
          <SelectTrigger size="lg" id="archive-account">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {accountOptions.map(({ value, label }) => (
                <SelectItem key={value} value={value}>
                  {label}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      </Field>
      <TabsList size="lg" aria-label={t('result')} className="w-full md:w-fit">
        <TabsTrigger value="all">{t('allResults')}</TabsTrigger>
        <TabsTrigger value="win">{t('winsOnly')}</TabsTrigger>
        <TabsTrigger value="loss">{t('lossesOnly')}</TabsTrigger>
      </TabsList>
      <Toggle
        id="archive-hide-unknown"
        label={t('hideUnknownResults')}
        checked={hideUnknown}
        onChange={(value) => {
          setHideUnknown(value);
          setPage(1);
        }}
      />
    </div>
  );
  const addButton = (
    <Button size="lg" variant="default" onClick={() => setAddDialog(true)}>
      <Icon icon={faPlus} />
      {t('addMatch')}
    </Button>
  );
  return (
    <>
      <Tabs
        render={<section ref={panel} />}
        value={outcome}
        onValueChange={(value) => {
          if (value === 'all' || value === 'win' || value === 'loss') {
            setOutcome(value);
            setPage(1);
          }
        }}
        className="archive-panel mx-auto flex min-h-0 w-full max-w-360 flex-1 flex-col gap-3.5 p-6 viewport-max-767:p-5"
        aria-label={t('archive')}
        hidden={Boolean(detailId)}
        tabIndex={-1}
      >
        <div
          className={cn(
            'archive-toolbar flex flex-wrap items-center gap-3 justify-between viewport-max-479:w-full',
            gridEdgeSpacing,
          )}
        >
          {compact ? (
            <div className="archive-compact-actions flex w-full items-center justify-between gap-3">
              <Popover>
                <Button
                  render={<PopoverTrigger />}
                  size="lg"
                  aria-label={t('archiveFilters')}
                  aria-description={t('activeFilters', {
                    count:
                      Number(Boolean(account)) + Number(outcome !== 'all') + Number(hideUnknown),
                  })}
                >
                  <SlidersHorizontal data-icon="inline-start" aria-hidden="true" />
                  {t('archiveFilters')}
                  <Badge>
                    {Number(Boolean(account)) + Number(outcome !== 'all') + Number(hideUnknown)}
                  </Badge>
                </Button>
                <PopoverContent
                  keepMounted
                  align="start"
                  className="archive-filter-popover w-80 max-w-[calc(100vw-2rem)]"
                >
                  <PopoverHeader>
                    <PopoverTitle>{t('archiveFilters')}</PopoverTitle>
                    <PopoverDescription>{t('archiveFilterHint')}</PopoverDescription>
                  </PopoverHeader>
                  {filters}
                </PopoverContent>
              </Popover>
              {addButton}
            </div>
          ) : (
            filters
          )}
          <div className="archive-results-actions flex flex-wrap items-center gap-3 shrink-0 max-w-full ml-auto [&_small]:whitespace-nowrap viewport-max-479:ml-0 viewport-max-479:w-full viewport-max-479:justify-end">
            <small className="muted text-muted-foreground inline-flex items-center gap-1 tabular-nums">
              {t('samples')}:{' '}
              {loading && !gridData ? (
                <Skeleton className="h-3 w-[3ch]" aria-hidden="true" />
              ) : (
                filtered.length
              )}
            </small>
            <ToggleGroup
              size="lg"
              deselectable={false}
              variant="outline"
              aria-label={t('archiveView')}
              value={[view]}
              onValueChange={([value]) => {
                if (value === 'grid' || value === 'list') setView(value);
              }}
            >
              <ToggleGroupItem value="grid" aria-label={t('gridView')}>
                <LayoutGrid aria-hidden="true" />
              </ToggleGroupItem>
              <ToggleGroupItem value="list" aria-label={t('listView')}>
                <List aria-hidden="true" />
              </ToggleGroupItem>
            </ToggleGroup>
            <Button
              size="lg"
              disabled={matches.pending || scanning}
              onClick={() => void scan()}
              aria-busy={scanning}
            >
              <Icon
                icon={faArrowsRotate}
                size={15}
                spin={matches.pending || scanning}
                aria-hidden="true"
              />
              {t(scanning ? 'scanningLogs' : 'refresh')}
            </Button>
            {!compact && addButton}
          </div>
        </div>
        <TabsContent value={outcome} className="flex min-h-0 min-w-0 flex-col gap-3.5">
          {matches.error && <Notice error>{matches.error}</Notice>}
          {view === 'grid' ? (
            <div
              className="archive-grid-viewport flex-1 min-h-0 overflow-auto [scrollbar-gutter:stable] [scroll-padding-block:var(--scroll-fade-size,_1rem)] p-1 scroll-fade scroll-fade-4"
              ref={table}
              tabIndex={0}
              aria-busy={matches.pending}
            >
              {dataTable.getRowModel().rows.length ? (
                <Tooltip delay={400} type="description">
                  <ul
                    className="archive-grid grid grid-cols-[repeat(auto-fill,_minmax(min(100%,_25rem),_1fr))] [align-items:start] gap-4 [&>li]:min-w-0"
                    aria-label={t('archive')}
                  >
                    {dataTable.getRowModel().rows.map((row) => (
                      <li
                        key={row.id}
                        className="[content-visibility:auto] [contain-intrinsic-block-size:auto_22rem]"
                      >
                        {loading ? (
                          <MatchArchiveCardSkeleton match={row.original} />
                        ) : (
                          <MatchArchiveCard
                            match={row.original}
                            waiting={pendingReports.has(row.original.id)}
                            onOpen={openMatch}
                            openModal={openModal}
                          />
                        )}
                      </li>
                    ))}
                  </ul>
                  <TooltipContent>{t('ELO')}</TooltipContent>
                </Tooltip>
              ) : loading ? (
                <>
                  <LoadingStatus />
                  <ul
                    className="archive-grid grid grid-cols-[repeat(auto-fill,_minmax(min(100%,_25rem),_1fr))] [align-items:start] gap-4 [&>li]:min-w-0"
                    aria-label={t('archive')}
                    aria-busy="true"
                  >
                    {Array.from({ length: 6 }, (_, index) => (
                      <li key={index}>
                        <MatchArchiveCardSkeleton />
                      </li>
                    ))}
                  </ul>
                </>
              ) : (
                empty
              )}
            </div>
          ) : (
            <div className={dataTableFrameClasses}>
              <ArchiveTableHints>
                <DataTable
                  table={dataTable}
                  label={t('archive')}
                  pending={matches.pending || loading}
                  loading={loading}
                  loadingRows={dataTable.getRowModel().rows.length || PAGE_SIZE}
                  scrollRef={table}
                  className="archive-table [&_table]:table-fixed"
                  fillColumn="map"
                  empty={empty}
                  onRowOpen={openMatch}
                />
              </ArchiveTableHints>
              <OverflowHint viewport={table} />
            </div>
          )}
          <div
            className={cn(
              "results-pagination shrink-0 mt-auto [&_[data-slot='pagination']]:py-0.5",
              gridEdgeSpacing,
            )}
          >
            <Pagination
              page={currentPage}
              pageSize={PAGE_SIZE}
              total={filtered.length}
              label={t('archivePagination')}
              onPageChange={(value) => dataTable.setPageIndex(value - 1)}
              showSinglePage
              pending={loading}
            />
          </div>
        </TabsContent>
        <Dialog
          open={addDialog}
          initialFocus="#match-id"
          title={t('addMatch')}
          dismissible={!adding}
          onClose={() => {
            if (!adding) {
              setAddDialog(false);
              setAddError(null);
            }
          }}
        >
          <form
            className="add-match-form flex flex-col gap-5"
            aria-busy={adding}
            onSubmit={(e) => {
              e.preventDefault();
              if (adding || !validFid) return;
              setAdding(true);
              setAddError(null);
              void api
                .invoke('matches.add', { fid: fid.trim() })
                .then(() => {
                  setFid('');
                  setAddDialog(false);
                  notify(t('success'));
                  refresh();
                })
                .catch((e) => setAddError(String(e)))
                .finally(() => setAdding(false));
            }}
          >
            <FieldGroup>
              <FormField
                data-invalid={Boolean(fidError) || undefined}
                data-disabled={adding || undefined}
              >
                <FieldLabel htmlFor="match-id">{t('matchId')}</FieldLabel>
                <Input
                  id="match-id"
                  autoComplete="off"
                  disabled={adding}
                  inputMode="numeric"
                  placeholder="8050000"
                  value={fid}
                  onChange={(e) => {
                    setFid(e.target.value);
                    setAddError(null);
                  }}
                  maxLength={32}
                  aria-invalid={Boolean(fidError) || undefined}
                  aria-describedby={fidError ? 'match-id-error' : 'match-id-hint'}
                />
                {fidError ? (
                  <FieldError id="match-id-error">{fidError}</FieldError>
                ) : (
                  <FieldDescription id="match-id-hint">{t('matchIdHint')}</FieldDescription>
                )}
              </FormField>
            </FieldGroup>
            <DialogActions>
              <Button
                variant="default"
                type="submit"
                disabled={adding || !validFid}
                aria-busy={adding}
              >
                {adding ? (
                  <Spinner data-icon="inline-start" aria-hidden="true" />
                ) : (
                  <Icon icon={faPlus} data-icon="inline-start" />
                )}
                {t(adding ? 'loading' : 'addMatch')}
              </Button>
              <Button
                disabled={adding}
                onClick={() => {
                  setAddDialog(false);
                  setAddError(null);
                }}
              >
                {t('cancel')}
              </Button>
            </DialogActions>
          </form>
        </Dialog>
      </Tabs>
      {detailId && (
        <div
          className="match-detail-page flex-1 min-h-0 overflow-auto px-6 [scrollbar-gutter:stable] viewport-max-767:px-5"
          ref={detailPage}
        >
          <MatchDetails
            key={detailId}
            matchId={detailId}
            summary={detailSummary}
            actionsHost={actionsHost}
            onPrevious={previous ? () => navigateMatch(previous.fid || previous.id) : undefined}
            onNext={next ? () => navigateMatch(next.fid || next.id) : undefined}
            position={detailIndex + 1}
            total={sequence.length}
          />
        </div>
      )}
    </>
  );
}
