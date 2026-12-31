import { useTeamColors } from '@/lib/team-colors';
import { useState } from 'react';
import type { MatchPlayer, TimelineData } from '@ba/contracts';
import { ArrowRight, Zap } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Empty } from '@/components/ui';
import { useI18n } from '@/hooks/useI18n';
import { axis, clamp, clock, fmt, timeTicks, type Death } from '../timeline/model';
import { useTimeline, useWidth } from '../timeline/presentation';
import { KillLedger } from '../timeline/KillLedger';

export function PersonalCombat({
  player,
  replay,
  events,
  onSeek,
}: {
  player: MatchPlayer;
  replay: TimelineData;
  events: Death[];
  onSeek: (second: number) => void;
}) {
  const { teamText } = useTeamColors();
  const { t } = useI18n();
  const mine = events.filter(
    (e) => e.killer?.playerId === player.id || e.victim.playerId === player.id,
  );
  const kills = mine.filter((e) => e.killer?.playerId === player.id);
  const units = replay.sorties.filter((u) => u.playerId === player.id);
  const top = units
    .filter((u) => u.kills)
    .sort((a, b) => b.killValue - a.killValue || b.kills - a.kills)
    .slice(0, 3);
  const peak = replay.moments.find(
    (m) => m.eventType === 'kill-streak' && m.playerId === player.id,
  );
  const { openUnit } = useTimeline();
  const [cursor, setCursor] = useState<number>();
  const { width, ref } = useWidth();
  const duration = Math.max(1, replay.duration);
  const time = cursor ?? peak?.end ?? duration;
  const x = (s: number) => 48 + ((width - 68) * s) / duration;
  const points = [{ s: 0, d: 0, l: 0 }];
  for (const e of mine) {
    const last = points[points.length - 1]!;
    points.push({
      s: e.second,
      d: last.d + (e.killer?.playerId === player.id ? e.victim.cost : 0),
      l: last.l + (e.victim.playerId === player.id ? e.victim.cost : 0),
    });
  }
  const end = points.at(-1)!;
  const current = points
    .slice()
    .reverse()
    .find((p) => p.s <= time)!;
  const { ticks, top: ceiling } = axis(Math.max(end.d, end.l), 5);
  const y = (n: number) => 185 - (169 * n) / ceiling;
  if (!units.length) return <Empty>{t('noMatchStatistics')}</Empty>;
  return (
    <>
      <Card size="sm" className="px-5 @max-[30rem]/match-detail:px-3 gap-3">
        <div className="flex justify-between items-center gap-2 flex-wrap">
          <h3 className="font-semibold text-base">{t('review.cumulative')}</h3>
          <div className="flex gap-3 items-center text-xs">
            <span className={teamText(player.teamId!)}>
              {t('timeline.killValue')} <b>{fmt(current.d)}</b>
            </span>
            <span className={teamText(1 - player.teamId!)}>
              {t('timeline.lossValue')} <b>{fmt(current.l)}</b>
            </span>
            <span>{clock(time)}</span>
          </div>
        </div>
        <div ref={ref} className="min-w-0">
          <svg
            viewBox={`0 0 ${width} 215`}
            className="w-full h-[215px] cursor-crosshair text-[11px] text-muted-foreground outline-ring"
            aria-label={t('review.cumulative')}
            role="slider"
            tabIndex={0}
            aria-valuemin={0}
            aria-valuemax={duration}
            aria-valuenow={time}
            aria-valuetext={
              clock(time) +
              ' · ' +
              t('timeline.killValue') +
              ' ' +
              fmt(current.d) +
              ' · ' +
              t('timeline.lossValue') +
              ' ' +
              fmt(current.l)
            }
            onPointerMove={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              setCursor(
                clamp(
                  Math.round(
                    ((((e.clientX - r.left) * width) / r.width - 48) * duration) / (width - 68),
                  ),
                  0,
                  duration,
                ),
              );
            }}
            onPointerLeave={() => setCursor(undefined)}
            onKeyDown={(e) => {
              if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
              e.preventDefault();
              setCursor(
                e.key === 'Home'
                  ? 0
                  : e.key === 'End'
                    ? duration
                    : clamp(
                        time + (e.shiftKey ? 30 : 1) * (e.key === 'ArrowLeft' ? -1 : 1),
                        0,
                        duration,
                      ),
              );
            }}
          >
            {ticks.map((tick) => (
              <g key={tick}>
                <text x="40" y={y(tick) + 4} textAnchor="end" fill="currentColor">
                  {fmt(tick)}
                </text>
                <path
                  d={`M48 ${y(tick)}H${width - 20}`}
                  stroke="currentColor"
                  opacity=".2"
                  strokeDasharray="4 4"
                />
              </g>
            ))}
            {timeTicks({ start: 0, end: duration }, width - 68).map((s) => (
              <text
                key={s}
                x={x(s)}
                y="207"
                fill="currentColor"
                textAnchor={!s ? 'start' : s === duration ? 'end' : 'middle'}
              >
                {clock(s)}
              </text>
            ))}
            <path d={`M${x(time)} 6V185`} stroke="currentColor" strokeDasharray="4 4" />
            {(['d', 'l'] as const).map((k) => (
              <g key={k} className={teamText(k === 'd' ? player.teamId! : 1 - player.teamId!)}>
                <path
                  strokeWidth="2"
                  d={`M48 185${points.map((p) => `H${x(p.s)}V${y(p[k])}`).join('')}H${width - 20}`}
                  fill="none"
                  stroke="currentColor"
                  strokeLinejoin="round"
                />
                <circle
                  cx={x(time)}
                  cy={y(current[k])}
                  r="4"
                  fill="currentColor"
                  stroke="var(--foreground)"
                />
              </g>
            ))}
          </svg>
        </div>
        {peak && (
          <div className="border-t pt-2 flex items-center gap-2 text-[13px] flex-wrap">
            <Zap className="text-warning size-4" />
            <span className="text-muted-foreground">
              {clock(peak.start)}–{clock(peak.end)}
            </span>
            {t('review.bestMoment', {
              count: kills.filter((e) => e.second >= peak.start && e.second <= peak.end).length,
              value: fmt(peak.value),
            })}
            <Button className="ml-auto" variant="ghost" size="sm" onClick={() => onSeek(peak.end)}>
              {t('matchTimeline')}
              <ArrowRight />
            </Button>
          </div>
        )}
      </Card>
      <Card
        size="sm"
        data-testid="top-deployments"
        className="gap-3 px-4 @max-[30rem]/match-detail:px-2.5"
      >
        <div className="flex items-center justify-between flex-wrap gap-2">
          <h3 className="text-base font-semibold">{t('review.topUnits')}</h3>
          <span className="text-xs text-muted-foreground">
            {t('review.deployments', { count: units.length })}
          </span>
        </div>
        {top.length ? (
          <KillLedger
            events={top.flatMap((unit) => kills.filter((e) => e.killerId === unit.id))}
            onAttacker={openUnit}
            onTarget={openUnit}
            seek={onSeek}
            deploymentDuration={duration}
          />
        ) : (
          <Empty>{t('review.noKills')}</Empty>
        )}
      </Card>
    </>
  );
}
