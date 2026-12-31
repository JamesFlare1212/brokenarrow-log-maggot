import { TeamPerspective, useTeamColors } from '@/lib/team-colors';
import { lazy, Suspense, useContext, useMemo, useState, type CSSProperties } from 'react';
import { ChevronRight, Crosshair } from 'lucide-react';
import type { MatchPlayer, TimelineData } from '@ba/contracts';
import { teamLabel } from '@ba/shared';
import { cn } from '@/lib/utils';
import { chartMarkShapeClasses } from '@/lib/surfaces';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { useI18n } from '@/hooks/useI18n';
import { Empty } from '@/components/ui';
import { TeamLabel, useReplayState, useTimeline } from '../timeline/presentation';
import { ReplayContext } from '../timeline/replay-context';
import { KillLedger } from '../timeline/KillLedger';
import { LedgerOrder } from '../timeline/LedgerLayout';
import { fmt, signed, type Death, type ReplayTarget } from '../timeline/model';
import { Options, PlayerAwards, Bar, Name, signClass, type PlayerReviewData } from './ReviewParts';
import { PersonalCombat } from './PersonalCombat';
import { useMatrixSelection } from './useMatrixSelection';
import { combineTrades, indexDuels, type Trade } from './duels';

type Props = Omit<PlayerReviewData, 'setPlayer'> & {
  view: string;
  replay: TimelineData;
  onSeek: (target: ReplayTarget) => void;
};
type Pair = { a: MatchPlayer; b: MatchPlayer; trade: Trade };
const byLoss = (a: Pair, b: Pair) =>
  b.trade.lost - a.trade.lost ||
  b.trade.destroyed - a.trade.destroyed ||
  b.trade.events.length - a.trade.events.length;
type Bout = { pair: Pair; onPick: (p: Pair) => void };

const UnitDialog = lazy(() =>
  import('../timeline/Settlement').then((module) => ({ default: module.UnitDialog })),
);

export function ReviewEvents(props: Props) {
  const ctx = useReplayState(props.replay);
  const events = useMemo(
    () =>
      ctx.index.events.filter((e) => e.killer && !e.friendly).sort((a, b) => a.second - b.second),
    [ctx.index],
  );
  return (
    <ReplayContext.Provider
      value={{ ...ctx, locate: (unit, view) => props.onSeek({ unitId: unit.id, view }) }}
    >
      <ReviewBody {...props} events={events} />
      <Suspense fallback={null}>
        <UnitDialog />
      </Suspense>
    </ReplayContext.Provider>
  );
}

function ReviewBody(props: Props & { events: Death[] }) {
  const localTeam = useContext(TeamPerspective);
  const { t } = useI18n();
  const { events, players, player, view, replay } = props;
  const [selected, setSelected] = useState<string>();
  const get = useMemo(() => indexDuels(events), [events]);
  if (view === 'summary')
    return (
      <PersonalCombat
        key={player.id}
        player={player}
        replay={replay}
        events={events}
        onSeek={props.onSeek}
      />
    );
  const left = view === 'matrix' ? players.filter((p) => p.teamId === localTeam) : [player];
  const right = players.filter(
    (p) => p.teamId === (view === 'matrix' ? 1 - localTeam : 1 - player.teamId!),
  );
  if (!left.length || !right.length) return <Empty>{t('review.single')}</Empty>;
  const pairs = left.flatMap((a) => right.map((b) => ({ a, b, trade: get(a.id, b.id) })));
  const best = pairs.reduce((best, next) => (byLoss(next, best) < 0 ? next : best));
  if (view === 'matrix')
    return (
      <Matrix
        key={JSON.stringify([left, right].map((list) => list.map((p) => p.id)))}
        left={left}
        right={right}
        pairs={pairs}
        initial={pairs.indexOf(best)}
        review={props}
      />
    );
  const pair = pairs.find((p) => p.b.id === selected) ?? best;
  return (
    <div className="flex flex-col gap-3.5 tabular-nums">
      <Opponents pair={pair} pairs={pairs} onPick={(p) => setSelected(p.b.id)} />
      <RecordList key={pair.b.id} selected={[pair]} {...props} />
    </div>
  );
}

const heatBands = [
  ['bg-heat-ally-1 text-heat-ally-ink', 'bg-heat-enemy-1 text-heat-enemy-ink'],
  ['bg-heat-ally-2 text-heat-ally-ink', 'bg-heat-enemy-2 text-heat-enemy-ink'],
  ['bg-heat-ally-3 text-heat-ally-ink', 'bg-heat-enemy-3 text-heat-enemy-ink'],
  ['bg-heat-ally-4 text-foreground', 'bg-heat-enemy-4 text-foreground'],
  ['bg-heat-ally-5 text-foreground', 'bg-heat-enemy-5 text-foreground'],
  ['bg-heat-ally-6 text-heat-ink', 'bg-heat-enemy-6 text-heat-ink'],
] as const;

function heatColors(value: number, max: number, tone: 0 | 1) {
  if (value === 0) return 'bg-muted text-foreground';
  const strength = Math.pow(Math.abs(value) / max, 0.67);
  const band = Math.ceil(strength * heatBands.length) - 1;
  return heatBands[band]![tone];
}

function HeatScale({ tone, reverse = false }: { tone: 0 | 1; reverse?: boolean }) {
  return (
    <span aria-hidden="true" className={cn('flex gap-0.5', reverse && 'flex-row-reverse')}>
      {heatBands.map((colors, index) => (
        <span
          key={index}
          className={cn(
            chartMarkShapeClasses,
            'h-2.5 w-3 @max-[24rem]/match-detail:w-2 @max-[19rem]/match-detail:w-1.25',
            colors[tone],
          )}
          data-swatch={index + 1}
        />
      ))}
    </span>
  );
}

function Matrix({
  left,
  right,
  pairs,
  initial,
  review,
}: {
  left: MatchPlayer[];
  right: MatchPlayer[];
  pairs: Pair[];
  initial: number;
  review: Props;
}) {
  const { selected, committed, gridProps, click, box, all, clear } = useMatrixSelection(
    pairs.length,
    right.length,
    initial,
  );
  const details = useMemo(() => {
    const list = pairs.filter((_, index) => committed.has(index));
    return list.length ? <RecordList selected={list} {...review} /> : null;
  }, [committed, pairs, review]);
  const chosen = pairs.filter((_, index) => selected.has(index));
  const { teamText, blueTeam } = useTeamColors();
  const { t } = useI18n();
  const [stat, setStat] = useState('review.net');
  const number = (p: Pair) =>
    stat === 'review.net' ? p.trade.net : stat === 'destruction' ? p.trade.destroyed : p.trade.lost;
  const max = Math.max(0, ...pairs.map((p) => Math.abs(number(p))));
  const side = left[0]!.teamId!,
    other = side === 0 ? 1 : 0;
  const team = teamLabel(side);
  const gainTone = side === blueTeam ? 0 : 1;
  const lossTone = other === blueTeam ? 0 : 1;
  const step = right.length;
  return (
    <div className="flex min-w-0 flex-col gap-3.5 tabular-nums">
      <Card
        data-testid="review-matrix"
        size="sm"
        className="gap-3 px-5 @max-[34rem]/match-detail:px-2.5"
      >
        <div className="flex flex-wrap gap-2 items-center justify-between">
          <h3 className="text-base font-semibold">
            {t('review.direct')}{' '}
            <span className="text-xs font-normal text-muted-foreground">
              {t('review.count', { count: pairs.reduce((n, p) => n + p.trade.events.length, 0) })}
            </span>
          </h3>
          <div className="mr-auto flex flex-wrap items-center gap-2">
            <span
              data-testid="matrix-count"
              className="text-xs text-muted-foreground"
              aria-live="polite"
            >
              {t('review.chosen', { n: chosen.length })}
            </span>
            <Button
              size="sm"
              variant="ghost"
              className="text-xs"
              onClick={selected.size === pairs.length ? clear : all}
            >
              {t(selected.size === pairs.length ? 'clearSelection' : 'selectAll')}
            </Button>
          </div>
          <Options
            label={t('review.direct')}
            options={['review.net', 'destruction', 'losses']}
            value={stat}
            onChange={setStat}
          />
        </div>
        <div className="min-w-0 overflow-x-auto -mx-1 px-1 py-1">
          <div
            {...gridProps}
            data-testid="matrix-grid"
            role="group"
            aria-label={t('review.direct')}
            aria-description={t('review.selectHint')}
            className="relative grid select-none items-stretch gap-1.5 text-[13px] [grid-template-columns:minmax(7rem,1.5fr)_repeat(var(--enemies),minmax(5rem,1fr))] @max-[42rem]/match-detail:[grid-template-columns:minmax(2.5rem,1.6fr)_repeat(var(--enemies),minmax(2.375rem,1fr))] @max-[42rem]/match-detail:gap-1 @max-[42rem]/match-detail:text-[11px]"
            style={{ '--enemies': right.length } as CSSProperties}
          >
            <span className="inline-flex gap-1.5 items-center text-muted-foreground text-xs">
              <TeamLabel team={side} />
              <span className="@max-[42rem]/match-detail:hidden">
                × <span className={teamText(other)}>{teamLabel(other)}</span>
              </span>
            </span>
            {right.map((p, i) => (
              <div
                key={p.id}
                className={cn(
                  'self-center text-center text-muted-foreground text-xs py-1 truncate',
                  chosen.some((pair) => p.id === pair.b.id) && [teamText(other), 'font-semibold'],
                )}
                title={p.name}
              >
                <span className="@max-[42rem]/match-detail:hidden">{p.name}</span>
                <span className="hidden @max-[42rem]/match-detail:inline">
                  {teamLabel(other)[0]}
                  {i + 1}
                </span>
              </div>
            ))}
            {left.map((player, r) => (
              <div key={player.id} className="contents">
                <span
                  className={cn(
                    'self-center font-medium truncate',
                    chosen.some((pair) => pair.a.id === player.id) && teamText(side),
                  )}
                  title={player.name}
                >
                  {player.name}
                </span>
                {pairs.slice(r * step, (r + 1) * step).map((cell, c) => {
                  const index = r * step + c;
                  const n = number(cell),
                    empty = cell.trade.events.length === 0;
                  const value = empty ? '·' : stat === 'review.net' ? signed(n) : fmt(n);
                  const tone = stat === 'losses' || n < 0 ? lossTone : gainTone;
                  return (
                    <Button
                      key={cell.b.id}
                      variant="overlay"
                      className={cn(
                        'h-[clamp(2.25rem,4dvh,4rem)] px-0 text-[13px] transition-shadow active:translate-y-0 @max-[42rem]/match-detail:text-[11px] hover:inset-ring hover:inset-ring-current/60 aria-pressed:ring-foreground aria-pressed:ring-offset-background',
                        selected.size > 1
                          ? 'aria-pressed:ring-1 aria-pressed:ring-offset-1'
                          : 'aria-pressed:ring-2 aria-pressed:ring-offset-1',
                        empty ? 'bg-muted/40 text-muted-foreground' : heatColors(n, max, tone),
                      )}
                      aria-pressed={selected.has(index)}
                      data-pair={index}
                      aria-label={
                        cell.a.name +
                        ' × ' +
                        cell.b.name +
                        ' · ' +
                        (empty ? t('review.none') : t(stat) + ' ' + value)
                      }
                      onClick={(e) => click(index, e)}
                    >
                      {value}
                    </Button>
                  );
                })}
              </div>
            ))}
            {box && (
              <span
                data-testid="matrix-box"
                aria-hidden
                className="pointer-events-none absolute z-10 border border-foreground/80 bg-foreground/10"
                style={box}
              />
            )}
          </div>
        </div>
        <div className="hidden flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground @max-[42rem]/match-detail:flex">
          {right.map((p, i) => (
            <span className="wrap-anywhere" key={p.id}>
              <b className={teamText(other)}>
                {teamLabel(other)[0]}
                {i + 1}
              </b>{' '}
              {p.name}
            </span>
          ))}
        </div>
        <div className="flex items-center flex-wrap justify-between gap-2 text-xs text-muted-foreground">
          <span className="grid gap-1">
            <span>{t('review.matrixHint', { team })}</span>
            <span className="pointer-coarse:hidden">{t('review.selectHint')}</span>
          </span>
          {max > 0 && (
            <span
              className="inline-flex items-center gap-2 tabular-nums @max-[24rem]/match-detail:gap-1.5 @max-[19rem]/match-detail:gap-1"
              data-testid="matrix-legend"
            >
              {stat === 'review.net' && (
                <>
                  <span>{t('review.for', { team: teamLabel(other) })}</span>
                  <HeatScale tone={lossTone} reverse />
                </>
              )}
              <span>0</span>
              <HeatScale tone={stat === 'losses' ? lossTone : gainTone} />
              <span>{stat === 'review.net' ? t('review.for', { team }) : fmt(max)}</span>
            </span>
          )}
        </div>
      </Card>
      {details ?? <Empty>{t('review.pickCells')}</Empty>}
    </div>
  );
}
function Opponents({ pair, pairs, onPick }: Bout & { pairs: Pair[] }) {
  const { teamText } = useTeamColors();
  const { t } = useI18n();
  const active = pairs.filter((p) => p.trade.events.length).sort(byLoss);
  const quiet = pairs.filter((p) => !p.trade.events.length);
  const max = Math.max(1, ...active.flatMap(({ trade }) => [trade.lost, trade.destroyed]));
  const team = pair.a.teamId!;
  const cols =
    'grid items-center gap-x-3 px-2.5 grid-cols-[minmax(0,1fr)_6rem_5.25rem_minmax(0,1.45fr)_5.25rem_5.5rem_1rem] @max-[42rem]/match-detail:grid-cols-[minmax(0,1fr)_3.75rem_3.5rem_3.5rem] @max-[42rem]/match-detail:gap-x-1.5 @max-[42rem]/match-detail:px-1.5';
  return (
    <Card
      size="sm"
      data-testid="review-opponents"
      className="px-3 gap-2 @max-[30rem]/match-detail:px-2"
    >
      <div className="flex items-center justify-between gap-2 px-2.5 @max-[42rem]/match-detail:px-1.5">
        <h3 className="text-base font-semibold">{t('review.duels')}</h3>
        {active.length > 1 && (
          <span className="text-xs text-muted-foreground">{t('review.byLoss')}</span>
        )}
      </div>
      {!!active.length && (
        <div className="grid gap-0.5">
          <div
            className={cn(
              cols,
              'min-h-6 text-xs text-muted-foreground @max-[42rem]/match-detail:text-[11px]',
            )}
          >
            <span>{t('review.opponent')}</span>
            <span className="text-center @max-[42rem]/match-detail:hidden">
              {t('review.exchanges')}
            </span>
            <span className="text-right">{t('destruction')}</span>
            <span className="@max-[42rem]/match-detail:hidden" />
            <span className="text-right @[42rem]/match-detail:text-left">{t('losses')}</span>
            <span className="text-right">{t('review.net')}</span>
          </div>
          {active.map((p) => (
            <Button
              variant="ghost"
              key={p.b.id}
              className={cn(
                cols,
                'h-10 w-full min-w-0 text-[13px] aria-pressed:bg-accent @max-[42rem]/match-detail:text-xs',
              )}
              aria-pressed={p === pair}
              onClick={() => onPick(p)}
            >
              <span className="truncate text-left" title={p.b.name}>
                {p.b.name}
              </span>
              <span className="text-center @max-[42rem]/match-detail:hidden">
                {p.trade.kills} <span className="text-muted-foreground"> / </span> {p.trade.losses}
              </span>
              <span className={cn('text-right', teamText(team))}>{fmt(p.trade.destroyed)}</span>
              <span className="grid grid-cols-2 gap-1 @max-[42rem]/match-detail:hidden">
                <span
                  className={cn(chartMarkShapeClasses, 'flex justify-end bg-muted-foreground/10')}
                >
                  <Bar amount={p.trade.destroyed} max={max} team={team} />
                </span>
                <span className={cn(chartMarkShapeClasses, 'flex bg-muted-foreground/10')}>
                  <Bar amount={p.trade.lost} max={max} team={1 - team} />
                </span>
              </span>
              <span
                className={cn('text-right @[42rem]/match-detail:text-left', teamText(1 - team))}
              >
                {fmt(p.trade.lost)}
              </span>
              <b className={cn('text-right font-semibold', signClass(p.trade.net))}>
                {signed(p.trade.net)}
              </b>
              <ChevronRight
                aria-hidden
                className="text-muted-foreground @max-[42rem]/match-detail:hidden"
              />
            </Button>
          ))}
        </div>
      )}
      {!!quiet.length && (
        <div className="flex flex-wrap items-center gap-1 border-t pt-2 px-2.5 text-muted-foreground text-xs @max-[42rem]/match-detail:px-1.5">
          <span className="mr-1">{t('review.noTrades')}</span>
          {quiet.map((p) => (
            <Button
              key={p.b.id}
              size="sm"
              variant="ghost"
              className="px-2 max-w-full text-xs aria-pressed:bg-accent aria-pressed:text-foreground"
              aria-pressed={p === pair}
              onClick={() => onPick(p)}
            >
              <span className="truncate" title={p.b.name}>
                {p.b.name}
              </span>
            </Button>
          ))}
        </div>
      )}
    </Card>
  );
}

function SelectedPlayers({ players, match }: { players: MatchPlayer[]; match: Props['match'] }) {
  const { t } = useI18n();
  if (players.length === 1) return <Name player={players[0]!} match={match} />;
  const team = players[0]!.teamId!;
  return (
    <span
      title={players.map((p) => p.name).join(' · ')}
      className="inline-flex min-w-0 items-center gap-2 font-medium"
    >
      <span className="truncate">
        <TeamLabel team={team} /> · {t('playersCount', { n: players.length })}
      </span>
    </span>
  );
}

function RecordList({ selected, match, titles, onSeek, view }: Props & { selected: Pair[] }) {
  const { teamText } = useTeamColors();
  const { t } = useI18n();
  const { openUnit } = useTimeline();
  const [grouped, setGrouped] = useState(true);
  const matrix = view === 'matrix';
  const [direction, setDirection] = useState('timeline.all');
  const left = [...new Set(selected.map((p) => p.a))];
  const right = [...new Set(selected.map((p) => p.b))];
  const { a, b } = selected[0]!;
  const team = a.teamId!;
  const q = combineTrades(selected.map((p) => p.trade));
  const records =
    matrix && direction !== 'timeline.all'
      ? q.events.filter((e) => (e.killer?.team === team) === (direction === 'timeline.kills'))
      : q.events;
  const filterKey = JSON.stringify([direction, ...selected.map(({ a, b }) => [a.id, b.id])]);
  const total = q.destroyed + q.lost;
  const [actor, target] = q.destroyed > q.lost ? [a, b] : [b, a];
  const value = Math.max(q.destroyed, q.lost);
  return (
    <Card
      size="sm"
      className="gap-3 px-5 @max-[30rem]/match-detail:px-3"
      data-testid="review-records"
    >
      <div className="grid grid-cols-[1fr_auto_1fr] gap-x-2 gap-y-1 items-center">
        <SelectedPlayers players={left} match={match} />
        <span className="text-base font-semibold">
          <span className={teamText(team)}>{fmt(q.destroyed)}</span> ∶{' '}
          <span className={teamText(1 - team)}>{fmt(q.lost)}</span>
        </span>
        <div className="flex justify-end min-w-0">
          <SelectedPlayers players={right} match={match} />
        </div>
        {selected.length === 1 && (
          <>
            <div className="flex flex-wrap gap-1">
              <PlayerAwards player={a} match={match} titles={titles} />
            </div>
            <div className="col-start-3 flex flex-wrap gap-1 justify-end">
              <PlayerAwards player={b} match={match} titles={titles} />
            </div>
          </>
        )}
      </div>
      <div className={cn('flex gap-0.5 overflow-hidden', chartMarkShapeClasses)}>
        <Bar amount={q.destroyed} max={total} team={team} />
        <Bar amount={q.lost} max={total} team={1 - team} />
      </div>
      <div className="flex justify-between items-center gap-1 text-xs text-muted-foreground">
        <span>{t('review.count', { count: q.kills })}</span>
        <span>
          {t('review.net')} <b className={signClass(q.net)}>{signed(q.net)}</b>
        </span>
        <span>{t('review.count', { count: q.losses })}</span>
      </div>
      {selected.length === 1 && value > 0 && target.lossesScore && target.lossesScore >= value ? (
        <div className="flex items-center gap-2 text-[13px] wrap-anywhere">
          <Crosshair aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          {t('review.duelShare', {
            actor: actor.name,
            target: target.name,
            share: Math.round((value * 100) / target.lossesScore) + '%',
          })}
        </div>
      ) : null}
      {!q.events.length ? (
        <Empty>{t('review.none')}</Empty>
      ) : (
        <div className="grid min-w-0 gap-2 border-t pt-3">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <h4 className="font-semibold">
              {t('timeline.ledger')}{' '}
              <span
                className="ml-1 text-xs font-normal text-muted-foreground"
                data-testid="record-count"
              >
                {fmt(records.length)}
              </span>
            </h4>
            <div className="flex flex-wrap items-center gap-2">
              {matrix && (
                <Options
                  label={t('review.direction')}
                  options={['timeline.all', 'timeline.kills', 'timeline.lost']}
                  value={direction}
                  onChange={setDirection}
                />
              )}
              <LedgerOrder grouped={grouped} onGroup={setGrouped} />
            </div>
          </div>
          {records.length ? (
            <KillLedger
              key={filterKey}
              events={records}
              grouped={grouped}
              seek={onSeek}
              onAttacker={openUnit}
              onTarget={openUnit}
              previewCount={100}
            />
          ) : (
            <Empty>
              {t(direction === 'timeline.kills' ? 'review.selectionNoKills' : 'review.noLosses')}
            </Empty>
          )}
        </div>
      )}
    </Card>
  );
}
