import { controlShapeClasses, contentShapeClasses } from '@/lib/surfaces';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownWideNarrow,
  ChevronRight,
  Crosshair,
  ShieldOff,
  ChartNoAxesGantt,
  ChartScatter,
  MapPin,
  Undo2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Icon as LoadoutIcon, isIconName } from '@ba/unit-icons/dynamic';
import { Badge, Dialog } from '@/components/ui';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import {
  byValue,
  clock,
  fmt,
  intervalUnit,
  roi,
  signed,
  tradeValue,
  showInTrade,
  unitEnd,
  unitState,
  within,
  ink,
  type Unit,
  type TimeRange,
} from './model';
import { Menu, NoResults, ReplayFilters, UnitName, useTimeline } from './presentation';
import { magnitude } from './scales';
import { LifeBand } from './Lifetimes';
import { KillLedger } from './KillLedger';
import { UnitSilhouette } from './UnitSilhouette';
import { useI18n } from '@/hooks/useI18n';

function UnitRecord({
  unit,
  range,
  onFollow,
  compact = false,
}: {
  unit: Unit;
  range: TimeRange;
  onFollow: (unit: Unit) => void;
  compact?: boolean;
}) {
  const { locale } = useI18n();
  const { index, t, data, locate } = useTimeline();
  const all = index.kills.get(unit.id) ?? [];
  const kills = all.filter((e) => within(range, e.second));
  const death = index.losses.get(unit.id);
  const netValue = tradeValue(unit, 'net', range);
  const end = unitEnd(unit, data.duration);
  const duration = end === null ? '—' : clock(end - unit.spawn);
  const whole = range.start === 0 && range.end === data.duration;
  const options = unit.options.map((id) => {
    const entry = data.optionDetails?.[id];
    const choice = entry?.unitId === unit.unitId ? entry : undefined;
    return { id, choice, icon: isIconName(choice?.icon) ? choice.icon : null };
  });
  const showIcons = options.some(({ icon }) => icon);
  return (
    <div className="@container/record flex min-w-0 flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="shrink-0 self-center pr-1 text-striker">
          <UnitSilhouette
            unit={unit}
            className="h-auto w-14 @[22rem]/record:w-[4.5rem] @[32rem]/record:w-24"
          />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-xl leading-tight font-semibold wrap-anywhere">{unit.unit}</h3>
            <Badge tone={unit.death !== null ? 'muted' : unit.refunded ? 'info' : 'success'}>
              {t('timeline.' + unitState(unit))}
            </Badge>
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
            <span className="wrap-anywhere text-foreground">{unit.player}</span>
            <span className="font-mono">#{unit.netId}</span>
          </div>
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-1 @max-[21rem]/record:[&_button]:size-7">
          {(
            [
              ['life', ChartNoAxesGantt],
              ['scatter', ChartScatter],
              ['settlement', Crosshair],
              ['map', MapPin],
            ] as const
          ).map(([view, Icon]) =>
            (view === 'settlement' && !compact) ||
            (view === 'map' && !death?.position) ||
            (view === 'scatter' && !showInTrade(unit, range)) ? null : (
              <Button
                key={view}
                size="icon-sm"
                variant="outline"
                title={t('timeline.view.' + view)}
                aria-label={t('timeline.locate', { view: t('timeline.view.' + view) })}
                onClick={() => locate(unit, view, range)}
              >
                <Icon />
              </Button>
            ),
          )}
        </div>
      </div>
      {!whole && (
        <div className="text-xs text-muted-foreground">
          {t('timeline.rangeValues', { start: clock(range.start), end: clock(range.end) })}
        </div>
      )}
      <dl className="grid grid-cols-4 gap-x-2 gap-y-3 border-y border-border py-3 @max-[21rem]/record:grid-cols-2">
        {(
          [
            ['cost', fmt(unit.cost)],
            ['kills', fmt(unit.kills)],
            ['killValue', fmt(unit.killValue)],
            ['roi', roi(unit)],
          ] as const
        ).map(([key, value]) => (
          <div key={key} className="min-w-0">
            <dt className="text-xs text-muted-foreground">{t('timeline.' + key)}</dt>
            <dd
              className={cn(
                'mt-1 text-xl font-semibold tracking-tight tabular-nums',
                key === 'roi' && unit.killValue > unit.cost && 'text-success',
              )}
            >
              {value}
            </dd>
          </div>
        ))}
      </dl>
      <div
        data-testid="net-equation"
        className={cn(
          controlShapeClasses,
          'flex flex-wrap items-center justify-between gap-x-4 gap-y-1 bg-muted/65 px-3 py-2 text-xs text-muted-foreground',
        )}
      >
        <span>{t('timeline.netRule')}</span>
        <span className="tabular-nums">
          {fmt(unit.killValue)} − {fmt(unit.killValue - netValue)} ={' '}
          <strong
            className={cn(
              'text-sm',
              netValue > 0 ? 'text-success' : netValue < 0 ? 'text-destructive' : 'text-foreground',
            )}
          >
            {signed(netValue)}
          </strong>
        </span>
      </div>
      <div className="grid gap-1">
        <div className="flex justify-between gap-2 text-xs tabular-nums text-muted-foreground">
          <span>
            {t('timeline.deployed')} {clock(unit.spawn)}
          </span>
          <span>
            {t('timeline.duration')} <b className="font-medium text-foreground">{duration}</b>
          </span>
          <span>
            {t('timeline.' + unitState(unit))} {end === null ? '—' : clock(end)}
          </span>
        </div>
        <div className="relative mx-2">
          <div className="absolute inset-x-0 top-1/2 h-px bg-border" />
          <LifeBand unit={unit} range={{ start: 0, end: data.duration }} />
        </div>
        <div className="flex flex-wrap justify-between gap-2 text-xs text-muted-foreground">
          <span>
            {t('timeline.damage')} {fmt(unit.damage)}
          </span>
          {unit.baseName && unit.unit !== unit.baseName && (
            <span className="wrap-anywhere">
              {t('timeline.baseUnit')} · {unit.baseName}
            </span>
          )}
        </div>
      </div>
      {options.length > 0 && (
        <details key={unit.id} className="group/loadout -mt-1 text-xs" data-testid="unit-loadout">
          <summary
            className={cn(
              controlShapeClasses,
              'flex cursor-pointer list-none items-center gap-2 py-1 text-muted-foreground hover:text-foreground focus-visible:outline-ring',
            )}
          >
            <ChevronRight className="size-3.5 shrink-0 group-open/loadout:rotate-90" />
            <span className="shrink-0 font-medium text-foreground">
              {t('timeline.loadout')} · {options.length}
            </span>
            <span className="truncate group-open/loadout:invisible">
              {options.map(({ id, choice }) => choice?.[locale] ?? '#' + id).join(' · ')}
            </span>
          </summary>
          <div className={cn(controlShapeClasses, 'mt-2 divide-y divide-border bg-muted/40 px-3')}>
            {options.map(({ id, choice, icon }, i) => (
              <div key={id + ':' + i} className="flex items-center gap-2.5 py-2.5 tabular-nums">
                {showIcons && (
                  <span className="w-12 shrink-0 text-muted-foreground" aria-hidden>
                    {icon && <LoadoutIcon name={icon} width={48} height={24} />}
                  </span>
                )}
                <span className="grid min-w-0 flex-1 gap-1 wrap-anywhere">
                  <span className="text-muted-foreground">
                    {choice?.[locale === 'zh' ? 'slotZh' : 'slotEn']}{' '}
                    <span className="font-mono">#{id}</span>
                  </span>
                  {choice && <span className="font-medium">{choice[locale]}</span>}
                </span>
                {choice && (
                  <span title={t('timeline.optionCost')} className="shrink-0 text-muted-foreground">
                    {signed(choice.cost)}
                  </span>
                )}
              </div>
            ))}
          </div>
          <p className="mt-1.5 text-[11px] leading-relaxed text-muted-foreground">
            {t('timeline.optionCost')}
          </p>
        </details>
      )}
      <section className="grid gap-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <Crosshair className="size-4" />
          <h4 className="font-semibold">{t('timeline.victims')}</h4>
          <span className="text-xs tabular-nums text-muted-foreground">
            {t('timeline.count', { count: unit.kills })}
            {unit.friendlyKills > 0 && ' · ' + t('timeline.friendly') + ' ' + unit.friendlyKills}
          </span>
        </div>
        {kills.length > 0 && <KillLedger events={kills} onTarget={onFollow} />}
        {!kills.length && (
          <div className="py-3 text-sm text-muted-foreground">{t('timeline.noKills')}</div>
        )}
      </section>
      {death && (
        <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
          <ShieldOff className="size-4" />
          <span className="text-sm font-medium">{t('timeline.killedBy')}</span>
          <time className="font-mono text-xs text-muted-foreground">{clock(death.second)}</time>
          {death.friendly && <Badge tone="warning">{t('timeline.friendly')}</Badge>}
          {death.killer ? (
            <button
              className={cn(
                controlShapeClasses,
                'ml-auto flex min-w-0 items-center gap-2 hover:underline focus-visible:outline-ring',
              )}
              onClick={() => onFollow(death.killer!)}
            >
              <UnitName unit={death.killer} showTeam={false} />
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
            </button>
          ) : (
            <span className="ml-auto text-muted-foreground">{t('unknown')}</span>
          )}
        </div>
      )}
    </div>
  );
}

export function UnitDialog() {
  const {
    index,
    inspect,
    setInspect,
    data,
    t,
    range: globalRange,
    inspectRange,
    prefs,
  } = useTimeline();
  const range = inspectRange ?? globalRange;
  const full = range.start === 0 && range.end === data.duration;
  const [stack, setStack] = useState<string[]>([]);
  const [whole, setWhole] = useState(false);
  const unit = inspect ? index.units.get(inspect) : null;
  useEffect(() => {
    if (!unit) {
      setStack([]);
      setWhole(false);
    }
  }, [unit]);
  if (!unit) return null;
  const focus = whole || full ? unit : intervalUnit(unit, range, index.kills.get(unit.id) ?? []);
  return (
    <Dialog
      open
      title={t('timeline.unitDetail')}
      onClose={() => setInspect(null)}
      onBack={
        stack.length
          ? () => {
              setInspect(stack.at(-1)!);
              setStack((s) => s.slice(0, -1));
            }
          : prefs.zeroGroup[0]
            ? () => setInspect(null)
            : undefined
      }
      className="sm:max-w-xl"
    >
      <div className="p-4 text-sm" key={unit.id}>
        {!full && (
          <div className="mb-4 flex gap-1" role="group" aria-label={t('timeline.timeWindow')}>
            <Button
              aria-pressed={!whole}
              size="sm"
              variant={whole ? 'outline' : 'secondary'}
              onClick={() => setWhole(false)}
            >
              {clock(range.start)}–{clock(range.end)}
            </Button>
            <Button
              aria-pressed={whole}
              size="sm"
              variant={whole ? 'secondary' : 'outline'}
              onClick={() => setWhole(true)}
            >
              {t('timeline.deployment')}
            </Button>
          </div>
        )}
        <UnitRecord
          unit={focus}
          compact
          range={whole ? { start: 0, end: data.duration } : range}
          onFollow={(target) => {
            setStack((s) => [...s, unit.id]);
            setInspect(target.id);
          }}
        />
      </div>
    </Dialog>
  );
}

export function Settlement() {
  const { units, range, selected, setSelected, t, openUnit, full, clear } = useTimeline();
  const { prefs, filter, scale } = useTimeline();
  const [sort, setSort] = prefs.reportSort;
  const [withKills, setWithKills] = prefs.reportKills;
  const list = useRef<HTMLDivElement>(null);
  const rows = useMemo(
    () =>
      units
        .filter((u) => !withKills || u.kills > 0)
        .sort(
          (a, b) =>
            (sort === 'kills'
              ? b.kills - a.kills
              : sort === 'roi'
                ? (b.cost ? b.killValue / b.cost : 0) - (a.cost ? a.killValue / a.cost : 0)
                : 0) || byValue(a, b),
        ),
    [units, sort, withKills],
  );
  const current = rows.find((u) => u.id === selected) ?? rows[0];
  const position = prefs.reportPosition;
  const key = JSON.stringify([range, filter, sort, withKills]);
  const [size, setSize] = useState(() =>
    position.current.key === key ? position.current.size : 48,
  );
  const mounted = useRef(false);
  const selectedIndex = current ? rows.indexOf(current) : 0;
  const metric = (unit: Unit) =>
    sort === 'roi'
      ? unit.cost
        ? unit.killValue / unit.cost
        : 0
      : sort === 'kills'
        ? unit.kills
        : unit.killValue;
  const max = rows.reduce((m, u) => Math.max(m, metric(u)), 1);
  const second = (unit: Unit) => (sort === 'value' ? unit.kills : unit.killValue);
  const visible = Math.max(size, selectedIndex + 1);
  useLayoutEffect(() => {
    const root = list.current,
      node = root?.querySelector<HTMLElement>('[aria-pressed=true]');
    if (!root || !node) return;
    const restore = position.current.key === key && position.current.selected === selected;
    if (!mounted.current && restore) root.scrollTop = position.current.scroll;
    mounted.current = true;
    position.current = { key, selected, scroll: root.scrollTop, size };
    if (restore) return;
    if (
      node.offsetTop < root.scrollTop ||
      node.offsetTop + node.offsetHeight > root.scrollTop + root.clientHeight
    )
      root.scrollTop = Math.max(0, node.offsetTop - root.clientHeight / 2 + node.offsetHeight / 2);
  }, [current?.id, rows, key, position, selected, size]);
  return (
    <div className="grid min-w-0 gap-3">
      <ReplayFilters
        count={rows.length}
        extra={[
          withKills && t('timeline.hasKills'),
          sort !== 'value' && t('timeline.sort.' + sort),
        ]}
        onClear={() => {
          setWithKills(false);
          setSort('value');
        }}
      >
        <Menu
          value={sort}
          onChange={setSort}
          icon={<ArrowDownWideNarrow />}
          label={t('timeline.sort')}
          items={['value', 'kills', 'roi'].map((k) => [k, t('timeline.sort.' + k)])}
        />
        <Button
          size="sm"
          variant={withKills ? 'secondary' : 'outline'}
          aria-pressed={withKills}
          onClick={() => setWithKills((v) => !v)}
        >
          {t('timeline.hasKills')}
        </Button>
      </ReplayFilters>
      {!full && <p className="text-xs text-muted-foreground">{t('timeline.intervalNote')}</p>}
      {!current ? (
        <NoResults onReset={() => setWithKills(false)} />
      ) : (
        <div className="grid min-w-0 items-start gap-3.5 @[50rem]/replay:grid-cols-[minmax(19rem,40%)_minmax(0,1fr)]">
          <Card size="sm" className="min-w-0 gap-2 pb-1">
            <div className="flex items-center justify-between gap-2 px-4">
              <h3 className="text-base font-semibold">{t('timeline.ranking')}</h3>
              {scale === 'log' && (
                <span className="text-xs text-muted-foreground">{t('timeline.logBars')}</span>
              )}
              <span className="text-xs text-muted-foreground">
                {t(sort === 'value' ? 'timeline.kills' : 'timeline.killValue')} ·{' '}
                {t('timeline.' + (sort === 'value' ? 'killValue' : sort))}
              </span>
            </div>
            <div
              ref={list}
              onScroll={(e) => {
                position.current.scroll = e.currentTarget.scrollTop;
              }}
              className="relative max-h-[min(64vh,44rem)] overflow-y-auto overscroll-contain px-2 pb-1 @max-[50rem]/replay:max-h-56"
              role="region"
              aria-label={t('timeline.ranking')}
              tabIndex={0}
            >
              {rows.slice(0, visible).map((unit, i) => (
                <button
                  key={unit.id}
                  aria-pressed={current.id === unit.id}
                  data-testid="rank-unit"
                  className={cn(
                    contentShapeClasses,
                    'grid w-full grid-cols-[1.5rem_minmax(0,1fr)_3rem_3.7rem] items-center gap-2 px-2.5 py-2.5 text-left hover:bg-foreground/[.04] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring aria-pressed:bg-foreground/[.07] aria-pressed:ring-1 aria-pressed:ring-inset aria-pressed:ring-foreground/25',
                  )}
                  onClick={() => setSelected(unit.id)}
                >
                  <span className="font-mono text-xs text-muted-foreground">{i + 1}</span>
                  <UnitName unit={unit} />
                  <span className="text-right text-xs text-muted-foreground tabular-nums">
                    {fmt(second(unit))}
                  </span>
                  <span
                    className="grid gap-1 text-right font-semibold tabular-nums"
                    data-testid="rank-metric"
                  >
                    {sort === 'roi' ? roi(unit) : fmt(metric(unit))}
                    <span className="relative block h-1 overflow-hidden rounded-full bg-foreground/10">
                      <span
                        className="absolute inset-y-0 left-0 rounded-full"
                        style={{
                          width: 100 * magnitude(metric(unit), max, scale) + '%',
                          background: ink(unit.team),
                        }}
                      />
                    </span>
                  </span>
                </button>
              ))}
              {rows.length > visible && (
                <Button variant="ghost" className="w-full" onClick={() => setSize(visible + 48)}>
                  {t('timeline.more', { count: rows.length - visible })}
                </Button>
              )}
            </div>
          </Card>
          <Card className="min-w-0 px-5 @max-[34rem]/replay:px-3" data-testid="unit-record">
            {selected && current.id !== selected && (
              <Button
                variant="ghost"
                size="sm"
                className="mr-auto"
                onClick={() => {
                  setWithKills(false);
                  clear();
                }}
              >
                <Undo2 />
                {t('timeline.restoreSelected')}
              </Button>
            )}
            <UnitRecord unit={current} range={range} onFollow={openUnit} />
          </Card>
        </div>
      )}
    </div>
  );
}
