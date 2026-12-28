import { useId, useState } from 'react';
import { ArrowRight, ArrowRightFromLine, ArrowRightToLine, ChevronRight, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/hooks/useI18n';
import { useTeamColors } from '@/lib/team-colors';
import { contentShapeClasses } from '@/lib/surfaces';
import { cn } from '@/lib/utils';
import { fmt } from '../timeline/model';
import { TeamDot } from '../timeline/presentation';
import { SupplyCaptures } from './SupplyCaptures';
import type { teamFlow } from './supply-order';
import type { SupplyLink as Edge } from '@ba/contracts';

type Flow = ReturnType<typeof teamFlow>;
type Selection = { source?: number; target?: number };
function layout(flow: Flow) {
  const height = Math.max(296, Math.max(flow.left.length, flow.right.length) * 60);
  const scale =
    49 /
    Math.max(
      1,
      ...[...flow.players.values()].map((p) => Math.max(p.given + p.lost, p.received + p.taken)),
    );
  function ports(ids: number[], key: 'received' | 'given') {
    const dy = height / ids.length;
    return ids.map((id, i) => {
      const p = flow.players.get(id)!;
      const extra = key === 'given' ? p.lost : p.taken;
      const amount = p[key] + extra;
      const size = amount * scale;
      const center = dy * (i + 0.5);
      return { id, amount, extra, center, size, top: center - size / 2, cursor: center - size / 2 };
    });
  }
  const left = ports(flow.left, 'given'),
    right = ports(flow.right, 'received');
  const bands = [...flow.links]
    .sort(
      (a, b) =>
        flow.left.indexOf(a.from) - flow.left.indexOf(b.from) ||
        flow.right.indexOf(a.to) - flow.right.indexOf(b.to),
    )
    .map((link) => {
      const source = left.find((p) => p.id === link.from)!,
        target = right.find((p) => p.id === link.to)!;
      const y = source.cursor,
        z = target.cursor,
        h = link.estimate * scale;
      source.cursor += h;
      target.cursor += h;
      return { link, y, z, h };
    });
  return { height, left, right, bands };
}

export function SupplyDiagram({
  flow,
  names,
  onPlayer,
}: {
  flow: Flow;
  names: Map<number, string>;
  onPlayer: (id: string) => void;
}) {
  const { locale } = useI18n();
  const zh = locale === 'zh';
  const { ink, teamText } = useTeamColors();
  const teamOf = (id: number) => flow.players.get(id)!.team;
  const gradientId = useId();
  const taken = zh ? '缴获' : 'Captured';
  const lost = zh ? '被夺' : 'Seized';
  const direction = (e: Edge) => (teamOf(e.to) === flow.team ? taken : lost);
  const [pin, select] = useState<Selection>();
  const [hover, preview] = useState<Selection>();
  const { height, left, right, bands } = layout(flow);
  const active = pin ?? hover;
  const related = (e: Pick<Edge, 'from' | 'to'>) =>
    (active?.source == null || e.from === active.source) &&
    (active?.target == null || e.to === active.target);
  const current = flow.links.filter(related);
  const focus = current.sort((a, b) => b.estimate - a.estimate)[0];
  const node =
    active && (active.source == null || active.target == null)
      ? (active.source ?? active.target)
      : undefined;
  const player = node == null ? undefined : flow.players.get(node);
  const out = active?.source != null;
  const volume = player ? (out ? player.given + player.lost : player.received + player.taken) : 0;
  const extra = player ? (out ? player.lost : player.taken) : 0;
  const destination = focus && flow.players.get(focus.to)!;
  const source = focus && flow.players.get(focus.from)!;
  const shareOut = focus?.events && source?.team === flow.team;
  const denominator = shareOut
    ? source!.given + source!.lost
    : destination
      ? destination.received + destination.taken
      : 0;
  const fraction =
    focus && denominator > 0 ? Math.round((focus.estimate * 1000) / denominator) / 10 : 0;
  const label = (e: Edge) => names.get(e.from) + ' → ' + names.get(e.to) + ' · ' + fmt(e.estimate);
  const range = (e: Edge) =>
    e.max - e.min <= 0.001
      ? ''
      : fmt(Math.floor(e.min + 0.001)) + ' – ' + fmt(Math.ceil(e.max - 0.001));
  const uncertain = flow.links.filter((e) => range(e));
  const clear = () => {
    select(undefined);
    preview(undefined);
  };
  const nextRange = () => {
    const index = uncertain.findIndex((e) => e.from === pin?.source && e.to === pin?.target);
    const next = uncertain[(index + 1) % uncertain.length]!;
    preview(undefined);
    select({ source: next.from, target: next.to });
  };
  const participant = (id: number) =>
    id < 0 ? (
      <span>{names.get(id)}</span>
    ) : (
      <button
        type="button"
        className="min-w-0 truncate text-left font-semibold hover:underline cursor-pointer focus-visible:outline-ring"
        title={names.get(id)}
        onClick={() => onPlayer(String(id))}
      >
        {names.get(id)}
      </button>
    );
  function controls(item: Selection) {
    return {
      onMouseEnter: () => preview(item),
      onMouseLeave: () => preview(undefined),
      onFocus: () => preview(item),
      onBlur: () => preview(undefined),
      onClick: () => {
        preview(undefined);
        select(pin && pin.source === item.source && pin.target === item.target ? undefined : item);
      },
    };
  }
  const column = (source: boolean) => (
    <div className="relative min-w-0">
      {(source ? left : right).map((p) => (
        <Button
          key={p.id}
          variant="ghost"
          aria-pressed={(source ? pin?.source : pin?.target) === p.id}
          title={
            p.extra
              ? names.get(p.id) + ' · ' + (source ? lost : taken) + ' ' + fmt(p.extra)
              : names.get(p.id)
          }
          className={cn(
            'absolute -translate-y-1/2 h-auto w-full flex-col gap-0 px-1 @[36rem]/match-detail:px-2 py-1 text-sm leading-4 @max-[32rem]/match-detail:text-xs',
            source ? 'items-end' : 'items-start',
            pin && (source ? pin.source === p.id : pin.target === p.id) && 'bg-muted',
            active &&
              !flow.links.some((e) => related(e) && (source ? e.from : e.to) === p.id) &&
              'opacity-45',
          )}
          style={{ top: p.center }}
          {...controls(source ? { source: p.id } : { target: p.id })}
        >
          <span className="inline-flex max-w-full items-center gap-1.5">
            {!source && <TeamDot team={teamOf(p.id)} />}
            <span className="min-w-0 truncate">{names.get(p.id)}</span>
            {source && <TeamDot team={teamOf(p.id)} />}
          </span>
          <strong className={cn('text-sm leading-5', teamText(teamOf(p.id)))}>
            {fmt(p.amount)}
          </strong>
          {!!p.extra && (
            <span className="text-xs font-normal text-muted-foreground leading-4 @max-[32rem]/match-detail:text-[11px]">
              {zh && p.extra < p.amount && '含'}
              {source ? lost : taken}
              {p.extra < p.amount && ' ' + fmt(p.extra)}
            </span>
          )}
        </Button>
      ))}
    </div>
  );
  return (
    <div
      className="grid min-w-0 gap-2"
      data-testid="team-diagram"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          select(undefined);
          preview(undefined);
        }
      }}
    >
      {left.length > 0 && right.length > 0 ? (
        <div className="grid grid-cols-[minmax(0,1fr)_1.55fr_minmax(0,1fr)] @[36rem]/match-detail:grid-cols-[minmax(0,1fr)_2.4fr_minmax(0,1fr)] border-t pt-3">
          <span className="flex items-center justify-end gap-1.5 px-1 @[36rem]/match-detail:px-2 text-xs font-medium text-muted-foreground">
            {zh ? '流出' : 'Outflow'} <ArrowRightFromLine className="size-3.5" aria-hidden />
          </span>
          <span className="col-start-3 flex items-center gap-1.5 px-1 @[36rem]/match-detail:px-2 text-xs font-medium text-muted-foreground">
            <ArrowRightToLine className="size-3.5" aria-hidden /> {zh ? '流入' : 'Inflow'}
          </span>
          {column(true)}
          <div className="relative min-w-0">
            <svg
              role="group"
              aria-label={zh ? '补给连线' : 'Supply links'}
              className="w-full"
              height={height}
              viewBox={'0 0 600 ' + height}
              preserveAspectRatio="none"
            >
              <defs>
                {[0, 1].flatMap((from) =>
                  [0, 1].map((to) => (
                    <linearGradient
                      key={from + '-' + to}
                      id={gradientId + '-' + from + '-' + to}
                      gradientUnits="userSpaceOnUse"
                      x1="0"
                      x2="600"
                    >
                      <stop offset="0%" stopColor={ink(from)} />
                      <stop offset="50%" stopColor={ink(from)} stopOpacity={0.62} />
                      <stop offset="50%" stopColor={ink(to)} stopOpacity={0.62} />
                      <stop offset="100%" stopColor={ink(to)} />
                    </linearGradient>
                  )),
                )}
              </defs>
              {[left, right].map((ports, i) =>
                ports.map((p) => (
                  <g key={p.id}>
                    <rect
                      x={i ? 592 : 0}
                      y={p.top}
                      width="8"
                      height={Math.max(1, p.size)}
                      fill="var(--muted-foreground)"
                      fillOpacity={0.45}
                      rx="2"
                    />
                    <rect
                      x={i ? 592 : 0}
                      y={p.top}
                      width="8"
                      height={Math.max(0, p.cursor - p.top)}
                      fill={ink(teamOf(p.id))}
                      rx="2"
                    />
                  </g>
                )),
              )}
              {bands.map(({ link: e, y, z, h }) => {
                const selected = related(e);
                const color =
                  'url(#' + gradientId + '-' + teamOf(e.from) + '-' + teamOf(e.to) + ')';
                const opacity = e.events ? 0.82 : 0.55;
                const line = (offset: number) =>
                  'M8 ' +
                  (y + offset) +
                  ' C296 ' +
                  (y + offset) +
                  ' 304 ' +
                  (z + offset) +
                  ' 592 ' +
                  (z + offset);
                const shape =
                  line(0) +
                  ' L592 ' +
                  (z + h) +
                  ' C304 ' +
                  (z + h) +
                  ' 296 ' +
                  (y + h) +
                  ' 8 ' +
                  (y + h) +
                  ' Z';
                return (
                  <g
                    key={e.from + '-' + e.to}
                    className="group/link cursor-pointer focus-visible:outline-none"
                    tabIndex={0}
                    role="button"
                    aria-label={label(e) + ' ' + (e.events ? direction(e) : range(e))}
                    data-kind={e.events ? 'capture' : 'supply'}
                    aria-pressed={pin?.source === e.from && pin?.target === e.to}
                    {...controls({ source: e.from, target: e.to })}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        controls({ source: e.from, target: e.to }).onClick();
                      }
                    }}
                  >
                    <path
                      className="group-focus-visible/link:stroke-foreground group-focus-visible/link:stroke-2 group-focus-visible/link:[stroke-opacity:1]"
                      d={shape}
                      fill={color}
                      fillOpacity={active ? (selected ? 0.96 : 0.075) : opacity}
                      stroke={h > 3 ? 'var(--background)' : 'none'}
                      strokeWidth={1}
                      strokeOpacity={active && !selected ? 0 : 0.6}
                      vectorEffect="non-scaling-stroke"
                    />
                    <path
                      d={line(h / 2)}
                      fill="none"
                      stroke={color}
                      strokeWidth={h < 1.5 && h > 0 ? 1.35 : 0}
                      strokeDasharray="3 2"
                      strokeOpacity={selected ? 0.6 : 0.1}
                    />
                    <path
                      d={line(h / 2)}
                      stroke="transparent"
                      strokeWidth={Math.max(h, 7)}
                      fill="none"
                    />
                  </g>
                );
              })}
            </svg>
            {flow.hasCaptures &&
              bands.map(({ link, y, z, h }) =>
                link.events && h >= 15 && related(link) ? (
                  <span
                    key={link.from + '-' + link.to}
                    className="pointer-events-none absolute left-1/2 -translate-x-1/2 -translate-y-1/2 text-foreground"
                    style={{ top: (y + z + h) / 2 }}
                  >
                    <ArrowRight aria-hidden className="size-4" />
                  </span>
                ) : null,
              )}
          </div>
          {column(false)}
        </div>
      ) : (
        <p className="text-center py-5 text-muted-foreground">
          {zh ? '本队无队友补给记录' : 'No supply shared by this team'}
        </p>
      )}

      {flow.links.length > 0 && (
        <div className="min-h-7 flex flex-wrap items-center justify-between gap-1 text-xs text-muted-foreground">
          <span>
            {flow.hasCaptures
              ? zh
                ? '双色线表示缴获 · 点击锁定'
                : 'Two-tone links show captures · Click to pin'
              : zh
                ? '线宽表示推算量 · 点击锁定'
                : 'Width shows estimated volume · Click to pin'}
          </span>
          {uncertain.length ? (
            <Button variant="outline" size="xs" onClick={nextRange}>
              {uncertain.length} {zh ? '条有范围' : 'with ranges'} <ChevronRight aria-hidden />
            </Button>
          ) : (
            <span>{zh ? '当前口径下流向唯一' : 'Unique under this model'}</span>
          )}
        </div>
      )}
      {(focus || player) && (
        <div
          className={cn(
            contentShapeClasses,
            'flex min-h-16 items-center gap-3 bg-muted/65 px-4 py-2.5 text-sm @max-[32rem]/match-detail:gap-2 @max-[32rem]/match-detail:px-2.5',
          )}
          data-testid="supply-flow-detail"
          aria-live="polite"
        >
          {player ? (
            <div className="min-w-0 flex-1 grid gap-1">
              <span className="flex min-w-0 items-center gap-1.5">
                <TeamDot team={player.team} />
                {participant(player.id)}
              </span>
              <span className="text-xs text-muted-foreground">
                {current.length} {zh ? '条流向' : 'flows'} ·{' '}
                {out ? (zh ? '流出' : 'Outflow') : zh ? '流入' : 'Inflow'}
                {extra > 0 && ' · ' + (out ? lost : taken) + ' ' + fmt(extra)}
              </span>
            </div>
          ) : (
            focus && (
              <div className="grid flex-1 min-w-0 gap-1">
                <span className="flex min-w-0 items-center gap-1.5 @max-[32rem]/match-detail:text-xs">
                  <TeamDot team={teamOf(focus.from)} />
                  {participant(focus.from)}
                  <ArrowRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                  <TeamDot team={teamOf(focus.to)} />
                  {participant(focus.to)}
                </span>
                <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-muted-foreground">
                  {active ? (zh ? '选中流向' : 'Selected') : zh ? '最大流向' : 'Largest flow'}
                  <span aria-hidden>·</span>
                  {focus.events ? (
                    <>
                      <b className={teamText(teamOf(focus.to))}>{direction(focus)}</b>
                      <SupplyCaptures events={focus.events} />
                    </>
                  ) : range(focus) ? (
                    <span>
                      {zh ? '可行范围' : 'Range'} {range(focus)}
                    </span>
                  ) : (
                    <span>{zh ? '当前口径下金额唯一' : 'Unique under this model'}</span>
                  )}
                </div>
              </div>
            )
          )}
          <div className="shrink-0 text-right">
            <b className="block text-lg @max-[32rem]/match-detail:text-base">
              {player
                ? fmt(volume)
                : focus && (range(focus) ? (zh ? '约 ' : '≈ ') : '') + fmt(focus.estimate)}
            </b>
            {!player && denominator > 0 && (
              <span className="block text-xs text-muted-foreground">
                {shareOut ? (zh ? '占流出' : 'Of outflow') : zh ? '占流入' : 'Of inflow'}{' '}
                {fraction || '<0.1'}%
              </span>
            )}
          </div>
          {pin && (
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={zh ? '清除选择' : 'Clear selection'}
              onClick={clear}
            >
              <X />
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
