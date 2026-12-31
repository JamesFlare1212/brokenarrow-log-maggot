import { useId, useState } from 'react';
import {
  ArrowRight,
  ArrowRightFromLine,
  ArrowRightToLine,
  ChevronRight,
  Repeat2,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/hooks/useI18n';
import { useTeamColors } from '@/lib/team-colors';
import { contentShapeClasses } from '@/lib/surfaces';
import { cn } from '@/lib/utils';
import { fmt } from '../timeline/model';
import { TeamDot, useWidth } from '../timeline/presentation';
import { SupplyCaptures } from './SupplyCaptures';
import type { teamFlow } from './supply-order';
import type { SupplyLink as Edge } from '@ba/contracts';

type Flow = ReturnType<typeof teamFlow>;
type Selection = { source?: number; target?: number };
const isSelf = (link: Edge) => link.from === link.to;

function layout(flow: Flow) {
  const rows = Math.max(flow.left.length, flow.right.length);
  const height = rows < 4 ? Math.max(100, rows * 76) : Math.max(296, rows * 60);
  const scale =
    49 /
    Math.max(
      1,
      ...flow.left.map((id) => flow.volume(id, true)),
      ...flow.right.map((id) => flow.volume(id, false)),
    );
  function ports(ids: number[], out: boolean) {
    const dy = height / ids.length;
    return ids.map((id, i) => {
      const p = flow.players.get(id)!;
      const extra = out ? p.lost : p.taken;
      const amount = flow.volume(id, out);
      const size = amount * scale;
      const center = dy * (i + 0.5);
      return { id, amount, extra, size, top: center - size / 2, cursor: center - size / 2 };
    });
  }
  const left = ports(flow.left, true),
    right = ports(flow.right, false);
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
    })
    .sort((a, b) => Number(isSelf(b.link)) - Number(isSelf(a.link)));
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
  const { ref, width } = useWidth(600);
  const taken = zh ? '缴获' : 'Captured';
  const lost = zh ? '被夺' : 'Seized';
  const selfUse = zh ? '自用' : 'Self-use';
  const direction = (e: Edge) => (teamOf(e.to) === flow.team ? taken : lost);
  const [pin, select] = useState<Selection>();
  const [hover, preview] = useState<Selection>();
  const { height, left, right, bands } = layout(flow);
  const active = pin ?? hover;
  const related = (e: Pick<Edge, 'from' | 'to'>) =>
    (active?.source == null || e.from === active.source) &&
    (active?.target == null || e.to === active.target);
  const current = flow.links.filter(related);
  const connected = (source: boolean, id: number) =>
    !active ||
    (source ? active.source : active.target) === id ||
    current.some((e) => (source ? e.from : e.to) === id);
  const focus = current.sort((a, b) => b.estimate - a.estimate)[0];
  const node =
    active && (active.source == null || active.target == null)
      ? (active.source ?? active.target)
      : undefined;
  const player = node == null ? undefined : flow.players.get(node);
  const out = active?.source != null;
  const volume = player ? flow.volume(player.id, out) : 0;
  const extra = player ? (out ? player.lost : player.taken) : 0;
  const shareOut = !!focus?.events && teamOf(focus.from) === flow.team;
  const own = focus && isSelf(focus);
  const denominator = !focus
    ? 0
    : own
      ? focus.estimate + flow.players.get(focus.to)!.received
      : flow.volume(shareOut ? focus.from : focus.to, shareOut);
  const fraction =
    focus && denominator > 0 ? Math.round((focus.estimate * 1000) / denominator) / 10 : 0;
  const label = (e: Edge) =>
    names.get(e.from) +
    (isSelf(e) ? ' · ' + selfUse : ' → ' + names.get(e.to)) +
    ' · ' +
    fmt(e.estimate);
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
    <div
      className={cn(
        'grid min-w-0 auto-rows-fr items-center',
        source ? 'justify-items-end' : 'justify-items-start',
      )}
    >
      {(source ? left : right).map((p) => {
        const primary = (source ? active?.source : active?.target) === p.id;
        const linked = connected(source, p.id);
        return (
          <Button
            key={p.id}
            variant="overlay"
            aria-pressed={!!pin && node === p.id && source === out}
            title={
              p.extra
                ? names.get(p.id) + ' · ' + (source ? lost : taken) + ' ' + fmt(p.extra)
                : names.get(p.id)
            }
            className={cn(
              'h-auto min-w-[min(100%,7.5rem)] max-w-full flex-col gap-0 px-1 @[36rem]/match-detail:px-2 text-sm leading-4 @max-[32rem]/match-detail:text-xs',
              'transition-[background-color,border-color,opacity] duration-150 ease-out motion-reduce:transition-none active:not-aria-[haspopup]:translate-y-0 active:bg-current/25 active:border-current/60 active:duration-75',
              teamText(teamOf(p.id)),
              p.extra ? 'py-0.5' : 'py-1',
              source ? 'items-end' : 'items-start',
              primary &&
                (pin ? 'bg-current/15 border-current/45' : 'bg-current/10 border-current/20'),
              active && !primary && linked && 'bg-current/[.06]',
              !linked && 'opacity-50 active:opacity-100 focus-visible:opacity-100',
            )}
            {...controls(source ? { source: p.id } : { target: p.id })}
          >
            <span className="inline-flex max-w-full items-center gap-1.5 text-foreground">
              {!source && <TeamDot team={teamOf(p.id)} />}
              <span className="min-w-0 truncate">{names.get(p.id)}</span>
              {source && <TeamDot team={teamOf(p.id)} />}
            </span>
            <strong className="text-sm leading-5">{fmt(p.amount)}</strong>
            {!!p.extra && (
              <span className="text-xs font-normal text-muted-foreground leading-4 @max-[32rem]/match-detail:text-[11px]">
                {zh && p.extra < p.amount && '含'}
                {source ? lost : taken}
                {p.extra < p.amount && ' ' + fmt(p.extra)}
              </span>
            )}
          </Button>
        );
      })}
    </div>
  );
  return (
    <div
      className="grid min-w-0 gap-2"
      data-testid="team-diagram"
      onKeyDown={(e) => {
        if (e.key === 'Escape') clear();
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
          <div ref={ref} className="relative min-w-0">
            <svg
              role="group"
              aria-label={zh ? '补给连线' : 'Supply links'}
              className="w-full"
              height={height}
              viewBox={'0 0 600 ' + height}
              preserveAspectRatio="none"
            >
              <defs>
                <pattern
                  id={gradientId + '-self'}
                  width="9"
                  height="9"
                  patternUnits="userSpaceOnUse"
                  patternTransform={`scale(${600 / width} 1) rotate(35)`}
                >
                  <rect width="9" height="9" fill={ink(flow.team)} fillOpacity={0.34} />
                  <rect width="2" height="9" fill={ink(flow.team)} fillOpacity={0.56} />
                </pattern>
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
                  <g
                    key={p.id}
                    className={cn(
                      'motion-safe:transition-opacity',
                      !connected(i === 0, p.id) && 'opacity-25',
                    )}
                  >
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
                const color = isSelf(e)
                  ? 'url(#' + gradientId + '-self)'
                  : 'url(#' + gradientId + '-' + teamOf(e.from) + '-' + teamOf(e.to) + ')';
                const opacity = e.events ? 0.82 : isSelf(e) ? 0.64 : 0.55;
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
                    data-kind={e.events ? 'capture' : isSelf(e) ? 'self' : 'supply'}
                    aria-pressed={pin?.source === e.from && pin?.target === e.to}
                    {...controls({ source: e.from, target: e.to })}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        if (!event.repeat) controls({ source: e.from, target: e.to }).onClick();
                      }
                    }}
                  >
                    <path
                      className="motion-safe:transition-[fill-opacity,stroke-opacity] ease-out group-active/link:[fill-opacity:1] group-focus-visible/link:[paint-order:stroke] group-focus-visible/link:stroke-foreground/75 group-focus-visible/link:stroke-2 group-focus-visible/link:[stroke-opacity:1]"
                      d={shape}
                      fill={color}
                      fillOpacity={active ? (selected ? 0.96 : 0.075) : opacity}
                      stroke={h > 3 ? 'var(--background)' : 'none'}
                      strokeWidth={1}
                      strokeOpacity={active && !selected ? 0 : 0.6}
                      vectorEffect="non-scaling-stroke"
                    />
                    <path
                      className="motion-safe:transition-[stroke-opacity] ease-out"
                      d={line(h / 2)}
                      fill="none"
                      stroke={color}
                      strokeWidth={h < 1.5 && h > 0 ? 1.35 : 0}
                      strokeDasharray="3 2"
                      strokeOpacity={selected ? 0.6 : 0.1}
                    />
                    {pin && selected && h > 0 && (
                      <path
                        key={pin.source + ':' + pin.target}
                        aria-hidden
                        className="pointer-events-none stroke-foreground/65 motion-reduce:hidden [stroke-dashoffset:-1.01] starting:[stroke-dashoffset:0.15] transition-[stroke-dashoffset] duration-500 ease-out"
                        d={line(h / 2)}
                        fill="none"
                        pathLength={1}
                        strokeDasharray="0.14 1.02"
                        strokeWidth={Math.min(2, h)}
                        strokeLinecap="round"
                      />
                    )}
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
                link.events && h >= 15 ? (
                  <span
                    key={link.from + '-' + link.to}
                    className={cn(
                      'pointer-events-none absolute left-1/2 -translate-x-1/2 -translate-y-1/2 text-foreground motion-safe:transition-opacity',
                      !related(link) && 'opacity-0',
                    )}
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
          {flow.selfTotal && !flow.hasSelf
            ? zh
              ? '本队只有自用补给，打开「显示自用」即可查看。'
              : 'Only self-use recorded. Turn on “Show self-use” to view it.'
            : zh
              ? '本队无补给记录'
              : 'No supply recorded for this team'}
        </p>
      )}

      {flow.links.length > 0 && (
        <div className="min-h-7 flex flex-wrap items-center justify-between gap-1 text-xs text-muted-foreground">
          <div className="flex flex-wrap items-center gap-x-1">
            {flow.hasSelf && <span>{zh ? '斜纹为自用 ·' : 'Stripes show self-use ·'}</span>}
            {flow.hasCaptures && (
              <span>{zh ? '双色为缴获 ·' : 'Two-tone links show captures ·'}</span>
            )}
            {!flow.hasCaptures && !flow.hasSelf && (
              <span>{zh ? '线宽表示推算量 ·' : 'Width shows estimated volume ·'}</span>
            )}
            {pin ? (
              <Button
                variant="ghost"
                size="xs"
                className="gap-0.5 px-1 text-xs motion-safe:animate-in motion-safe:fade-in"
                aria-label={zh ? '清除选择' : 'Clear selection'}
                onClick={clear}
              >
                {zh ? '已锁定' : 'Pinned'} <X aria-hidden />
              </Button>
            ) : (
              <span>{zh ? '点击锁定' : 'Click to pin'}</span>
            )}
          </div>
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
                {player.self > 0 && ' · ' + selfUse + ' ' + fmt(player.self)}
                {extra > 0 && ' · ' + (out ? lost : taken) + ' ' + fmt(extra)}
              </span>
            </div>
          ) : (
            focus && (
              <div className="grid flex-1 min-w-0 gap-1">
                <span className="flex min-w-0 items-center gap-1.5 @max-[32rem]/match-detail:text-xs">
                  <TeamDot team={teamOf(focus.from)} />
                  {participant(focus.from)}
                  {own ? (
                    <span className="inline-flex items-center gap-1 text-muted-foreground">
                      <Repeat2 className="size-4" aria-hidden /> {selfUse}
                    </span>
                  ) : (
                    <>
                      <ArrowRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                      <TeamDot team={teamOf(focus.to)} />
                      {participant(focus.to)}
                    </>
                  )}
                </span>
                <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-muted-foreground">
                  <span
                    className={cn(
                      'inline-flex items-center gap-1.5',
                      own && '@max-[32rem]/match-detail:sr-only',
                    )}
                  >
                    {active ? (zh ? '选中流向' : 'Selected') : zh ? '最大流向' : 'Largest flow'}
                    <span aria-hidden>·</span>
                  </span>
                  {own ? (
                    <span>
                      {zh ? '消耗' : 'Used'} {fmt(denominator)} − {zh ? '取自队友' : 'From allies'}{' '}
                      {fmt(flow.players.get(focus.to)!.received)}
                    </span>
                  ) : focus.events ? (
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
                {own
                  ? zh
                    ? '占消耗'
                    : 'Of usage'
                  : shareOut
                    ? zh
                      ? '占流出'
                      : 'Of outflow'
                    : zh
                      ? '占流入'
                      : 'Of inflow'}{' '}
                {fraction || '<0.1'}%
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
