import { useTeamColors } from '@/lib/team-colors';
import { useContext, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ChevronDown,
  Crosshair,
  RotateCcw,
  Search,
  X,
  ArrowRight,
  SlidersHorizontal,
} from 'lucide-react';
import type { TimelineData, TimelinePlayer } from '@ba/contracts';
import { teamLabel } from '@ba/shared';
import { Button } from '@/components/ui/button';
import {
  InputGroup,
  InputGroupInput,
  InputGroupAddon,
  InputGroupClear,
} from '@/components/ui/input-group';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from '@/components/ui/dropdown-menu';
import { useI18n } from '@/hooks/useI18n';
import { chartMarkShapeClasses } from '@/lib/surfaces';
import { cn } from '@/lib/utils';
import { UnitSilhouette } from './UnitSilhouette';
import type { ScaleMode } from './scales';
import { defaultLossRadius } from './density';
import { useMapHistory } from './mapHistory';
import { ReplayContext } from './replay-context';
import {
  clock,
  fmt,
  indexReplay,
  noFilter,
  scopedUnits,
  teamName,
  matchesFilter,
  tradePoints,
  clusterBounds,
  unitState,
  type TradeMetric,
  type Unit,
  type View,
  type UnitFilter,
  type TimeRange,
} from './model';

export function useWidth(fallback = 680) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(fallback);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => {
      if (element.clientWidth > 0) setWidth(element.clientWidth);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return { ref, width };
}

function useViewPreferences() {
  return {
    grouped: useState(true),
    metric: useState<'value' | 'change' | 'difference'>('value'),
    lifePosition: useState({ key: '', selected: null as string | null, index: 0 }),
    reportPosition: useRef({ key: '', selected: null as string | null, scroll: 0, size: 48 }),
    area: useMapHistory(),
    mapRadius: useState(defaultLossRadius),
    scopedArea: useMapHistory(),
    lifeSort: useState('deploy'),
    lifeState: useState('all'),
    tradeMetric: useState<TradeMetric>('kills'),
    zeroGroup: useState<string | null>(null),
    scatterOnly: useState(false),
    scatterZoom: useState(false),
    scatterKey: useState(''),
    reportSort: useState('value'),
    reportKills: useState(false),
    mapDomain: useState<'match' | 'selection' | null>(null),
    tracks: useState(true),
    mapPins: useState(true),
    mapMode: useState<'space' | 'time'>('space'),
    mapWindow: useState(''),
    lossStep: useState(0),
    mapHeat: useState(true),
    objectives: useState(true),
    mapExpanded: useState(false),
  };
}

function positiveWindow(period: TimeRange) {
  if (period.end !== period.start) return period;
  return period.end > 0
    ? { start: period.start - 1, end: period.end, openStart: true }
    : { start: 0, end: 0.5 };
}
type MapScope = {
  label: string;
  ids: Set<string>;
  back: View;
  range: TimeRange;
  filter: UnitFilter;
  selection: string | null;
};
export function useReplayState(data: TimelineData, initialSecond?: number) {
  const prefs = useViewPreferences();
  const [relaxed, setRelaxed] = useState<string[]>([]);
  const [view, show] = useState<View>('overview');
  const [scales, setScales] = useState<Record<View, ScaleMode>>({
    overview: 'linear',
    life: 'linear',
    scatter: 'log',
    settlement: 'linear',
    map: 'linear',
  });
  const scale = scales[view];
  const setScale = (next: ScaleMode) => setScales((previous) => ({ ...previous, [view]: next }));
  const [picked, setPicked] = useState<string | null>(initialSecond === undefined ? null : '');
  const [mapScope, link] = useState<MapScope | null>(null);
  const [eventFilter, setEventFilter] = useState({ kind: 'all', player: 'all' });
  const [range, setWindow] = useState<TimeRange>({ start: 0, end: data.duration });
  const [filter, setFilter] = useState<UnitFilter>(noFilter);
  const [selected, setSelected] = useState<string | null>(null);
  const [inspectRange, setInspectRange] = useState<TimeRange | null>(null);
  const [origin, setOrigin] = useState<{ range: TimeRange; filter: UnitFilter } | null>(null);
  const [inspect, setInspect] = useState<string | null>(null);
  const [time, setTime] = useState<number | null>(initialSecond ?? null);
  const index = useMemo(() => indexReplay(data), [data]);
  const units = useMemo(
    () => scopedUnits(data, filter, range, index),
    [data, filter, range, index],
  );
  const full = range.start === 0 && range.end === data.duration;
  const setRange = (next: TimeRange) => {
    link(null);
    setRelaxed([]);
    setWindow(next);
    setTime(null);
    setPicked(null);
  };
  const setView = (target: View) => {
    setRelaxed([]);
    if (view === 'map' && mapScope && target !== 'map') {
      setWindow(mapScope.range);
      setFilter(mapScope.filter);
      setSelected(mapScope.selection);
      link(null);
    }
    if (target === 'overview' && origin) {
      setWindow(origin.range);
      setFilter(origin.filter);
      setOrigin(null);
    }
    show(target);
  };
  const showLosses = (label: string, ids: string[], period: TimeRange, unit?: Unit) => {
    prefs.mapMode[1]('space');
    prefs.scopedArea.reset();
    prefs.mapWindow[1]('');
    prefs.mapHeat[1](true);
    link({
      label,
      ids: new Set(ids),
      back: mapScope?.back ?? view,
      range: mapScope?.range ?? range,
      filter: mapScope?.filter ?? filter,
      selection: mapScope?.selection ?? selected,
    });
    setInspect(null);
    setFilter(noFilter);
    setSelected(unit?.id ?? null);
    setRelaxed([]);
    setWindow(positiveWindow(period));
    show('map');
  };
  const clear = () => {
    setFilter(noFilter);
    setRange({ start: 0, end: data.duration });
  };
  const openUnit = (unit: Unit, period?: TimeRange) => {
    setInspectRange(period ?? null);
    setSelected(unit.id);
    setInspect(unit.id);
  };
  const locate = (unit: Unit, target: View, period: TimeRange) => {
    prefs.zeroGroup[1](null);
    if (target === 'map' && unit.death !== null) {
      showLosses(
        unit.unit + ' · ' + clock(unit.death),
        [unit.id],
        { start: unit.death, end: unit.death },
        unit,
      );
      return;
    }
    if (view === 'overview' && inspectRange) setOrigin({ range, filter });
    const changes: string[] = [];
    let activeFilter = filter;
    if (!matchesFilter(unit, filter)) {
      activeFilter = noFilter;
      setFilter(noFilter);
      changes.push('filterPlayer');
    }
    let visible = positiveWindow(period);
    let candidates = scopedUnits(data, activeFilter, visible, index);
    if (!candidates.some((u) => u.id === unit.id)) {
      visible = { start: 0, end: data.duration };
      candidates = scopedUnits(data, activeFilter, visible, index);
      changes.push('timeWindow');
    }
    const existing = candidates.find((u) => u.id === unit.id) ?? unit;
    if (
      target === 'life' &&
      prefs.lifeState[0] !== 'all' &&
      prefs.lifeState[0] !== unitState(existing)
    ) {
      prefs.lifeState[1]('all');
      changes.push('status');
    }
    if (target === 'settlement' && prefs.reportKills[0] && !existing.kills) {
      prefs.reportKills[1](false);
      changes.push('hasKills');
    }
    if (target === 'scatter') {
      prefs.scatterKey[1]('');
      const points = tradePoints(candidates, prefs.tradeMetric[0], visible);
      const point = points.find((p) => p.units.some((u) => u.id === unit.id));
      const only = prefs.scatterOnly[0] && !!point?.frontier;
      if (prefs.scatterOnly[0] && !only) {
        prefs.scatterOnly[1](false);
        changes.push('frontOnly');
      }
      const bounds = clusterBounds(points, only);
      if (
        prefs.scatterZoom[0] &&
        (existing.cost > bounds.cost || Math.abs(point?.value ?? 0) > bounds.value)
      ) {
        prefs.scatterZoom[1](false);
        changes.push('dense');
      }
    }
    link(null);
    setRelaxed(changes);
    setWindow(visible);
    setInspect(null);
    setSelected(unit.id);
    show(target);
  };
  return {
    data,
    view,
    setView,
    scale,
    setScale,
    showLosses,
    prefs,
    relaxed,
    setRelaxed,
    inspectRange,
    origin,
    mapScope,
    picked,
    setPicked,
    eventFilter,
    setEventFilter,
    range,
    setRange,
    filter,
    setFilter,
    selected,
    setSelected,
    inspect,
    setInspect,
    time,
    setTime,
    index,
    units,
    full,
    clear,
    openUnit,
    locate,
  };
}
export function useTimeline() {
  const ctx = useContext(ReplayContext);
  const i18n = useI18n();
  if (!ctx) throw new Error('Missing replay context');
  return { ...ctx, ...i18n };
}

export function TeamDot({ team }: { team: number }) {
  const { teamBackground } = useTeamColors();
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-block size-2 shrink-0',
        teamBackground(team),
        team === 0 ? 'rounded-full' : [chartMarkShapeClasses, 'rotate-45'],
      )}
    />
  );
}

export function TeamLabel({ team }: { team: number | null }) {
  const { teamText } = useTeamColors();
  if (team !== 0 && team !== 1) return teamLabel(team === 100 ? 100 : null);
  return (
    <span
      data-preserve-color
      className={cn('inline-flex items-center gap-1.5 whitespace-nowrap', teamText(team))}
    >
      <TeamDot team={team} />
      {teamName(team)}
    </span>
  );
}

export function UnitName({
  unit,
  secondary = true,
  showTeam = true,
}: {
  unit: Unit;
  secondary?: boolean;
  showTeam?: boolean;
}) {
  const { teamText } = useTeamColors();
  return (
    <span className="@container/identity flex min-w-0 flex-1 items-center [contain-intrinsic-inline-size:10rem] gap-2 text-left">
      <span className={cn('inline-flex shrink-0', teamText(unit.team))}>
        <UnitSilhouette unit={unit} className="h-auto w-8 @max-[8rem]/identity:w-6" />
      </span>
      <span className="grid min-w-0 gap-0.5">
        <span className="truncate text-sm font-medium" title={unit.unit}>
          {unit.unit}
        </span>
        {secondary && (
          <span className="truncate text-xs font-normal text-muted-foreground" title={unit.player}>
            {showTeam && <span className="sr-only">{teamName(unit.team)} · </span>}
            {unit.player}
          </span>
        )}
      </span>
    </span>
  );
}

export function Menu({
  label,
  value,
  items,
  onChange,
  icon,
  className,
  size = 'sm',
  renderItem,
}: {
  label: string;
  size?: 'sm' | 'default';
  renderItem?: (key: string, name: string, trigger: boolean) => ReactNode;
  value: string;
  items: readonly (readonly [string, string])[];
  onChange: (key: string) => void;
  icon?: ReactNode;
  className?: string;
}) {
  const current = items.find((item) => item[0] === value)?.[1] ?? label;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            className={cn('min-w-0 max-w-full', className)}
            variant="outline"
            size={size}
            aria-label={label + ' · ' + current}
          />
        }
      >
        {icon}
        {renderItem ? (
          renderItem(value, current, true)
        ) : (
          <span className="truncate">{current}</span>
        )}
        <ChevronDown data-icon="inline-end" />
      </DropdownMenuTrigger>
      <DropdownMenuContent width="content" align="start" aria-label={label}>
        <DropdownMenuRadioGroup value={value} onValueChange={onChange}>
          {items.map(([key, name]) => (
            <DropdownMenuRadioItem key={key} value={key}>
              {renderItem ? (
                renderItem(key, name, false)
              ) : (
                <span className="max-w-64 truncate">{name}</span>
              )}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function PlayerMenu({
  players,
  value,
  onChange,
  label,
  localId,
  className,
  allowAll = true,
}: {
  players: TimelinePlayer[];
  value: string;
  onChange: (id: string) => void;
  label: string;
  localId?: string | null;
  className?: string;
  allowAll?: boolean;
}) {
  const { teamText } = useTeamColors();
  const { t } = useI18n();
  const ordered = [...players].sort((a, b) => a.team - b.team);
  const items: [string, string][] = ordered.map((p) => [p.id, p.name.trim() || '#' + p.id]);
  if (allowAll) items.unshift(['all', t('timeline.allPlayers')]);
  return (
    <Menu
      label={label}
      size={allowAll ? 'sm' : 'default'}
      className={className}
      value={value}
      items={items}
      onChange={onChange}
      renderItem={(id, name, trigger) => {
        const player = ordered.find((p) => p.id === id);
        if (!player) return <span className="truncate">{name}</span>;
        return (
          <span
            className={cn(
              'flex min-w-0 items-center gap-2 text-left',
              !trigger && 'flex-1 min-w-40',
            )}
          >
            <TeamDot team={player.team} />
            <span className="max-w-56 truncate" title={name}>
              {name}
            </span>
            {id === localId && <span className="text-xs text-info">{t('review.self')}</span>}
            {!trigger && (
              <span
                data-preserve-color
                className={cn('ml-auto pl-2 text-xs', teamText(player.team))}
              >
                {teamName(player.team)}
              </span>
            )}
          </span>
        );
      }}
    />
  );
}

export function ReplayFilters({
  children,
  compactAction,
  search = true,
  count,
  extra = [],
  onClear,
}: {
  children?: ReactNode;
  compactAction?: ReactNode;
  search?: boolean;
  count?: number;
  extra?: (string | false)[];
  onClear?: () => void;
}) {
  const { filter, setFilter, data, t, units } = useTimeline();
  const [expanded, setExpanded] = useState(false);
  const filters =
    Number(!!filter.player) +
    Number(filter.side !== 'both') +
    Number(!!filter.search) +
    extra.filter(Boolean).length;
  const reset = () => {
    setFilter(noFilter);
    onClear?.();
  };
  const options: [string, string][] = [
    ['both', t('timeline.both')],
    ['0', teamName(0)],
    ['1', teamName(1)],
  ];
  const players = data.players.filter(
    (player) => filter.side === 'both' || String(player.team) === filter.side,
  );
  const resultLabel = t('timeline.units', { count: fmt(count ?? units.length) });
  return (
    <div className="grid min-w-0 gap-2">
      <div className="flex flex-wrap items-center gap-2 @[43rem]/replay:hidden">
        <Button
          size="sm"
          variant={filters ? 'secondary' : 'outline'}
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
        >
          <SlidersHorizontal />
          {t('timeline.filters')}
          {filters > 0 && ' · ' + filters}
        </Button>
        {!expanded && filters > 0 && (
          <Button
            size="sm"
            variant="ghost"
            className="max-w-[45%]"
            onClick={reset}
            aria-label={t('timeline.reset')}
          >
            {filter.side !== 'both' && <TeamDot team={Number(filter.side)} />}
            <span className="truncate">
              {[
                filter.side === 'both' ? '' : teamName(Number(filter.side)),
                players.find((p) => p.id === filter.player)?.name,
                filter.search,
                ...extra,
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
            <X />
          </Button>
        )}
        {compactAction ?? (
          <span className="ml-auto text-xs tabular-nums text-muted-foreground">{resultLabel}</span>
        )}
      </div>
      <div
        className={cn(
          'flex min-w-0 flex-wrap items-center gap-2',
          !expanded && '@max-[43rem]/replay:hidden',
        )}
      >
        <Menu
          label={t('timeline.filterSide')}
          value={filter.side}
          items={options}
          renderItem={(side, label) =>
            side === 'both' ? (
              <span className="truncate">{label}</span>
            ) : (
              <TeamLabel team={Number(side)} />
            )
          }
          onChange={(side) =>
            setFilter({ ...filter, side: side as UnitFilter['side'], player: '' })
          }
        />
        <PlayerMenu
          label={t('timeline.filterPlayer')}
          className="max-w-48"
          value={filter.player || 'all'}
          players={players}
          onChange={(player) => setFilter({ ...filter, player: player === 'all' ? '' : player })}
        />
        {search && (
          <InputGroup className="w-48 min-w-36 flex-[1_1_10rem] max-w-68">
            <InputGroupAddon>
              <Search />
            </InputGroupAddon>
            <InputGroupInput
              type="search"
              placeholder={t('timeline.search')}
              aria-label={t('timeline.search')}
              value={filter.search}
              onChange={(e) => setFilter({ ...filter, search: e.target.value })}
            />
            {filter.search && (
              <InputGroupClear
                label={t('clearSearch')}
                onClear={() => setFilter({ ...filter, search: '' })}
              />
            )}
          </InputGroup>
        )}
        {children}
        {filters > 0 && (
          <Button variant="ghost" size="sm" onClick={reset}>
            <RotateCcw data-icon="inline-start" />
            {t('timeline.clear')}
          </Button>
        )}
        <span className="ml-auto text-xs tabular-nums text-muted-foreground @max-[43rem]/replay:hidden">
          {resultLabel}
        </span>
      </div>
    </div>
  );
}

export function NoResults({ message, onReset }: { message?: string; onReset?: () => void }) {
  const { clear, t } = useTimeline();
  return (
    <div
      role="status"
      className="flex min-h-56 flex-col items-center justify-center gap-3 text-sm text-muted-foreground"
    >
      <Crosshair className="size-6" />
      {message ?? t('timeline.noUnits')}
      <Button
        variant="outline"
        size="sm"
        onClick={() => {
          clear();
          onReset?.();
        }}
      >
        {t('timeline.reset')}
      </Button>
    </div>
  );
}
export function RangeText({ range }: { range: TimeRange }) {
  return (
    <span className="inline-flex items-center gap-1 font-mono text-xs tabular-nums">
      {clock(range.start)}
      <ArrowRight className="size-3" />
      {clock(range.end)}
    </span>
  );
}
