import { useTeamColors } from '@/lib/team-colors';
import { useState, type ReactNode } from 'react';
import type { MatchPlayer } from '@ba/contracts';
import { formatMetric, formatDelta, teamLabel } from '@ba/shared';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { PlayerMenu, TeamLabel } from '../timeline/presentation';
import { Empty } from '@/components/ui';
import { cn } from '@/lib/utils';
import { useI18n } from '@/hooks/useI18n';
import { detailShapeClasses } from '@/lib/surfaces';
import {
  metricValue,
  matchMetricLabels,
  playerEloDelta,
  playerMetric,
  sortPlayers,
  total,
  type MatchMetric,
} from './detail-model';
import { Bar, Name, PlayerAwards, Options, signClass, type PlayerReviewData } from './ReviewParts';

const kpis = {
  summary: ['destructionScore', 'lossesScore', 'net', 'dlRatio'],
  opponents: ['killed', 'lossCount', 'damageDealt', 'damageReceived'],
  contribution: ['supplyProvided', 'supplyFromAllies', 'netSupply', 'objectivesCaptured'],
} as const;
const comparison = [
  'supplyProvided',
  'supplyFromAllies',
  'supplyPoints',
  'objectivesCaptured',
  'supplyDestroyed',
  'exp',
] as const;
function PlayerMetric({
  player,
  team,
  metric,
}: {
  player: MatchPlayer;
  team: MatchPlayer[];
  metric: MatchMetric;
}) {
  const { t } = useI18n();
  const n = metricValue(player, metric);
  const sum = total(team, metric);
  const rank = ['net', 'dlRatio', 'netSupply', 'objectivesCaptured'].includes(metric);
  const context =
    n == null
      ? '—'
      : rank
        ? t('review.rank', {
            rank: 1 + team.filter((p) => (metricValue(p, metric) ?? -Infinity) > n).length,
          })
        : sum
          ? t(
              team.some((p) => metricValue(p, metric) === null)
                ? 'review.recordedShare'
                : 'review.share',
              { value: Math.round((n * 100) / sum) + '%' },
            )
          : '—';
  return (
    <div className="grid gap-1 px-4 @max-[24rem]/match-detail:px-3">
      <div className="text-muted-foreground text-xs">{t(matchMetricLabels[metric])}</div>
      <strong
        className={cn(
          'text-2xl font-semibold tracking-tight leading-7',
          (metric === 'net' || metric === 'netSupply') && signClass(n),
        )}
      >
        {playerMetric(player, metric)}
      </strong>
      <div className="text-xs text-muted-foreground">{context}</div>
    </div>
  );
}

export function PersonalReview(
  props: PlayerReviewData & { view: keyof typeof kpis; children: ReactNode },
) {
  const { t } = useI18n();
  const { match, players, player, view, setPlayer, children } = props;
  const team = players.filter((p) => p.teamId === player.teamId);
  const elo = playerEloDelta(player);
  return (
    <div className="grid min-w-0 gap-3.5 tabular-nums" data-testid="personal-review">
      <div className="flex items-center gap-2 flex-wrap">
        <PlayerMenu
          label={t('review.reviewPlayer')}
          players={players.map(({ id, name, teamId }) => ({ id, name, team: teamId! }))}
          localId={match.localPlayerId}
          value={player.id}
          onChange={setPlayer}
          allowAll={false}
        />
        <PlayerAwards {...props} />
        <div className="ml-auto flex items-center gap-2 text-xs text-muted-foreground">
          <TeamLabel team={player.teamId} />
          {elo !== null && (
            <>
              · {formatMetric(player.oldRating, 0)} → {formatMetric(player.newRating, 0)}{' '}
              <strong className={signClass(elo)}>{formatDelta(elo)}</strong>
            </>
          )}
        </div>
      </div>
      <Card
        size="sm"
        className="grid grid-cols-4 gap-0 divide-x @max-[36rem]/match-detail:grid-cols-2 @max-[36rem]/match-detail:gap-y-4 @max-[36rem]/match-detail:[&>div:nth-child(2)]:border-0"
      >
        {kpis[view].map((k) => (
          <PlayerMetric key={k} metric={k} team={team} player={player} />
        ))}
      </Card>
      {view === 'contribution' ? <Contribution {...props} team={team} /> : children}
    </div>
  );
}
function Contribution({
  player,
  team,
  match,
  setPlayer,
}: PlayerReviewData & { team: MatchPlayer[] }) {
  const { teamText, teamBackground } = useTeamColors();
  const { t } = useI18n();
  const [base, setBase] = useState('review.mean');
  const mates = team.filter((p) => p.id !== player.id);
  const feed = sortPlayers(team, 'supplyProvided');
  const totalProvided = total(team, 'supplyProvided');
  const color = player.teamId ?? 0;
  return (
    <>
      <Card size="sm" className="gap-4 px-5 @max-[30rem]/match-detail:px-3">
        <div className="flex justify-between gap-2 items-center flex-wrap">
          <h3 className="font-semibold text-base">{t('review.compare')}</h3>
          <Options
            label={t('review.compare')}
            options={['review.mean', 'review.max']}
            value={base}
            onChange={setBase}
          />
        </div>
        <div className="grid gap-4">
          {comparison.map((k) => {
            const group = mates.map((p) => p[k]).filter((v) => v != null);
            const n = player[k] ?? null,
              ref = !group.length
                ? null
                : base === 'review.max'
                  ? Math.max(...group)
                  : group.reduce((s, v) => s + v, 0) / group.length;
            const max = Math.max(1, n ?? 0, ref ?? 0);
            return (
              <div
                className="grid grid-cols-[9rem_1fr_5rem_5rem] @max-[36rem]/match-detail:grid-cols-[5rem_1fr_3rem_3rem] gap-2 items-center text-[13px] @max-[36rem]/match-detail:text-xs"
                key={k}
              >
                <span>{t(matchMetricLabels[k])}</span>
                <div className="flex flex-col gap-1.5">
                  <Bar amount={n} max={max} team={color} />
                  <Bar amount={ref} max={max} muted />
                </div>
                <b className={cn('text-right', teamText(color))}>{formatMetric(n, 0)}</b>
                <span className="text-right text-muted-foreground">{formatMetric(ref, 1)}</span>
              </div>
            );
          })}
        </div>
        <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <span className={cn('truncate max-w-full', teamText(color))}>● {player.name}</span>
          <span>■ {t(base)}</span>
          <span>{t('review.recorded')}</span>
        </div>
      </Card>
      <Card size="sm" className="gap-3 px-5 @max-[30rem]/match-detail:px-3">
        <h3 className="font-semibold text-base">
          {t('review.source', { team: teamLabel(player.teamId) })}
        </h3>
        {totalProvided != null && totalProvided > 0 && (
          <div className={cn(detailShapeClasses, 'h-3 flex gap-0.5 overflow-hidden')}>
            {feed.map((p, i) =>
              p.supplyProvided ? (
                <span
                  key={p.id}
                  title={p.name}
                  className={cn(
                    teamBackground(color),
                    ['opacity-100', 'opacity-85', 'opacity-70', 'opacity-55', 'opacity-40'][i] ??
                      'opacity-30',
                  )}
                  style={{ width: (p.supplyProvided * 100) / totalProvided + '%' }}
                />
              ) : null,
            )}
          </div>
        )}
        {feed.every((p) => p.supplyProvided == null) ? (
          <Empty>{t('review.noSupply')}</Empty>
        ) : (
          <div className="grid gap-0.5">
            {feed.map((p) => (
              <Button
                key={p.id}
                variant="ghost"
                aria-pressed={p === player}
                onClick={() => setPlayer(p.id)}
                className="grid grid-cols-[1fr_auto_4rem] text-right min-w-0 gap-3 w-full aria-pressed:bg-accent"
              >
                <Name match={match} player={p} />
                <span>{playerMetric(p, 'supplyProvided')}</span>
                <strong>
                  {totalProvided && p.supplyProvided != null
                    ? Math.round((p.supplyProvided * 100) / totalProvided) + '%'
                    : '—'}
                </strong>
              </Button>
            ))}
          </div>
        )}
      </Card>
    </>
  );
}
