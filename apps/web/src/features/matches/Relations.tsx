import { useTeamColors } from '@/lib/team-colors';
import { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import type { MatchPlayer } from '@ba/contracts';
import { teamLabel, formatMetric } from '@ba/shared';
import { useI18n } from '@/hooks/useI18n';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Empty } from '@/components/ui';
import { cn } from '@/lib/utils';
import { axis, fmt, signed } from '../timeline/model';
import { TeamDot, useWidth } from '../timeline/presentation';
import { metricValue, playerMetric, sortPlayers, total, type MatchMetric } from './detail-model';
import {
  Bar,
  Name,
  NetBar,
  Options,
  PlayerAwards,
  signClass,
  type PlayerReviewData,
} from './ReviewParts';

export function Relations({
  view,
  ...props
}: PlayerReviewData & { view: 'distribution' | 'logistics' }) {
  const { t } = useI18n();
  if (view === 'logistics') return <Logistics {...props} />;
  const ranked = sortPlayers(props.players, 'net').filter((p) => metricValue(p, 'net') != null);
  return ranked.length ? (
    <Distribution {...props} players={ranked} />
  ) : (
    <Empty>{t('review.reportOnly')}</Empty>
  );
}

function Distribution(props: PlayerReviewData) {
  const { teamText } = useTeamColors();
  const { t } = useI18n();
  const { player, match, players: sorted, setPlayer, onPlayer } = props;
  const { ref, width } = useWidth();
  const current = sorted.includes(player) ? player : sorted[0]!;
  const { top, ticks } = axis(
    Math.max(...sorted.flatMap((p) => [p.lossesScore!, p.destructionScore!])),
    width < 420 ? 3 : 5,
  );
  const x = (p: number) => 47 + (p / top) * (width - 68),
    y = (p: number) => 282 - (p / top) * 258;
  const max = Math.max(...sorted.map((p) => Math.abs(metricValue(p, 'net')!)));
  const labels: { x: number; y: number; w: number }[] = [];
  const points = sorted.map((p) => ({ x: x(p.lossesScore!), y: y(p.destructionScore!) }));
  function label(p: MatchPlayer, i: number) {
    const value = width < 540 ? String(i + 1) : p.name;
    const w = Array.from(value).reduce((a, c) => a + (c.charCodeAt(0) > 255 ? 13 : 7), 0);
    const point = points[i]!;
    for (const [dx, dy] of [
      [0, -18],
      [0, 19],
      [w / 2 + 13, 0],
      [-w / 2 - 13, 0],
      [0, -35],
      [0, 35],
    ] as const) {
      const a = Math.max(47 + w / 2, Math.min(width - 10 - w / 2, point.x + dx)),
        b = point.y + dy;
      if (
        b < 8 ||
        b > 291 ||
        points.some((q) => Math.abs(q.x - a) < w / 2 + 10 && Math.abs(q.y - b) < 15) ||
        labels.some((q) => Math.abs(q.x - a) < (q.w + w) / 2 + 4 && Math.abs(q.y - b) < 17)
      )
        continue;
      labels.push({ x: a, y: b, w });
      return (
        <text x={a} y={b + 4} className="fill-current text-xs font-medium" textAnchor="middle">
          {value}
        </text>
      );
    }
    return null;
  }
  return (
    <div
      data-testid="review-distribution"
      className="grid gap-3.5 tabular-nums @[63rem]/match-detail:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]"
    >
      <Card size="sm" className="min-w-0 gap-2 px-5 @max-[30rem]/match-detail:px-3">
        <div className="flex flex-wrap gap-3 items-center text-xs">
          <h3 className="mr-auto text-base font-semibold">{t('review.plot')}</h3>
          <TeamDot team={0} /> Alpha <TeamDot team={1} /> Bravo{' '}
          <span className="text-muted-foreground">┄ {t('review.equal')}</span>
        </div>
        <div className="text-xs text-muted-foreground">{t('destruction')} ↑</div>
        <div ref={ref}>
          <svg
            className="block w-full h-[310px] text-xs text-muted-foreground"
            viewBox={`0 0 ${width} 310`}
            role="group"
            aria-label={t('review.plot')}
          >
            {ticks.map((n) => (
              <g key={n}>
                <path
                  d={`M47 ${y(n)}H${width - 21}M${x(n)} 282V24`}
                  stroke="currentColor"
                  strokeDasharray="3 4"
                  opacity=".25"
                />
                <text x={40} y={y(n) + 4} textAnchor="end" fill="currentColor">
                  {fmt(n)}
                </text>
                <text x={x(n)} y={305} textAnchor="middle" fill="currentColor">
                  {fmt(n)}
                </text>
              </g>
            ))}
            <path d={`M47 282L${width - 21} 24`} stroke="currentColor" strokeDasharray="5 5" />
            {sorted.map((p, i) => {
              const { x, y } = points[i]!;
              return (
                <g
                  key={p.id}
                  tabIndex={0}
                  role="button"
                  aria-pressed={p === current}
                  aria-label={p.name + ' · ' + t('review.net') + ' ' + playerMetric(p, 'net')}
                  className={cn('cursor-pointer outline-none group', teamText(p.teamId!))}
                  onClick={() => setPlayer(p.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setPlayer(p.id);
                    }
                  }}
                >
                  <title>
                    {p.name} · {t('destruction')} {fmt(p.destructionScore!)} · {t('losses')}{' '}
                    {fmt(p.lossesScore!)}
                  </title>
                  <circle
                    cx={x}
                    cy={y}
                    r={11}
                    strokeWidth={1.75}
                    className={cn(
                      'fill-transparent group-hover:stroke-current group-focus-visible:stroke-foreground',
                      p === current ? 'stroke-current' : 'stroke-transparent',
                    )}
                  />
                  {p.teamId === 0 ? (
                    <circle cx={x} cy={y} r={5} fill="currentColor" />
                  ) : (
                    <rect
                      x={x - 5}
                      y={y - 5}
                      width={10}
                      height={10}
                      transform={`rotate(45 ${x} ${y})`}
                      fill="currentColor"
                    />
                  )}
                  {label(p, i)}
                </g>
              );
            })}
          </svg>
        </div>
        <span className="text-right text-xs text-muted-foreground">{t('losses')} →</span>
        <div className="flex flex-wrap gap-2 items-center border-t mt-1 pt-3 text-[13px]">
          <Name player={current} match={match} />
          <PlayerAwards {...props} player={current} />
          <span>
            {t('destruction')} {fmt(current.destructionScore!)}
          </span>
          <span>
            {t('losses')} {fmt(current.lossesScore!)}
          </span>
          <span>
            {t('review.net')}{' '}
            <b className={signClass(metricValue(current, 'net'))}>{playerMetric(current, 'net')}</b>
          </span>
          <Button
            size="sm"
            variant="ghost"
            className="ml-auto"
            onClick={() => onPlayer(current.id)}
          >
            {t('matchMetrics.personal')}
            <ArrowRight />
          </Button>
        </div>
      </Card>
      <Card size="sm" className="gap-1 px-3 min-w-0">
        <h3 className="text-base font-semibold mb-2 px-2">{t('review.ranking')}</h3>
        {sorted.map((p, i) => (
          <Button
            key={p.id}
            variant="ghost"
            aria-pressed={current === p}
            className="grid w-full grid-cols-[1rem_minmax(0,1.4fr)_1fr_3rem] text-[13px] gap-2 aria-pressed:bg-accent h-9"
            onClick={() => setPlayer(p.id)}
          >
            <span className="text-muted-foreground text-xs">{i + 1}</span>
            <Name player={p} match={match} />
            <NetBar max={max} amount={metricValue(p, 'net')!} team={p.teamId!} />
            <span className="text-right">{signed(metricValue(p, 'net')!)}</span>
          </Button>
        ))}
      </Card>
    </div>
  );
}

function Logistics({ players, match, onPlayer }: PlayerReviewData) {
  const { t } = useI18n();
  const [by, order] = useState('review.netSupply');
  const metric: MatchMetric =
    by === 'review.netSupply'
      ? 'netSupply'
      : by === 'review.provided'
        ? 'supplyProvided'
        : 'objectivesCaptured';
  const max = Math.max(
    1,
    ...players.flatMap((p) => [p.supplyProvided ?? 0, p.supplyFromAllies ?? 0]),
  );
  const grid =
    'grid grid-cols-[1.35fr_4rem_minmax(0,1fr)_minmax(0,1fr)_4rem_5rem_4.5rem] @max-[38rem]/match-detail:grid-cols-[1fr_3.5rem_3.5rem_3.5rem] gap-2 items-center px-2 @max-[38rem]/match-detail:gap-1';
  const missing = players.every((p) => p.supplyFromAllies == null && p.supplyProvided == null);
  if (missing) return <Empty>{t('review.noSupply')}</Empty>;
  return (
    <div className="grid gap-3.5 tabular-nums" data-testid="review-logistics">
      <Card size="sm" className="min-w-0 px-4 gap-2 @max-[30rem]/match-detail:px-2.5">
        <div className="flex px-1 items-center flex-wrap gap-2 justify-between">
          <h3 className="font-semibold text-base">{t('review.flow')}</h3>
          <Options
            label={t('review.flow')}
            options={['review.netSupply', 'review.provided', 'objectives']}
            value={by}
            onChange={order}
          />
        </div>
        <div className={cn(grid, 'text-muted-foreground text-right text-xs py-1')}>
          <span className="text-left">{t('player')}</span>
          <span className="@[38rem]/match-detail:col-span-2">{t('review.received')}</span>
          <span className="text-success @[38rem]/match-detail:col-span-2 @[38rem]/match-detail:text-left">
            {t('review.provided')}
          </span>
          <span>{t('review.netSupply')}</span>
          <span className="@max-[38rem]/match-detail:hidden">{t('objectives')}</span>
        </div>
        <div className="grid divide-y divide-border">
          {sortPlayers(players, metric).map((p) => (
            <div key={p.id}>
              <Button
                variant="ghost"
                className={cn(
                  grid,
                  'w-full h-11 text-right text-[13px] @max-[30rem]/match-detail:text-xs',
                )}
                onClick={() => onPlayer(p.id)}
              >
                <span className="min-w-0">
                  <Name player={p} match={match} />
                  {metric === 'objectivesCaptured' && (
                    <span className="hidden text-left text-muted-foreground @max-[38rem]/match-detail:block">
                      {t('objectives')} {playerMetric(p, 'objectivesCaptured')}
                    </span>
                  )}
                </span>
                <span>{playerMetric(p, 'supplyFromAllies')}</span>
                <span className="flex justify-end @max-[38rem]/match-detail:hidden">
                  <Bar amount={p.supplyFromAllies ?? null} max={max} muted />
                </span>
                <span className="@max-[38rem]/match-detail:hidden">
                  <Bar amount={p.supplyProvided ?? null} max={max} />
                </span>
                <span className="@[38rem]/match-detail:text-left">
                  {playerMetric(p, 'supplyProvided')}
                </span>
                <b>{playerMetric(p, 'netSupply')}</b>
                <span className="@max-[38rem]/match-detail:hidden">
                  {playerMetric(p, 'objectivesCaptured')}
                </span>
              </Button>
            </div>
          ))}
        </div>
        <span className="text-xs text-muted-foreground px-2">{t('review.supplyHint')}</span>
      </Card>
      <div className="grid gap-3.5 @[38rem]/match-detail:grid-cols-2">
        {([0, 1] as const).map((team) => {
          const roster = players.filter((p) => p.teamId === team),
            p = sortPlayers(roster, 'supplyProvided')[0],
            n = total(roster, 'supplyProvided');
          return p && p.supplyProvided && n ? (
            <Card key={team} size="sm" className="gap-2 px-5">
              <div className="flex gap-2 items-center">
                <Name player={p} match={match} />
                <span className="text-muted-foreground text-xs ml-auto">
                  {teamLabel(team)} · {t('review.highest')}
                </span>
              </div>
              <span className="text-[13px]">
                {t(
                  roster.some((member) => member.supplyProvided == null)
                    ? 'review.shareKnownProvided'
                    : 'review.shareProvided',
                  {
                    value: formatMetric(p.supplyProvided, 0),
                    share: Math.round((p.supplyProvided * 100) / n) + '%',
                  },
                )}
              </span>
            </Card>
          ) : null;
        })}
      </div>
    </div>
  );
}
