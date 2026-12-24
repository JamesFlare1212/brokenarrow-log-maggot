import { useTeamColors } from '@/lib/team-colors';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, ArrowUpDown, ChevronRight, CornerUpLeft, Crosshair, X } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Pagination } from '@/components/Pagination';
import { Button } from '@/components/ui/button';
import { chartMarkShapeClasses } from '@/lib/surfaces';
import { cn } from '@/lib/utils';
import { magnitude } from './scales';
import {
  byValue,
  clamp,
  clock,
  fmt,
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

function LifeBand({
  unit,
  range,
  width,
  magnify = false,
}: {
  unit: Unit;
  range: TimeRange;
  width: number;
  magnify?: boolean;
}) {
  const { teamText } = useTeamColors();
  const { index, t, data } = useTimeline();
  const end = unitEnd(unit, data.duration);
  const from = clamp(unit.spawn, range.start, range.end);
  const span = range.end - range.start;
  const kills = (index.kills.get(unit.id) ?? []).filter((e) => within(range, e.second));
  const last = kills.at(-1)?.second;
  const start = Math.min(from, kills[0]?.second ?? from);
  const action = Math.max(end ?? from, last ?? from) - start;
  const fraction = span > 0 ? action / span : 0;
  const target = Math.min(1 / 6, 64 / width);
  const detail = magnify && end !== null && fraction > 0 && fraction < target;
  const zoom = detail ? (target - fraction) / (1 - fraction) : 0;
  const position = (s: number) => {
    const progress = span > 0 ? clamp((s - range.start) / span, 0, 1) : 0;
    if (!detail) return progress * 100;
    const local = clamp((s - start) / action, 0, 1);
    return (progress + (local - progress) * zoom) * 100;
  };
  const left = position(from),
    right = end === null ? left : position(end);
  const groups: Array<typeof kills> = [];
  for (const kill of kills) {
    const group = groups.at(-1);
    const first = group?.[0];
    const crossesExit = detail && first && end !== null && first.second <= end && kill.second > end;
    if (
      first &&
      !crossesExit &&
      ((position(kill.second) - position(first.second)) * width) / 100 < (detail ? 18 : 17)
    )
      group.push(kill);
    else groups.push([kill]);
  }
  const state = unitState(unit);
  const Icon = state === 'returned' ? CornerUpLeft : state === 'lost' ? X : ArrowRight;
  return (
    <div className={cn('relative h-7 min-w-0', teamText(unit.team))} data-testid="life-band">
      {detail && end !== null && last !== undefined && last > end && (
        <span
          data-testid="life-after-exit"
          className="absolute top-1/2 border-t border-dashed border-current"
          style={{ left: right + '%', width: position(last) - right + '%' }}
        />
      )}
      {end !== null ? (
        <span
          data-testid="life-span"
          className={cn(chartMarkShapeClasses, 'absolute top-2 h-3 min-w-0.5 bg-current/25')}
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
          data-testid="life-end"
          title={t('timeline.' + state) + ' ' + clock(end)}
          className="absolute top-1/2 flex size-4 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-card ring-1 ring-current/40"
          style={{ left: right + '%' }}
        >
          <Icon className="size-3" strokeWidth={2.5} aria-hidden />
        </span>
      )}
      {groups.map((group) => {
        const first = group[0]!;
        const afterExit = detail && end !== null && first.second > end;
        const x = position(
          afterExit && group === groups.at(-1) ? group.at(-1)!.second : first.second,
        );
        const nearEnd =
          end !== null &&
          end <= range.end &&
          (Math.abs(x - right) * width) / 100 < (detail ? 19 : 14);
        const lane = detail && nearEnd ? (afterExit ? 'below' : 'above') : undefined;
        return (
          <span
            key={first.victimId}
            data-testid="life-hit"
            data-count={group.length}
            data-lane={lane}
            className={cn(
              'absolute -translate-x-1/2 -translate-y-1/2 outline outline-card',
              group.length > 1
                ? 'grid size-4 place-content-center rounded-full bg-current'
                : [chartMarkShapeClasses, 'size-2 rotate-45 bg-current'],
              nearEnd ? 'top-0' : 'top-1/2',
              'data-[lane=above]:-top-1.5 data-[lane=below]:top-[calc(100%+0.375rem)]',
              group.some((k) => k.friendly) && 'bg-destructive',
            )}
            title={group
              .map(
                (kill) =>
                  (afterExit ? t('timeline.afterExit') + ' · ' : '') +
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

export function UnitLifetime({ unit }: { unit: Unit }) {
  const { data, t } = useTimeline();
  const { ref, width } = useWidth(480);
  const end = unitEnd(unit, data.duration);
  const lifetime = end === null ? null : end - unit.spawn;
  return (
    <div
      className="grid gap-1 text-xs tabular-nums text-muted-foreground"
      data-testid="unit-lifetime"
    >
      <div className="flex flex-wrap justify-between gap-x-2 gap-y-1">
        <span>
          {t('timeline.deployed')} {clock(unit.spawn)}
        </span>
        <span>
          {t('timeline.duration')}{' '}
          <b className="font-medium text-foreground">{lifetime === null ? '—' : clock(lifetime)}</b>
        </span>
        <span>
          {t('timeline.' + unitState(unit))} {end === null ? '—' : clock(end)}
        </span>
      </div>
      <div
        className="relative mx-2 has-data-[lane=above]:mt-3 has-data-[lane=below]:mb-3"
        ref={ref}
      >
        <div className="absolute inset-x-0 top-1/2 h-px bg-border" />
        <LifeBand unit={unit} range={{ start: 0, end: data.duration }} width={width} magnify />
      </div>
    </div>
  );
}
const durationOf = (unit: Unit, duration: number) => (unitEnd(unit, duration) ?? -1) - unit.spawn;
function useLifePage(scrollContainer: HTMLElement | null | undefined, hasRows: boolean) {
  const list = useRef<HTMLDivElement>(null);
  const [page, setPage] = useState({ size: 1, height: 0, listHeight: 0 });
  useLayoutEffect(() => {
    const root = list.current;
    const header = root?.firstElementChild;
    const footer = root?.nextElementSibling;
    const card = root?.parentElement;
    if (!root || !header || !footer || !card) return;
    const viewport = scrollContainer ?? document.documentElement;
    const details = root.closest('.match-details');
    const measure = () => {
      const row = header.nextElementSibling;
      const content = row?.firstElementChild;
      if (!row || !content) return;
      const rowHeight =
        content.getBoundingClientRect().height +
        parseFloat(getComputedStyle(row).borderBottomWidth);
      if (!rowHeight || !viewport.clientHeight) return;
      const top =
        header.getBoundingClientRect().bottom -
        (scrollContainer?.getBoundingClientRect().top ?? 0) +
        viewport.scrollTop;
      const inset =
        (details ? parseFloat(getComputedStyle(details).paddingBottom) : 0) +
        parseFloat(getComputedStyle(viewport).paddingBottom) +
        parseFloat(getComputedStyle(card).borderBottomWidth);
      const space = viewport.clientHeight - top - footer.getBoundingClientRect().height - inset;
      const size = Math.max(1, Math.floor(space / rowHeight));
      const height = Math.max(rowHeight, Math.floor(space) / size);
      const listHeight = height * size + header.getBoundingClientRect().height;
      setPage((prev) =>
        prev.size === size && prev.height === height && prev.listHeight === listHeight
          ? prev
          : { size, height, listHeight },
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(header);
    observer.observe(footer);
    for (let el: HTMLElement | null = card; el && el !== viewport; el = el.parentElement) {
      observer.observe(el);
    }
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [scrollContainer, hasRows]);
  return { list, ...page };
}

export function Lifetimes({ scrollContainer }: { scrollContainer?: HTMLElement | null }) {
  const { teamBackground } = useTeamColors();
  const { data, units, range, t, selected, openUnit, full, setSelected } = useTimeline();
  const { prefs, filter, scale } = useTimeline();
  const [sort, setSort] = prefs.lifeSort;
  const [state, setState] = prefs.lifeState;
  const [position, setPosition] = prefs.lifePosition;
  const key = JSON.stringify([range, filter, sort, state]);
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
  const {
    list,
    size: pageSize,
    height: rowHeight,
    listHeight,
  } = useLifePage(scrollContainer, result.length > 0);
  const anchor =
    position.key === key && position.selected === selected
      ? position.index
      : Math.max(0, selectedIndex);
  const current = Math.floor(clamp(anchor, 0, Math.max(0, result.length - 1)) / pageSize) + 1;
  const rows = result.slice((current - 1) * pageSize, current * pageSize);
  useLayoutEffect(() => {
    if (position.key !== key || position.selected !== selected)
      setPosition({ key, selected, index: anchor });
  }, [anchor, key, selected, position, setPosition]);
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
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 @max-[42rem]/replay:gap-y-1 @max-[42rem]/replay:py-2">
            <h3 className="text-base font-semibold">{t('timeline.lifetimes')}</h3>
            <span className="text-xs text-muted-foreground @max-[42rem]/replay:hidden">
              {t('timeline.sort.' + sort)}
            </span>
            <div className="ml-auto flex flex-wrap items-center gap-3 text-xs @max-[42rem]/replay:ml-0 @max-[42rem]/replay:gap-x-2 @max-[42rem]/replay:gap-y-1 text-muted-foreground [&>span]:inline-flex [&>span]:items-center [&>span]:gap-1.5 [&_svg]:size-3.5">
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
          {!full && (
            <p className="px-4 pb-2 text-xs text-muted-foreground">{t('timeline.intervalNote')}</p>
          )}
          <div
            ref={list}
            role="region"
            aria-label={t('timeline.lifetimes')}
            className="overflow-clip"
            style={result.length > pageSize ? { minHeight: listHeight } : undefined}
          >
            <div
              className={cn(
                grid,
                'relative z-10 h-10 @max-[42rem]/replay:h-auto @max-[42rem]/replay:py-1.5 border-y border-border bg-card text-xs font-medium text-muted-foreground',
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
                  className="grid w-full items-center border-b border-border/70 text-left hover:bg-foreground/[.04] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring data-[selected=true]:bg-foreground/[.075] data-[selected=true]:ring-1 data-[selected=true]:ring-inset data-[selected=true]:ring-foreground/25"
                  style={rowHeight ? { height: rowHeight } : undefined}
                  onClick={() => openUnit(unit)}
                >
                  <div className={cn(grid, 'py-2 @max-[42rem]/replay:py-1')}>
                    <UnitName unit={unit} />
                    <div className="relative min-w-0 @max-[42rem]/replay:col-span-full @max-[42rem]/replay:row-start-2">
                      {ticks.map((s) => (
                        <span
                          key={s}
                          className="absolute -inset-y-3 w-px bg-foreground/[.065] @max-[42rem]/replay:-inset-y-1"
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
                          className={cn(
                            'absolute inset-y-0 left-0 rounded-full',
                            teamBackground(unit.team),
                          )}
                          style={{
                            width: 100 * magnitude(unit.killValue, maxValue, scale) + '%',
                          }}
                        />
                      </span>
                    </span>
                    <ChevronRight className="size-4 text-muted-foreground @max-[42rem]/replay:hidden" />
                  </div>
                </button>
              );
            })}
          </div>
          <div className="results-pagination px-3 text-xs text-muted-foreground [&>[data-slot=pagination]]:items-center">
            {result.length > 1 && (
              <Pagination
                showSinglePage
                page={current}
                pageSize={pageSize}
                total={result.length}
                label={t('timeline.lifetimes')}
                onPageChange={(value) =>
                  setPosition({ key, selected, index: (value - 1) * pageSize })
                }
              />
            )}
          </div>
        </Card>
      )}
    </div>
  );
}
