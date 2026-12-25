import { Fragment, memo, useId, useRef, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, ChevronRight, Shield, Trophy, UserRound } from 'lucide-react';
import type { Match, MatchPlayer, MatchTitle, MatchScoreLabel } from '@ba/contracts';
import { formatMetric, teamLabel } from '@ba/shared';
import { Badge } from '@/components/ui/badge';
import { useTeamColors } from '@/lib/team-colors';
import { Tooltip } from '@/components/Tooltip';
import { Button } from '@/components/ui/button';
import {
  ContextMenu,
  ContextMenuTrigger,
  ContextMenuContent,
  ContextMenuLabel,
  ContextMenuGroup,
  ContextMenuItem,
} from '@/components/ui/context-menu';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  tableFrameClasses,
  tableViewportClasses,
} from '@/components/ui/table';
import { Skeleton } from '@/components/ui/skeleton';
import { TableSkeletonRows } from '../../components/LoadingState';
import { OverflowHint } from '../../components/OverflowHint';
import { useApp } from '../../app/state';
import { useI18n } from '../../hooks/useI18n';
import { cn } from '@/lib/utils';
import { eloChangeClass } from '@/lib/elo';
import { MatchAwards } from './MatchAwards';
import { useWidth } from '../timeline/presentation';
import { NetBar, signClass } from './ReviewParts';
import {
  matchMetricGroups,
  matchMetricLabels,
  matchTeams,
  playerEloDelta,
  playerMetric,
  metricValue,
  sortPlayers,
  total,
  type MatchMetric,
  type MatchMetricGroup,
} from './detail-model';

const emptyTitles: MatchTitle[] = [];
const emptyLabels: MatchScoreLabel[] = [];

const PlayerDisclosure = memo(function PlayerDisclosure({
  player,
  expanded,
  controls,
  onToggle,
}: {
  player: MatchPlayer;
  expanded: boolean;
  controls: string;
  onToggle: (id: string) => void;
}) {
  const { t } = useI18n();
  const { openModal } = useApp();
  const trigger = useRef<HTMLButtonElement>(null);

  return (
    <ContextMenu modal={false}>
      <ContextMenuTrigger
        render={
          <Button
            ref={trigger}
            type="button"
            variant="overlay"
            data-joined="flush"
            size="sm"
            aria-label={player.name || '#' + player.id}
            aria-haspopup="menu"
            aria-keyshortcuts="Shift+F10"
            aria-expanded={expanded}
            aria-controls={expanded ? controls : undefined}
            className="match-player-toggle absolute inset-0 size-full focus-visible:inset-ring-2 focus-visible:inset-ring-ring active:not-aria-[haspopup]:translate-y-0"
            onClick={() => onToggle(player.id)}
            onContextMenu={(event) => event.currentTarget.focus({ preventScroll: true })}
          />
        }
      />
      <ContextMenuContent className="min-w-40" finalFocus={() => trigger.current}>
        <ContextMenuGroup>
          <ContextMenuLabel>#{player.id}</ContextMenuLabel>
          <ContextMenuItem
            onSelect={() => {
              trigger.current?.focus({ preventScroll: true });
              openModal({ type: 'profile', id: player.id, name: player.name });
            }}
          >
            <UserRound aria-hidden="true" />
            {t('matchViewProfile')}
          </ContextMenuItem>
        </ContextMenuGroup>
      </ContextMenuContent>
    </ContextMenu>
  );
});

function PlayerDetails({ player }: { player: MatchPlayer }) {
  const { t } = useI18n();
  const metrics: MatchMetric[] = [
    'oldRating',
    'newRating',
    'destructionScore',
    'lossesScore',
    'dlRatio',
    'objectivesCaptured',
    'killed',
    'damageDealt',
    'damageReceived',
    'supplyPoints',
    'exp',
    'medals',
  ];
  return (
    <div className="bg-muted/50 pb-4">
      <div className="match-player-details pt-4 pe-4 ps-(--player-name-inset)">
        <dl className="match-player-metrics grid grid-cols-4 @max-[33rem]/score:grid-cols-2 gap-4 [&_dt]:text-muted-foreground [&_dt]:text-[0.75rem] [&_dd]:mt-1 [&_dd]:tabular-nums">
          {metrics.map((metric) => (
            <div key={metric}>
              <dt>{t(matchMetricLabels[metric])}</dt>
              <dd>{playerMetric(player, metric)}</dd>
            </div>
          ))}
        </dl>
      </div>
      <div className="pe-4 ps-(--player-name-inset)">
        <dl className="grid grid-cols-4 @max-[33rem]/score:grid-cols-2 gap-4 mt-4 [&_dt]:text-muted-foreground [&_dt]:text-xs [&_dd]:mt-1 [&_dd]:tabular-nums">
          {(
            [
              'lossCount',
              'deployedValue',
              'refundedValue',
              'eloDelta',
              'supplyProvided',
              'supplyFromAllies',
              'netSupply',
              'supplyDestroyed',
            ] as const
          ).map((k) => (
            <div key={k}>
              <dt>{t(matchMetricLabels[k])}</dt>
              <dd>{playerMetric(player, k)}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}

export function MatchScoreboard({
  match,
  titles,
  group,
  loading,
  waiting = false,
  expanded,
  onTogglePlayer,
}: {
  match: Match | null;
  titles: Record<string, MatchTitle[]>;
  group: MatchMetricGroup;
  loading: boolean;
  waiting?: boolean;
  expanded: ReadonlySet<string>;
  onTogglePlayer: (id: string) => void;
}) {
  const { teamText } = useTeamColors();
  const { t, locale } = useI18n();
  const regionId = useId();
  const { ref, width } = useWidth(1008);
  const compact = width < (locale === 'en' ? 750 : 624);
  const columns = compact ? matchMetricGroups[group].slice(0, 3) : matchMetricGroups[group];
  const [sort, setSort] = useState<{ group: MatchMetricGroup; key: MatchMetric; desc: boolean }>();
  const primary = matchMetricGroups[group][2];
  const { key, desc } =
    sort?.group === group && (!compact || columns.some((c) => c === sort.key))
      ? sort
      : { key: primary, desc: true };
  const max = Math.max(
    1,
    ...(match?.players ?? []).map((p) => Math.abs(metricValue(p, primary) ?? 0)),
  );
  const order = (metric: MatchMetric) =>
    setSort({ group, key: metric, desc: key !== metric || !desc });
  return (
    <div ref={ref} className="match-scoreboard-grid flex flex-wrap items-start gap-4">
      {matchTeams(match).map((team) => {
        const skeleton = !team.players.length && loading && (team.id === 0 || team.id === 1);
        if (!team.players.length && !skeleton) return null;
        const teamMetric = matchMetricGroups[group][0];
        const teamTotal = total(team.players, teamMetric);
        const label =
          team.id === 100 ? t('spectator') : team.id === null ? t('unknown') : teamLabel(team.id);
        return (
          <section
            className={cn(
              tableFrameClasses,
              'match-team flex grow flex-col @container/score',
              locale === 'en' ? 'basis-[min(100%,46rem)]' : 'basis-[min(100%,39rem)]',
            )}
            key={String(team.id)}
            data-match-team={String(team.id)}
            aria-label={label}
          >
            <div className="match-team-heading flex items-center gap-2 justify-between [.match-details_&]:flex-wrap [.match-details_&]:min-h-11 [.match-details_&]:py-2 [.match-details_&]:px-5 [.match-details_&]:gap-2">
              <div className="match-team-identity flex items-center gap-2 flex-wrap text-[0.75rem] [&_svg]:w-3.5 [&_svg]:h-3.5 [&_svg]:text-muted-foreground">
                {team.outcome === 'win' ? (
                  <Trophy aria-hidden="true" />
                ) : (
                  <Shield aria-hidden="true" />
                )}
                <h3 className={team.id === 0 || team.id === 1 ? teamText(team.id) : undefined}>
                  {team.relation && <span>{t(team.relation)} · </span>}
                  {label}
                </h3>
                {skeleton || (waiting && team.outcome === 'unknown') ? (
                  <Skeleton
                    aria-hidden
                    className={cn(
                      'h-5 motion-reduce:animate-none',
                      locale === 'en' ? 'w-15' : 'w-10.5',
                    )}
                  />
                ) : (
                  team.outcome && (
                    <Badge
                      className={locale === 'en' ? 'min-w-15' : 'min-w-10.5'}
                      variant={
                        team.outcome === 'win'
                          ? 'success'
                          : team.outcome === 'loss'
                            ? 'destructive'
                            : 'secondary'
                      }
                    >
                      {t(
                        team.outcome === 'win'
                          ? 'matchVictory'
                          : team.outcome === 'loss'
                            ? 'matchDefeat'
                            : !match?.fid
                              ? 'matchUnrecorded'
                              : 'unknown',
                      )}
                    </Badge>
                  )
                )}
                <span className="muted text-muted-foreground match-team-count match-detail-max-36:hidden">
                  {skeleton ? (
                    <Skeleton className="h-4 w-12" />
                  ) : (
                    t('playersCount', { n: team.players.length })
                  )}
                </span>
              </div>
              <span className="match-team-total inline-flex gap-1.5 text-muted-foreground text-[0.6875rem] [&_strong]:text-foreground [&_strong]:font-medium [&_strong]:tabular-nums">
                {t(matchMetricLabels[teamMetric])}{' '}
                <strong className="inline-flex min-w-11 items-center justify-end">
                  {skeleton || (waiting && teamTotal === null) ? (
                    <Skeleton aria-hidden className="h-3 w-10 motion-reduce:animate-none" />
                  ) : (
                    formatMetric(teamTotal, 0)
                  )}
                </strong>
              </span>
            </div>
            <MatchTeamTable label={t('matchTeamTable', { team: label })}>
              <Table aria-label={t('matchTeamTable', { team: label })} aria-busy={loading}>
                <colgroup>
                  <col />
                  {columns.map((metric, i) => (
                    <col
                      key={metric}
                      className={cn(
                        'match-metric-column',
                        compact
                          ? 'w-[18%] @max-[27rem]/score:w-[19%]'
                          : i === 2
                            ? 'w-[18%]'
                            : i === 5
                              ? 'w-[11%]'
                              : 'w-[10%]',
                      )}
                    />
                  ))}
                </colgroup>
                <TableHeader>
                  <TableRow>
                    <TableHead scope="col">{t('player')}</TableHead>
                    {columns.map((metric) => {
                      const button = (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="px-0 text-xs min-h-7 h-auto max-w-full whitespace-normal text-right leading-tight gap-0.5 text-muted-foreground @max-[30rem]/score:text-[11px]"
                          onClick={() => order(metric)}
                        >
                          {t(matchMetricLabels[metric])}
                          {key === metric &&
                            (desc ? <ArrowDown aria-hidden /> : <ArrowUp aria-hidden />)}
                        </Button>
                      );
                      const hint =
                        metric === 'dlRatio'
                          ? 'matchRatioHint'
                          : metric === 'net'
                            ? 'review.netHint'
                            : metric === 'netSupply'
                              ? 'review.supplyHint'
                              : null;
                      return (
                        <TableHead
                          scope="col"
                          key={metric}
                          aria-sort={
                            key === metric ? (desc ? 'descending' : 'ascending') : undefined
                          }
                          className="whitespace-normal"
                        >
                          {hint ? <Tooltip content={t(hint)}>{button}</Tooltip> : button}
                        </TableHead>
                      );
                    })}
                  </TableRow>
                </TableHeader>
                <TableBody className="[&_tr:last-child]:border-b [&_tr:last-child]:border-b-transparent">
                  {skeleton && (
                    <TableSkeletonRows columns={['player', ...columns]} alignRight={columns} />
                  )}
                  {sortPlayers(team.players, key, desc).map((player) => {
                    const isOpen = expanded.has(player.id);
                    const id = `${regionId}-${player.id}`;
                    const playerName = player.name || `#${player.id}`;
                    const playerTitles = titles[player.id] ?? emptyTitles;
                    const scoreLabels =
                      match?.endedAt != null
                        ? (match.scoreLabels?.[player.id] ?? emptyLabels)
                        : emptyLabels;
                    const hasLabels = playerTitles.length > 0 || scoreLabels.length > 0;
                    return (
                      <Fragment key={player.id}>
                        <TableRow data-self={player.id === match?.localPlayerId || undefined}>
                          <TableCell className="match-player-cell relative isolate whitespace-nowrap">
                            <div className="match-player-heading flex min-w-0 flex-wrap items-center gap-1">
                              <PlayerDisclosure
                                player={player}
                                expanded={isOpen}
                                controls={id}
                                onToggle={onTogglePlayer}
                              />
                              <span className="pointer-events-none relative inline-flex h-7 min-w-0 max-w-full items-center gap-1.5 pr-0.5 pl-1.5 text-[0.8rem] font-medium select-none">
                                <ChevronRight
                                  aria-hidden="true"
                                  className={cn(
                                    'size-3.5 shrink-0 text-muted-foreground',
                                    isOpen && 'rotate-90',
                                  )}
                                />
                                <span className="match-player-name truncate">{playerName}</span>
                              </span>
                              {hasLabels && (
                                <div className="match-player-labels contents [&_.match-awards]:contents [&_button]:relative [&_button]:px-1.5">
                                  <MatchAwards
                                    key={`${match?.id}:${player.id}`}
                                    titles={playerTitles}
                                    scoreLabels={scoreLabels}
                                  />
                                </div>
                              )}
                            </div>
                          </TableCell>
                          {columns.map((metric) => {
                            const value = playerMetric(player, metric),
                              amount = metricValue(player, metric);
                            return (
                              <TableCell
                                key={metric}
                                className={
                                  metric === 'eloDelta'
                                    ? eloChangeClass(playerEloDelta(player))
                                    : metric === 'net' || metric === 'netSupply'
                                      ? signClass(amount)
                                      : undefined
                                }
                              >
                                {waiting &&
                                value === '—' &&
                                !(metric === 'dlRatio' && player.lossesScore === 0) ? (
                                  <Skeleton
                                    aria-hidden
                                    className={cn(
                                      'ml-auto h-3 motion-reduce:animate-none',
                                      metric === 'dlRatio'
                                        ? 'w-6'
                                        : metric === 'killed' ||
                                            metric === 'lossCount' ||
                                            metric === 'objectivesCaptured'
                                          ? 'w-4'
                                          : 'w-10',
                                    )}
                                  />
                                ) : metric === primary &&
                                  metric !== 'averageKill' &&
                                  amount != null ? (
                                  <span className="flex gap-2 justify-end items-center">
                                    <span className="hidden flex-1 max-w-24 @[39rem]/score:inline-block">
                                      <NetBar amount={amount} max={max} />
                                    </span>
                                    <span className="min-w-11">{value}</span>
                                  </span>
                                ) : (
                                  value
                                )}
                              </TableCell>
                            );
                          })}
                        </TableRow>
                        {isOpen && match && (
                          <TableRow className="match-player-expanded [&>td]:p-0 [&>td]:whitespace-normal">
                            <TableCell colSpan={columns.length + 1}>
                              <div id={id}>
                                <PlayerDetails player={player} />
                              </div>
                            </TableCell>
                          </TableRow>
                        )}
                      </Fragment>
                    );
                  })}
                </TableBody>
              </Table>
            </MatchTeamTable>
          </section>
        );
      })}
    </div>
  );
}

function MatchTeamTable({ label, children }: { label: string; children: ReactNode }) {
  const viewport = useRef<HTMLDivElement>(null);
  return (
    <div className="match-team-data min-w-0">
      <div
        ref={viewport}
        data-joined="top"
        className={cn(
          tableViewportClasses,
          'match-team-table [--player-name-inset:--spacing(9)] overflow-x-auto [&_table]:table-fixed @max-[45rem]/score:[&_th]:px-1.5 @max-[45rem]/score:[&_td]:px-1.5 @max-[30rem]/score:[&_td]:text-xs @max-[30rem]/score:[&_td]:px-1 @max-[30rem]/score:[&_th]:px-1 @max-[30rem]/score:[--player-name-inset:--spacing(7.5)] @max-[45rem]/score:[&_th]:h-11 [&_th]:px-2.5 [&_th]:text-right [&_th]:tabular-nums [&_th]:h-9 [&_th]:text-[0.75rem] [&_th]:font-normal [&_th]:text-muted-foreground [&_td]:px-2.5 [&_td]:text-right [&_td]:tabular-nums [&_td]:py-1 [&_td]:text-[0.8125rem] [&_th:first-child]:text-left [&_th:first-child]:ps-(--player-name-inset) [&_td[data-column=player]]:ps-(--player-name-inset) [&_td:first-child]:text-left [&_tbody_tr]:h-11 [&_[data-self]]:bg-accent/50 [&_[data-self]>.match-player-cell]:before:pointer-events-none [&_[data-self]>.match-player-cell]:before:absolute [&_[data-self]>.match-player-cell]:before:inset-y-0 [&_[data-self]>.match-player-cell]:before:start-0 [&_[data-self]>.match-player-cell]:before:z-10 [&_[data-self]>.match-player-cell]:before:w-[3px] [&_[data-self]>.match-player-cell]:before:bg-ring',
        )}
        tabIndex={0}
        role="region"
        aria-label={label}
      >
        {children}
      </div>
      <OverflowHint viewport={viewport} />
    </div>
  );
}
