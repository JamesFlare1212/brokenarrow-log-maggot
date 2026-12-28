import { useEffect, useState, type ReactNode } from 'react';
import {
  ChartScatter,
  Crosshair,
  Grid3X3,
  Shield,
  Swords,
  Target,
  Truck,
  UserRound,
  Waypoints,
} from 'lucide-react';
import type { Match, MatchTimelineResult, MatchTitle } from '@ba/contracts';
import { useApp } from '@/app/state';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Empty, Notice } from '@/components/ui';
import { Skeleton } from '@/components/ui/skeleton';
import { useI18n } from '@/hooks/useI18n';
import { useRequest } from '@/hooks/useRequest';
import { matchSections, type PrimaryView, type DetailView } from './detail-model';
import { MatchScoreboard } from './MatchScoreboard';
import { TeamComparison } from './TeamComparison';
import { PersonalReview } from './PersonalReview';
import { Relations } from './Relations';
import { ReviewEvents } from './ReviewEvents';
import type { ReplayTarget } from '../timeline/model';

const icons = {
  core: Shield,
  combat: Swords,
  support: Truck,
  summary: UserRound,
  opponents: Crosshair,
  contribution: Target,
  distribution: ChartScatter,
  matrix: Grid3X3,
  logistics: Waypoints,
};

export function ReviewTabs({
  primary,
  view,
  setView,
  match,
  titles,
  loading,
  waiting,
  expanded,
  onTogglePlayer,
  playerId,
  setPlayer,
  onPlayer,
  onSeek,
  refreshVersion,
}: {
  primary: PrimaryView;
  view: DetailView;
  setView: (v: DetailView) => void;
  match: Match | null;
  titles: Record<string, MatchTitle[]>;
  loading: boolean;
  waiting: boolean;
  expanded: ReadonlySet<string>;
  onTogglePlayer: (id: string) => void;
  playerId: string | null;
  setPlayer: (id: string) => void;
  onPlayer: (id: string) => void;
  onSeek: (target: ReplayTarget) => void;
  refreshVersion: number;
}) {
  const { t } = useI18n();
  const { api } = useApp();
  const request = useRequest<MatchTimelineResult>();
  const fid = match?.fid,
    eligible = !!fid && !waiting && match?.mode !== 'pve' && !!match.players.length;
  const needsReplay = eligible && (view === 'summary' || view === 'opponents' || view === 'matrix');
  const [loaded, setLoaded] = useState<{ fid: string; version: number; api: typeof api }>();
  const fresh = loaded?.fid === fid && loaded?.api === api && loaded?.version === refreshVersion;
  useEffect(() => {
    if (!needsReplay || !fid || fresh) return;
    const force = refreshVersion > 0;
    void request.load(() => api.invoke('matches.timeline', { fid, force }));
    setLoaded({ fid, version: refreshVersion, api });
  }, [fid, needsReplay, api, refreshVersion, fresh, request.load]);
  const replay = fresh ? request.data?.data : null;
  const players = match?.players.filter((p) => p.teamId === 0 || p.teamId === 1) ?? [];
  const player = players.find((p) => p.id === (playerId ?? match?.localPlayerId)) ?? players[0];
  const empty = <Empty>{t('noMatchStatistics')}</Empty>;
  let content: ReactNode = empty;
  if (view === 'core' || view === 'combat' || view === 'support') {
    if (match?.players.length || loading || waiting)
      content = (
        <section className="match-players flex flex-col gap-3.5" aria-label={t('matchScoreboard')}>
          <TeamComparison match={match} group={view} loading={loading || waiting} />
          <MatchScoreboard
            match={match}
            titles={titles}
            group={view}
            loading={loading || (waiting && !match?.players.length)}
            waiting={waiting}
            expanded={expanded}
            onTogglePlayer={onTogglePlayer}
          />
        </section>
      );
  } else if (match && player) {
    const props = { match, titles, onPlayer, players, player };
    const activity =
      needsReplay && (!fresh || request.pending) ? (
        <Skeleton className="h-64 w-full" />
      ) : replay ? (
        <ReviewEvents {...props} view={view} replay={replay} onSeek={onSeek} />
      ) : (
        <Empty
          action={
            eligible ? (
              <Button
                variant="outline"
                onClick={() =>
                  void request.load(() =>
                    api.invoke('matches.timeline', { fid: fid!, force: true }),
                  )
                }
              >
                {t('retry')}
              </Button>
            ) : undefined
          }
        >
          {t(waiting ? 'matchTimelinePending' : 'review.noReplay')}
        </Empty>
      );
    if (view === 'matrix') content = activity;
    else if (view === 'distribution' || view === 'logistics')
      content = (
        <Relations
          {...props}
          view={view}
          setPlayer={setPlayer}
          waiting={waiting}
          refreshVersion={refreshVersion}
        />
      );
    else
      content = (
        <PersonalReview {...props} view={view} setPlayer={setPlayer}>
          {activity}
        </PersonalReview>
      );
  } else if (loading) content = <Skeleton className="h-64 w-full" />;
  return (
    <Tabs
      value={view}
      onValueChange={(v) => setView(v as DetailView)}
      className="min-w-0 gap-3.5"
      data-testid="review-tabs"
    >
      <div className="max-w-full min-w-0 overflow-x-auto">
        <TabsList
          aria-label={t('matchMetrics.' + primary)}
          className="h-auto! gap-0.5 [--tabs-inset:--spacing(1)]"
        >
          {matchSections[primary].map((k) => {
            const Icon = icons[k];
            return (
              <TabsTrigger
                key={k}
                value={k}
                className="h-8 gap-2 px-3 text-[13px] @max-[32rem]/match-detail:px-2 @max-[32rem]/match-detail:text-xs"
              >
                <Icon aria-hidden className="@max-[32rem]/match-detail:hidden" />
                {t('matchMetrics.' + k)}
              </TabsTrigger>
            );
          })}
        </TabsList>
      </div>
      {needsReplay && fresh && request.error && <Notice error>{request.error}</Notice>}
      <TabsContent className="min-w-0" value={view}>
        {content}
      </TabsContent>
    </Tabs>
  );
}
