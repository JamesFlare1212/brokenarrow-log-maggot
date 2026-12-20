import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, ArrowUpDown, ChevronRight, CornerUpLeft, Crosshair, X } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Pagination } from '@/components/Pagination';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { magnitude } from './scales';
import {
  byValue,
  clamp,
  clock,
  fmt,
  ink,
  unitEnd,
  unitState,
  within,
  timeTicks,
  type Unit,
  type TimeRange,
} from './model';
import {
  Menu,
  NoResults,
  ReplayFilters,
  TeamDot,
  UnitName,
  useTimeline,
  useWidth,
} from './presentation';

export function LifeBand({
  unit,
  range,
  width = 380,
}: {
  unit: Unit;
  range: TimeRange;
  width?: number;
}) {
  const { index, t, data } = useTimeline();
  const end = unitEnd(unit, data.duration);
  const from = clamp(unit.spawn, range.start, range.end);
  const position = (s: number) =>
    clamp(((s - range.start) / (range.end - range.start)) * 100, 0, 100);
  const left = position(from),
    right = end === null ? left : position(end);
  const kills = (index.kills.get(unit.id) ?? []).filter((e) => within(range, e.second));
  const groups: Array<typeof kills> = [];
  for (const kill of kills) {
    const group = groups.at(-1);
    if (group && (Math.abs(position(kill.second) - position(group[0]!.second)) * width) / 100 < 17)
      group.push(kill);
    else groups.push([kill]);
  }
  const state = unitState(unit);
  const Icon = state === 'returned' ? CornerUpLeft : state === 'lost' ? X : ArrowRight;
  return (
    <div className="relative h-7 min-w-0" data-testid="life-band" style={{ color: ink(unit.team) }}>
      {end !== null ? (
        <span
          className="absolute top-2 h-3 min-w-0.5 rounded-[3px] bg-current/25"
          style={{ left: left + '%', width: Math.max(0, right - left) + '%' }}
        >
          <span className="absolute inset-x-0 top-[5px] border-t-2 border-current/60" />
        </span>
      ) : (
        <span
          className="absolute top-1.5 h-4 border-l-2 border-dashed"
          style={{ left: left + '%' }}
        />
      )}
      {unit.spawn >= range.start && (
        <span
          className="absolute top-2 h-3 w-0.5 rounded-full bg-current"
          style={{ left: left + '%' }}
        />
      )}
      {end !== null && end <= range.end && (
        <span
          className="absolute top-1/2 flex size-4 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-card ring-1 ring-current/40"
          style={{ left: right + '%' }}
        >
          <Icon className="size-3" strokeWidth={2.5} aria-hidden />
        </span>
      )}
      {groups.map((group) => {
        const first = group[0]!;
        const x = position(first.second);
        const nearEnd =
          end !== null && end <= range.end && (Math.abs(x - right) * width) / 100 < 14;
        return (
          <span
            key={first.victimId}
            className={cn(
              'absolute -translate-x-1/2 -translate-y-1/2 outline outline-card',
              group.length > 1
                ? 'grid size-4 place-content-center rounded-full bg-current'
                : 'size-2 rotate-45 rounded-[1px] bg-current',
              nearEnd ? 'top-0' : 'top-1/2',
              group.some((k) => k.friendly) && 'bg-destructive',
            )}
            title={group
              .map(
                (kill) =>
                  clock(kill.second) +
                  ' · ' +
                  t(kill.friendly ? 'timeline.friendly' : 'timeline.victim') +
                  ' ' +
                  kill.victim.unit +
                  ' · ' +
                  fmt(kill.victim.cost),
              )
              .join('\n')}
            style={{ left: x + '%' }}
          >
            {group.length > 1 && (
              <span className="text-[10px] font-bold text-background">{group.length}</span>
            )}
          </span>
        );
      })}
    </div>
  );
}
const durationOf = (unit: Unit, duration: number) => (unitEnd(unit, duration) ?? -1) - unit.spawn;
const pageSize = 40;
export function Lifetimes() {
  const { data, units, range, t, selected, openUnit, full, setSelected } = useTimeline();
  const { prefs, filter, scale } = useTimeline();
  const [sort, setSort] = prefs.lifeSort;
  const [state, setState] = prefs.lifeState;
  const position = prefs.lifePosition;
  const key = JSON.stringify([range, filter, sort, state]);
  const [page, setPage] = useState(() =>
    position.current.key === key ? position.current.page : 1,
  );
  const [expanded, setExpanded] = prefs.lifeExpanded;
  const list = useRef<HTMLDivElement>(null);
  const { ref, width } = useWidth(550);
  const ticks = timeTicks(range, width);
  const result = useMemo(
    () =>
      units
        .filter((u) => state === 'all' || unitState(u) === state)
        .sort((a, b) =>
          sort === 'value'
            ? byValue(a, b)
            : sort === 'longest'
              ? durationOf(b, data.duration) - durationOf(a, data.duration)
              : sort === 'cost'
                ? b.cost - a.cost
                : a.spawn - b.spawn || a.team - b.team || b.cost - a.cost,
        ),
    [units, state, sort, data.duration],
  );
  const maxValue = result.reduce((max, u) => Math.max(max, u.killValue), 1);
  const selection = selected ? result.find((u) => u.id === selected) : undefined;
  const selectedIndex = selection ? result.indexOf(selection) : -1;
  useLayoutEffect(() => {
    const root = list.current;
    if (!root) return;
    const previous = position.current;
    const restore = previous.key === key && previous.selected === selected;
    const target = restore ? previous.page : Math.max(1, Math.floor(selectedIndex / pageSize) + 1);
    if (page !== target) {
      setPage(target);
      return;
    }
    const row = root.querySelector<HTMLElement>('[data-selected=true]');
    const visible =
      row &&
      row.offsetTop >= root.scrollTop + 60 &&
      row.offsetTop + row.offsetHeight <= root.scrollTop + root.clientHeight;
    root.scrollTop = restore
      ? previous.scroll
      : visible
        ? root.scrollTop
        : Math.max(0, (row?.offsetTop ?? 0) - 76);
    position.current = { key, selected, page, scroll: root.scrollTop };
  }, [page, key, position, selected, selectedIndex]);
  const current = clamp(page, 1, Math.max(1, Math.ceil(result.length / pageSize)));
  const rows = result.slice((current - 1) * pageSize, current * pageSize);
  const grid =
    'grid min-w-0 grid-cols-[minmax(8.5rem,1.15fr)_minmax(8rem,4fr)_3.5rem_4rem_1rem] items-center gap-x-4 px-4 @max-[42rem]/replay:grid-cols-[minmax(0,1fr)_3.5rem_4rem] @max-[42rem]/replay:gap-x-2 @max-[42rem]/replay:px-4 @max-[42rem]/replay:gap-y-2';
  return (
    <div className="grid min-w-0 gap-3">
      <ReplayFilters
        count={result.length}
        extra={[
          state !== 'all' && t('timeline.' + state),
          sort !== 'deploy' && t('timeline.sort.' + sort),
        ]}
        onClear={() => {
          setState('all');
          setSort('deploy');
        }}
      >
        <Menu
          value={state}
          label={t('timeline.status')}
          onChange={setState}
          items={['all', 'alive', 'lost', 'returned'].map((k) => [
            k,
            t('timeline.' + (k === 'all' ? 'allStates' : k)),
          ])}
        />
        <Menu
          icon={<ArrowUpDown className="size-3.5" />}
          value={sort}
          label={t('timeline.sort')}
          onChange={setSort}
          items={['deploy', 'longest', 'cost', 'value'].map((k) => [k, t('timeline.sort.' + k)])}
        />
      </ReplayFilters>
      {!rows.length ? (
        <NoResults onReset={() => setState('all')} />
      ) : (
        <Card size="sm" className="min-w-0 gap-0 py-0">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
            <h3 className="text-base font-semibold">{t('timeline.lifetimes')}</h3>
            <span className="text-xs text-muted-foreground @max-[42rem]/replay:hidden">
              {t('timeline.sort.' + sort)}
            </span>
            <div className="ml-auto flex flex-wrap items-center gap-3 text-xs @max-[42rem]/replay:ml-0 @max-[42rem]/replay:gap-2 text-muted-foreground [&>span]:inline-flex [&>span]:items-center [&>span]:gap-1.5 [&_svg]:size-3.5">
              <span>
                <TeamDot team={0} />
                Alpha
              </span>
              <span>
                <TeamDot team={1} />
                Bravo
              </span>
              <span>
                <i className="size-1.5 rotate-45 bg-foreground" />
                {t('timeline.kills')}
              </span>
              <span>
                <X />
                {t('timeline.lost')}
              </span>
              <span>
                <CornerUpLeft />
                {t('timeline.returned')}
              </span>
              <span>
                <ArrowRight />
                {t('timeline.alive')}
              </span>
            </div>
          </div>
          {units.some((u) => u.refunded && u.returnedAt === null) && (
            <div className="px-4 pb-2 text-xs text-muted-foreground">
              {t('timeline.unknownExit')}
            </div>
          )}
          {selection && (
            <div className="flex flex-wrap items-center gap-2 border-t border-border px-4 py-2 text-xs">
              <Crosshair className="size-4" />
              <span>
                {selection.unit} · #{selection.netId}
              </span>
              <Button size="sm" variant="ghost" onClick={() => setSelected(null)}>
                <X />
                {t('timeline.clearUnit')}
              </Button>
            </div>
          )}
          <div
            ref={list}
            onScroll={(e) => {
              position.current.scroll = e.currentTarget.scrollTop;
            }}
            tabIndex={0}
            role="region"
            aria-label={t('timeline.lifetimes')}
            className={cn(
              'relative min-h-40 overflow-auto overscroll-contain [scrollbar-gutter:stable] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring',
              !expanded && 'max-h-[clamp(21rem,56vh,46rem)]',
            )}
          >
            <div
              className={cn(
                grid,
                'sticky top-0 z-10 h-10 @max-[42rem]/replay:h-auto @max-[42rem]/replay:py-2 border-y border-border bg-card text-xs font-medium text-muted-foreground',
              )}
            >
              <span>{t('timeline.unitPlayer')}</span>
              <div
                className="relative h-4 @max-[42rem]/replay:col-span-full @max-[42rem]/replay:row-start-2"
                ref={ref}
              >
                {ticks.map((s, i) => (
                  <span
                    key={s}
                    className={cn(
                      'absolute font-mono text-[11px]',
                      i === 0
                        ? ''
                        : i === ticks.length - 1
                          ? '-translate-x-full'
                          : '-translate-x-1/2',
                    )}
                    style={{ left: (100 * (s - range.start)) / (range.end - range.start) + '%' }}
                  >
                    {clock(s)}
                  </span>
                ))}
              </div>
              <span className="text-right">{t('timeline.duration')}</span>
              <span className="text-right">
                {t('timeline.killValue')}
                {scale === 'log' && ' · ' + t('timeline.log')}
              </span>
            </div>
            {rows.map((unit) => {
              const end = unitEnd(unit, data.duration);
              const description = [
                unit.unit,
                unit.player,
                '#' + unit.netId,
                clock(unit.spawn) + '–' + (end === null ? '?' : clock(end)),
                t('timeline.' + unitState(unit)),
                t('timeline.killValue') + ' ' + unit.killValue,
              ].join(' · ');
              return (
                <button
                  key={unit.id}
                  data-testid="life-row"
                  data-selected={selected === unit.id}
                  title={description}
                  aria-label={description}
                  className={cn(
                    grid,
                    'w-full border-b border-border/70 py-2 text-left hover:bg-foreground/[.04] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring data-[selected=true]:bg-foreground/[.075] data-[selected=true]:ring-1 data-[selected=true]:ring-inset data-[selected=true]:ring-foreground/25',
                  )}
                  onClick={() => openUnit(unit)}
                >
                  <UnitName unit={unit} />
                  <div className="relative min-w-0 @max-[42rem]/replay:col-span-full @max-[42rem]/replay:row-start-2">
                    {ticks.map((s) => (
                      <span
                        key={s}
                        className="absolute -inset-y-4 w-px bg-foreground/[.065] @max-[42rem]/replay:-inset-y-1"
                        style={{
                          left: (100 * (s - range.start)) / (range.end - range.start) + '%',
                        }}
                      />
                    ))}
                    <LifeBand unit={unit} range={range} width={width} />
                  </div>
                  <span className="text-right font-mono text-xs tabular-nums">
                    {end === null ? '—' : clock(end - unit.spawn)}
                  </span>
                  <span className="grid gap-1 text-right font-medium tabular-nums">
                    {fmt(unit.killValue)}
                    <span className="relative h-1 overflow-hidden rounded-full bg-muted">
                      <span
                        className="absolute inset-y-0 left-0 rounded-full"
                        style={{
                          width: 100 * magnitude(unit.killValue, maxValue, scale) + '%',
                          background: ink(unit.team),
                        }}
                      />
                    </span>
                  </span>
                  <ChevronRight className="size-4 text-muted-foreground @max-[42rem]/replay:hidden" />
                </button>
              );
            })}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-1 px-3 py-2 text-xs text-muted-foreground">
            <Button size="sm" variant="ghost" onClick={() => setExpanded((v) => !v)}>
              {t(expanded ? 'timeline.collapse' : 'timeline.expand')}
            </Button>
            {!full && <span>{t('timeline.intervalNote')}</span>}
            {result.length > pageSize && (
              <Pagination
                page={current}
                pageSize={pageSize}
                total={result.length}
                label={t('timeline.lifetimes')}
                onPageChange={(value) => {
                  position.current = { key, selected, page: value, scroll: 0 };
                  setPage(value);
                }}
              />
            )}
          </div>
        </Card>
      )}
    </div>
  );
}
