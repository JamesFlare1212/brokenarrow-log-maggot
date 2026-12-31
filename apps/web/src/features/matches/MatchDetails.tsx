import { useAnalyticsSection } from '@/app/analytics';
import { TeamPerspective } from '@/lib/team-colors';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Clock3,
  Copy,
  ExternalLink,
  Play,
  RefreshCw,
} from 'lucide-react';
import { BATRACE_ORIGIN, type Match, type Replay } from '@ba/contracts';
import {
  awaitingMatchReport,
  errorMessage,
  formatDelta,
  formatDuration,
  formatMetric,
  formatTime,
  matchTitles,
  mergeMatch,
  teamLabel,
} from '@ba/shared';
import { createPortal } from 'react-dom';
import { Separator } from '@/components/ui/separator';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Skeleton } from '@/components/ui/skeleton';
import { TooltipButton } from '../../components/Tooltip';
import { Notice } from '../../components/ui';
import { LoadingStatus } from '../../components/LoadingState';
import { GameVersion } from './GameVersion';
import { useApp } from '../../app/state';
import { useRequest } from '../../hooks/useRequest';
import { useI18n } from '../../hooks/useI18n';
import { useCopyText } from '../../hooks/useCopyText';
import { cn } from '@/lib/utils';
import { eloChangeClass, matchEloDelta } from '@/lib/elo';
import { ReviewTabs } from './ReviewTabs';
import { PendingReport, usePendingReports } from './PendingReport';
import { archiveMatchHash } from './routes';
import { MatchTimeline } from './MatchTimeline';
import type { ReplayTarget } from '../timeline/model';
import { matchSections, defaultSections, type PrimaryView, type DetailView } from './detail-model';

export function MatchDetails({
  matchId,
  summary,
  actionsHost,
  onPrevious,
  onNext,
  position,
  total,
  renderDialog,
}: {
  matchId: string;
  summary?: Match;
  actionsHost?: HTMLElement | null;
  onPrevious?: () => void;
  onNext?: () => void;
  position?: number;
  total?: number;
  renderDialog?: (content: ReactNode, actions: ReactNode) => ReactNode;
}) {
  const { api, access, state, openModal, notify, recordingRetired } = useApp();
  const { t, locale } = useI18n();
  const copyText = useCopyText();
  const request = useRequest<Match>();
  const replayRequest = useRequest<Replay[]>();
  const [view, setView] = useState<PrimaryView | 'timeline'>(() =>
    !renderDialog &&
    typeof location !== 'undefined' &&
    location.hash === archiveMatchHash(matchId, true)
      ? 'timeline'
      : 'comparison',
  );
  const [pages, setPages] = useState<Record<PrimaryView, DetailView>>(defaultSections);
  useAnalyticsSection(view === 'timeline' ? 'review_timeline' : `review_${pages[view]}`);
  const [playerId, setPlayer] = useState<string | null>(null);
  const [target, setTarget] = useState<ReplayTarget>();
  const enter = (value: PrimaryView | 'timeline', next?: ReplayTarget) => {
    setView(value);
    setTarget(next);
    if (!renderDialog && value !== 'timeline' && location.hash === archiveMatchHash(matchId, true))
      history.replaceState(history.state, '', archiveMatchHash(matchId));
  };
  const openPlayer = (id: string) => {
    setPlayer(id);
    enter('personal');
    heading.current?.focus({ preventScroll: true });
    heading.current?.scrollIntoView?.({ block: 'nearest' });
  };

  useEffect(() => {
    if (renderDialog) return;
    const timeline = archiveMatchHash(matchId, true);
    const navigate = (event: HashChangeEvent) => {
      if (location.hash === timeline) setView('timeline');
      else if (location.hash === archiveMatchHash(matchId) && event.oldURL.endsWith(timeline))
        setView('comparison');
    };
    window.addEventListener('hashchange', navigate);
    return () => window.removeEventListener('hashchange', navigate);
  }, [renderDialog, matchId]);
  const [timelineRefresh, setTimelineRefresh] = useState(0);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
  const togglePlayer = useCallback(
    (id: string) =>
      setExpanded((current) => {
        const next = new Set(current);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      }),
    [],
  );
  const heading = useRef<HTMLHeadingElement>(null);
  const localRequest = !/^\d+$/.test(matchId);
  useEffect(() => {
    void request.load(() =>
      localRequest
        ? api.invoke('matches.local', { id: matchId })
        : api.invoke('matches.detail', { fid: matchId, force: false }),
    );
  }, [api, matchId, localRequest, request.load]);
  useEffect(() => {
    if (recordingRetired) return;
    void replayRequest.load(
      async () =>
        localRequest
          ? []
          : (await api.invoke('replays.list', null)).filter((replay) => replay.fid === matchId),
      true,
    );
  }, [api, matchId, localRequest, recordingRetired, state.replaysRevision, replayRequest.load]);
  const archivePage = !renderDialog;
  useEffect(() => {
    if (archivePage && !document.activeElement?.closest('[data-development-layer]'))
      heading.current?.focus({ preventScroll: true });
  }, [archivePage, matchId]);
  const match = useMemo(() => {
    const detail = request.data;
    if (!detail || !summary || !awaitingMatchReport(detail))
      return detail ?? summary ?? request.previewData ?? null;
    return summary.outcome !== 'unknown' ? summary : mergeMatch(detail, summary);
  }, [request.data, request.previewData, summary]);
  const waiting = usePendingReports(match).size > 0;
  const followLocal = waiting && !archivePage;
  useEffect(() => {
    if (!followLocal) return;
    let current = true;
    void api
      .invoke('matches.local', { id: matchId })
      .then((latest) => {
        if (current) request.setData(latest);
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [api, followLocal, matchId, state.matchesRevision, request.setData]);
  const localOnly = match ? !match.fid : localRequest;
  const remoteFid = match?.fid || (!localRequest ? matchId : null);
  const canOpenBatrace = !localOnly && !!remoteFid && match?.mode !== 'pve';
  const loading = !request.data && (request.pending || !request.error) && !waiting;
  const titles = useMemo(() => (match ? (match.titles ?? matchTitles(match)) : {}), [match]);
  const delta = match ? matchEloDelta(match) : null;
  const refresh = () => {
    if (localOnly) return;
    setTimelineRefresh((version) => version + 1);
    void request.load(() => api.invoke('matches.detail', { fid: remoteFid!, force: true }), true);
    if (recordingRetired) return;
    void replayRequest.load(
      async () =>
        (await api.invoke('replays.list', null)).filter((replay) => replay.fid === remoteFid),
      true,
    );
  };
  const batraceAction = (
    <Button
      variant={archivePage ? 'outline' : 'ghost'}
      size={archivePage ? 'default' : 'icon'}
      aria-label={t('openBatrace')}
      className={
        archivePage
          ? '@max-[38rem]/match-detail:size-(--control-standard) @max-[38rem]/match-detail:p-0'
          : undefined
      }
      disabled={!canOpenBatrace || !access.method('external.open')}
      onClick={() =>
        void api
          .invoke('external.open', { url: `${BATRACE_ORIGIN}/match/${remoteFid}` })
          .catch((error) => notify(errorMessage(error), true))
      }
    >
      {archivePage && (
        <span aria-hidden="true" className="@max-[38rem]/match-detail:hidden">
          BATrace
        </span>
      )}
      <ExternalLink aria-hidden="true" />
    </Button>
  );
  const refreshLabel = t(archivePage ? 'matchRefreshCurrent' : 'refresh');
  const refreshAction = (
    <TooltipButton
      variant="ghost"
      size="icon"
      aria-label={refreshLabel}
      disabled={localOnly || request.pending || replayRequest.pending}
      tooltip={localOnly ? t('matchLocalOnlyHint') : refreshLabel}
      aria-busy={request.pending || replayRequest.pending}
      onClick={refresh}
    >
      <RefreshCw className={cn(request.pending && 'animate-spin')} aria-hidden="true" />
    </TooltipButton>
  );
  const localTeam = match?.players.find((p) => p.id === match.localPlayerId)?.teamId;
  const details = (
    <div className="match-details [.match-detail-page>&]:py-6 @container/match-detail flex flex-col gap-5 w-full max-w-384 mx-auto viewport-max-767:[.match-detail-page>&]:py-5">
      {request.pending && !waiting && <LoadingStatus />}
      {request.error && !waiting && <Notice error>{request.error}</Notice>}
      {match?.warning && !waiting && (
        <Notice>
          {match.warning === 'Cached match data; BATrace is unavailable'
            ? t('matchCachedWarning')
            : match.warning}
        </Notice>
      )}
      {localOnly && <Notice>{t('matchLocalOnlyHint')}</Notice>}
      <div className="match-overview flex justify-between items-start gap-4">
        <div className="match-identity min-w-0 flex-1 ps-2">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 @max-[26rem]/match-detail:flex-col @max-[26rem]/match-detail:items-start">
            <h2
              ref={heading}
              tabIndex={-1}
              className="min-w-0 max-w-full text-[1.75rem] font-semibold leading-tight wrap-anywhere match-detail-max-36:text-[1.375rem]"
            >
              {!match && loading ? (
                <Skeleton className="h-[1.25em] w-36 max-w-full" />
              ) : (
                match?.map || '—'
              )}
            </h2>
            <div className="flex items-center gap-1 text-muted-foreground text-xs">
              {localOnly ? (
                <Badge variant="outline">{t('matchLocalOnly')}</Badge>
              ) : (
                <>
                  <span>#{remoteFid}</span>
                  <TooltipButton
                    variant="ghost"
                    size="icon-xs"
                    aria-label={t('matchCopyId')}
                    onClick={() => remoteFid && void copyText(remoteFid)}
                  >
                    <Copy aria-hidden="true" />
                  </TooltipButton>
                </>
              )}
            </div>
          </div>
          <div className="match-metadata flex items-center gap-3 text-muted-foreground text-[0.75rem] flex-wrap mt-1.5 [&>span]:inline-flex [&>span]:items-center [&>span]:gap-1 [&_svg]:w-3.5 [&_svg]:h-3.5">
            <Badge variant="secondary">
              {match
                ? t(localOnly && match.mode === 'unknown' ? 'matchUnrecorded' : match.mode)
                : '—'}
            </Badge>
            {(localOnly || waiting) && match?.points != null && (
              <span>
                {t('matchLogPoints')} <span>{formatMetric(match.points)}</span>
              </span>
            )}
            {(localOnly || waiting) && match?.localDeck && (
              <span>
                {t('matchLocalDeck')} <span className="wrap-anywhere">{match.localDeck}</span>
              </span>
            )}
            {match?.restarted ? (
              <span>{t('restarted')}</span>
            ) : match?.outcome === 'spectator' ? (
              <span>{t('spectator')}</span>
            ) : null}
            <span>
              <Clock3 aria-hidden="true" />
              {!match && loading ? (
                <Skeleton className="h-4 w-12" />
              ) : (
                formatDuration(match?.durationSec ?? null)
              )}
            </span>
            <span>
              {!match && loading ? (
                <Skeleton className="h-4 w-32" />
              ) : (
                formatTime(match?.endedAt ?? match?.startedAt ?? null, locale)
              )}
            </span>
            {match?.clientVersion && <GameVersion version={match.clientVersion} />}
          </div>
        </div>
        <div className="match-outcome flex min-w-32 shrink-0 flex-col items-end gap-1.5 text-right whitespace-nowrap @max-[34rem]/match-detail:min-w-26 @max-[34rem]/match-detail:[&>strong]:text-[1.375rem] @max-[24rem]/match-detail:min-w-20 @max-[24rem]/match-detail:[&>strong]:flex-col @max-[24rem]/match-detail:[&>strong]:items-end @max-[24rem]/match-detail:[&>strong]:gap-0 [&>strong]:flex [&>strong]:items-baseline [&>strong]:gap-1.5 [&>strong]:text-[1.875rem] [&>strong]:font-semibold [&>strong]:tabular-nums [&_strong>span]:text-[0.75rem] [&_strong>span]:text-muted-foreground [&_strong>span]:font-normal">
          {waiting && <PendingReport responsive />}
          {(!waiting || delta !== null) && (
            <strong className={eloChangeClass(delta)}>
              {!match && loading ? <Skeleton className="h-[1em] w-[3.2em]" /> : formatDelta(delta)}
              <span>ELO</span>
            </strong>
          )}
        </div>
      </div>
      <Tabs
        value={view}
        onValueChange={(value) => enter(value as typeof view)}
        className="min-w-0 gap-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <div className="min-w-0 max-w-full overflow-x-auto py-1">
            <TabsList
              variant="line"
              aria-label={t('matchDetailView')}
              data-testid="match-detail-views"
            >
              {(Object.keys(matchSections) as PrimaryView[]).map((value) => (
                <TabsTrigger key={value} value={value}>
                  {t(`matchMetrics.${value}`)}
                </TabsTrigger>
              ))}
              <TabsTrigger value="timeline" className="ms-2">
                {t('matchTimeline')}
              </TabsTrigger>
            </TabsList>
          </div>
          <div className="match-detail-actions empty:hidden ml-auto flex min-w-0 max-w-full flex-wrap items-center justify-end gap-2">
            {replayRequest.data?.map((replay, index) => (
              <Button
                variant={index === 0 ? 'default' : 'outline'}
                key={replay.id}
                disabled={!access.method('replays.play')}
                onClick={() =>
                  openModal({
                    type: 'replay',
                    id: replay.id,
                    title: replay.uploaderName || replay.map,
                  })
                }
              >
                <Play data-icon="inline-start" aria-hidden="true" />
                {t('matchWatchReplay')}
                {replayRequest.data!.length > 1 &&
                  ` · ${replay.uploaderName || teamLabel(replay.teamId)}`}
              </Button>
            ))}
            {archivePage && batraceAction}
          </div>
        </div>
        {replayRequest.error && (
          <Notice error>
            {t('matchReplayError')}: {replayRequest.error}
          </Notice>
        )}
        {view !== 'timeline' && (
          <TabsContent value={view} className="min-w-0">
            <ReviewTabs
              primary={view}
              view={pages[view]}
              setView={(next) => setPages((prior) => ({ ...prior, [view]: next }))}
              match={match}
              titles={titles}
              loading={loading}
              waiting={waiting}
              expanded={expanded}
              onTogglePlayer={togglePlayer}
              playerId={playerId}
              setPlayer={setPlayer}
              onPlayer={openPlayer}
              onSeek={(next) => {
                enter('timeline', next);
                heading.current?.scrollIntoView?.({ block: 'nearest' });
              }}
              refreshVersion={timelineRefresh}
            />
          </TabsContent>
        )}
        <TabsContent value="timeline" className="min-w-0">
          <MatchTimeline
            key={matchId}
            fid={localRequest ? null : matchId}
            mode={match?.fid === matchId ? match.mode : undefined}
            duration={match?.durationSec}
            initialTarget={target}
            refreshVersion={timelineRefresh}
            report={
              waiting ? 'waiting' : match && match.outcome !== 'unknown' ? 'ready' : undefined
            }
          />
        </TabsContent>
      </Tabs>
    </div>
  );
  const content = <TeamPerspective value={localTeam === 1 ? 1 : 0}>{details}</TeamPerspective>;
  if (renderDialog)
    return renderDialog(
      content,
      <>
        {batraceAction}
        {refreshAction}
      </>,
    );
  return (
    <>
      {actionsHost &&
        createPortal(
          <>
            <div
              role="group"
              aria-label={t('matchDetail')}
              className="match-detail-navigation flex shrink-0 items-center gap-1 @max-[24rem]/topbar:gap-0"
            >
              {position !== undefined && total !== undefined && (
                <span className="mr-1 text-xs text-muted-foreground tabular-nums whitespace-nowrap @max-[24rem]/topbar:sr-only">
                  {position > 0 ? `${position} / ${total}` : '—'}
                </span>
              )}
              <TooltipButton
                variant="ghost"
                size="icon"
                aria-label={t('matchPrevious')}
                disabled={!onPrevious}
                onClick={onPrevious}
              >
                <ChevronLeft aria-hidden="true" />
              </TooltipButton>
              <TooltipButton
                variant="ghost"
                size="icon"
                aria-label={t('matchNext')}
                disabled={!onNext}
                onClick={onNext}
              >
                <ChevronRight aria-hidden="true" />
              </TooltipButton>
              {refreshAction}
            </div>
            <Separator
              orientation="vertical"
              className="ml-2 data-vertical:h-4 data-vertical:self-center @max-[24rem]/topbar:ml-1"
            />
          </>,
          actionsHost,
        )}
      {content}
    </>
  );
}
