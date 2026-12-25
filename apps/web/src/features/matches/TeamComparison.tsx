import { useTeamColors } from '@/lib/team-colors';
import type { Match } from '@ba/contracts';
import { formatMetric, teamLabel } from '@ba/shared';
import { Swords, Truck, Crosshair } from 'lucide-react';
import { cn } from '@/lib/utils';
import { chartMarkShapeClasses } from '@/lib/surfaces';
import { useI18n } from '@/hooks/useI18n';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import {
  matchTeams,
  matchMetricLabels,
  total,
  metricValue,
  type MatchMetricGroup,
  type MatchMetric,
} from './detail-model';
import { Bar } from './ReviewParts';
import { TeamLabel } from '../timeline/presentation';

const metrics: Record<MatchMetricGroup, MatchMetric[]> = {
  core: ['destructionScore', 'killed', 'objectivesCaptured', 'supplyProvided'],
  combat: ['averageKill', 'averageLoss', 'damageDealt', 'damageReceived'],
  support: ['supplyProvided', 'supplyPoints', 'objectivesCaptured', 'supplyDestroyed'],
};
export function TeamComparison({
  match,
  group,
  loading,
}: {
  match: Match | null;
  group: MatchMetricGroup;
  loading: boolean;
}) {
  const { teamText } = useTeamColors();
  const { t } = useI18n();
  const teams = matchTeams(match).slice(0, 2);
  const value = (i: number, k: MatchMetric) => total(teams[i]!.players, k);
  const partial = (k: MatchMetric) =>
    teams.some(({ players }) => players.some((p) => metricValue(p, k) == null));
  const gap = (k: MatchMetric) => {
    const left = value(0, k),
      right = value(1, k);
    return left == null || right == null ? null : left - right;
  };
  const kills = gap('killed'),
    d = gap('destructionScore');
  const metric = metrics[group].find((k) => gap(k) !== null && gap(k) !== 0) ?? metrics[group][0]!;
  const difference = gap(metric);
  const Icon = group === 'core' ? Swords : group === 'combat' ? Crosshair : Truck;
  const insight =
    group === 'core' && kills != null && d != null && kills * d < 0
      ? t('review.more', {
          team: teamLabel(teams[kills > 0 ? 0 : 1]!.id),
          count: Math.abs(kills),
          value: formatMetric(Math.abs(d), 0),
        })
      : difference == null || partial(metric)
        ? t('review.recorded')
        : t(difference ? 'review.delta' : 'review.equalMetric', {
            metric: t(matchMetricLabels[metric]),
            team: teamLabel(teams[difference > 0 ? 0 : 1]!.id),
            value: formatMetric(Math.abs(difference), 0),
          });
  if (!loading && (!match?.fid || teams.some((team) => !team.players.length))) return null;
  return (
    <Card
      size="sm"
      data-testid="team-comparison"
      className="gap-3 px-5 @max-[32rem]/match-detail:px-3"
    >
      <div className="flex items-center justify-between">
        {teams.map((team, i) => (
          <div
            key={team.id}
            className={cn('flex items-center gap-2 font-semibold', i === 1 && 'flex-row-reverse')}
          >
            <TeamLabel team={team.id} />
            {team.relation && (
              <span className="text-xs text-muted-foreground font-normal @max-[28rem]/match-detail:hidden">
                {t(team.relation)}
              </span>
            )}
            {team.outcome && team.outcome !== 'unknown' && (
              <span
                className={cn(
                  'text-xs',
                  team.outcome === 'win' ? 'text-success' : 'text-destructive',
                )}
              >
                {t(team.outcome === 'win' ? 'matchVictory' : 'matchDefeat')}
              </span>
            )}
          </div>
        ))}
      </div>
      <div className="grid gap-2.5 tabular-nums text-[13px]">
        {metrics[group].map((k) => {
          const a = value(0, k),
            b = value(1, k),
            max = Math.max(a ?? 0, b ?? 0);
          return (
            <div
              key={k}
              className="grid min-h-5 grid-cols-[1fr_8rem_1fr] @max-[35rem]/match-detail:grid-cols-[1fr_6rem_1fr] items-center"
            >
              <div className="col-start-2 row-start-1 px-1 text-center text-xs text-muted-foreground">
                {t(matchMetricLabels[k])}
                {partial(k) && (a != null || b != null) && (
                  <span title={t('review.recorded')} aria-label={t('review.recorded')}>
                    {' '}
                    *
                  </span>
                )}
              </div>
              {[a, b].map((v, i) => (
                <div
                  key={i}
                  className={cn(
                    'flex items-center gap-2 row-start-1 min-w-0',
                    i ? 'col-start-3 flex-row-reverse' : 'col-start-1',
                  )}
                >
                  <span
                    className={cn(
                      'min-w-12 font-medium',
                      i && 'text-right',
                      a != null && b != null && a !== b && v === max && teamText(teams[i]!.id!),
                    )}
                  >
                    {loading && v == null ? <Skeleton className="h-3 w-11" /> : formatMetric(v, 0)}
                  </span>
                  <div
                    className={cn(
                      'flex flex-1 min-w-0 bg-muted',
                      chartMarkShapeClasses,
                      !i && 'justify-end',
                    )}
                  >
                    <Bar amount={v} max={max} team={teams[i]!.id!} />
                  </div>
                </div>
              ))}
            </div>
          );
        })}
      </div>
      <div className="flex gap-2 items-center border-t pt-3 text-[13px] text-pretty leading-5">
        <Icon className="size-4 text-muted-foreground shrink-0" aria-hidden />
        {loading && difference == null ? <Skeleton className="w-1/2 h-5" /> : insight}
      </div>
    </Card>
  );
}
