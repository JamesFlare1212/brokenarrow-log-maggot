import { inheritedShapeClasses } from '@/lib/surfaces';
import { useLayoutEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { ArrowRight, ChevronDown, CornerDownRight } from 'lucide-react';
import { Badge } from '@/components/ui';
import { cn } from '@/lib/utils';
import { clock, fmt, unitEnd, unitState, type Death, type Unit } from './model';
import { useI18n } from '@/hooks/useI18n';
import {
  LedgerColumns,
  ledgerGridClass,
  ledgerGroupClass,
  lossColumnClass,
  attackerClass,
  targetRowClass,
  targetClass,
} from './LedgerLayout';
import { UnitSilhouette } from './UnitSilhouette';

function balanceColumns(grid: HTMLDivElement) {
  grid.style.removeProperty('--ledger-left');
  grid.style.removeProperty('--ledger-right');
  grid.dataset.measuring = '';
  const style = getComputedStyle(grid);
  const [left, gap, right] = style.gridTemplateColumns.split(' ').map(parseFloat);
  const width = parseFloat(style.width);
  delete grid.dataset.measuring;
  if (!left || !gap || !right) return;

  const half = (width - gap) / 2;
  const needed = Math.max(left, right) - half;
  const spare = half - Math.min(left, right);
  const extra = Math.min(needed, spare, half * 0.2);
  if (extra > 0) {
    grid.style.setProperty(left > right ? '--ledger-left' : '--ledger-right', half + extra + 'px');
  }
}

function useBalancedColumns() {
  const grid = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const node = grid.current;
    if (!node) return;
    const measure = () => balanceColumns(node);
    measure();
    let width = node.clientWidth;
    const resize = new ResizeObserver(() => {
      if (node.clientWidth === width) return;
      width = node.clientWidth;
      measure();
    });
    const content = new MutationObserver(measure);
    resize.observe(node);
    content.observe(node, { childList: true, characterData: true, subtree: true });
    document.fonts?.addEventListener('loadingdone', measure);
    return () => {
      resize.disconnect();
      content.disconnect();
      document.fonts?.removeEventListener('loadingdone', measure);
    };
  }, []);
  return grid;
}

export function groupDeaths(events: Death[], byUnit: boolean) {
  const groups = new Map<string, Death[]>();
  for (const event of events) {
    const group = byUnit && event.killerId ? event.killerId : 'victim:' + event.victimId;
    const rows = groups.get(group);
    if (rows) rows.push(event);
    else groups.set(group, [event]);
  }
  return [...groups.values()];
}

function repeatedLabels(events: Death[]) {
  const first = new Map<string, string>();
  const repeated = new Set<string>();
  function remember(unit: Unit, key: string) {
    const previous = first.get(key);
    if (!previous) first.set(key, unit.id);
    else if (previous !== unit.id) {
      repeated.add(previous);
      repeated.add(unit.id);
    }
  }
  for (const { killer, victim, second } of events) {
    if (killer) remember(killer, `attacker:${killer.playerId}:${killer.unit}`);
    remember(victim, `target:${victim.playerId}:${victim.unit}:${Math.floor(second)}`);
  }
  return repeated;
}

function Identity({
  unit,
  attacker = false,
  showId,
}: {
  unit: Unit;
  attacker?: boolean;
  showId: boolean;
}) {
  return (
    <span
      className={cn(
        'flex min-w-0 items-center gap-2 @[45rem]/ledger:gap-3',
        attacker ? 'text-striker' : 'text-target',
      )}
    >
      <UnitSilhouette unit={unit} />
      <span className="grid min-w-0 grid-cols-1 gap-0.5">
        <strong
          title={unit.unit}
          className="text-sm leading-tight font-semibold wrap-anywhere @[50rem]/ledger:text-base group-data-fit/ledger:text-[0.84375rem] @max-[25rem]/ledger:group-data-fit/ledger:text-[0.8125rem]"
        >
          {unit.unit}
        </strong>
        <span
          className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs leading-tight text-muted-foreground group-data-measuring/columns:[contain:inline-size]"
          title={unit.player + ' · #' + unit.netId}
        >
          <span className="min-w-0 truncate" data-team={unit.team}>
            {unit.player}
          </span>
          <span
            className={showId ? 'shrink-0 font-mono text-[11px]' : 'sr-only'}
            data-testid={showId ? 'kill-id' : undefined}
          >
            #{unit.netId}
          </span>
        </span>
      </span>
    </span>
  );
}

function Price({ unit }: { unit: Unit }) {
  const { t } = useI18n();
  return (
    <span className="shrink-0 text-right text-sm leading-tight font-bold whitespace-nowrap text-unit-price tabular-nums @[50rem]/ledger:text-base">
      {fmt(unit.cost)} <span className="text-xs font-semibold">{t('timeline.pointsUnit')}</span>
    </span>
  );
}

function DeploymentTime({ unit, duration }: { unit: Unit; duration: number }) {
  const { t } = useI18n();
  const end = unitEnd(unit, duration);
  return (
    <span className="mr-auto">
      {clock(unit.spawn)}–{end === null ? '—' : clock(end)} · {t('timeline.' + unitState(unit))}
    </span>
  );
}

function Attacker({
  unit,
  onActivate,
  showId,
}: {
  unit: Unit | null;
  showId: boolean;
  onActivate?: (unit: Unit) => void;
}) {
  const { t } = useI18n();
  const frame = attackerClass;
  if (!unit)
    return (
      <span className={cn(frame, 'text-sm text-muted-foreground')}>
        {t('timeline.unknownAttacker')}
      </span>
    );
  const content = (
    <>
      <Identity unit={unit} attacker showId={showId} />
      <Price unit={unit} />
    </>
  );
  return onActivate ? (
    <button
      className={cn(frame, 'hover:bg-striker/10 focus-visible:outline-ring')}
      data-testid="kill-attacker"
      onClick={() => onActivate(unit)}
    >
      {content}
    </button>
  ) : (
    <div className={frame} data-testid="kill-attacker">
      {content}
    </div>
  );
}

function Target({
  event,
  seek,
  onTarget,
  showId,
}: {
  event: Death;
  showId: boolean;
  seek?: (second: number) => void;
  onTarget: (unit: Unit) => void;
}) {
  const { t } = useI18n();
  const time = clock(event.second);
  return (
    <div
      className={cn(targetRowClass, 'items-stretch text-sm hover:bg-target/[.08]')}
      data-testid={seek ? 'timeline-death-row' : 'kill-target'}
      data-victim={event.victimId}
    >
      <button
        className={targetClass}
        data-testid={seek ? 'timeline-target' : 'kill-detail'}
        onClick={() => onTarget(event.victim)}
      >
        <span className={lossColumnClass}>
          <Price unit={event.victim} />
        </span>
        <span className="grid min-w-0 grid-cols-1 gap-1">
          <Identity unit={event.victim} showId={showId} />
          {event.friendly && <Badge tone="warning">{t('timeline.friendly')}</Badge>}
        </span>
      </button>
      {seek ? (
        <button
          className={cn(
            inheritedShapeClasses,
            'min-w-[calc(var(--radius-content)*2)] shrink-0 pr-2 pl-1 font-mono text-xs text-muted-foreground tabular-nums hover:bg-muted hover:text-foreground hover:underline focus-visible:outline-ring @[45rem]/ledger:px-3',
          )}
          onClick={() => seek(event.second)}
          title={t('timeline.jumpKill', { time })}
          aria-description={[event.killer?.unit, event.victim.unit].filter(Boolean).join(' · ')}
        >
          {time}
        </button>
      ) : (
        <time className="flex shrink-0 items-center pr-2 font-mono text-xs text-muted-foreground tabular-nums">
          {time}
        </time>
      )}
    </div>
  );
}

export function KillLedger({
  events,
  grouped = true,
  fitNames = false,
  seek,
  onTarget,
  onAttacker,
  previewCount,
  deploymentDuration,
}: {
  events: Death[];
  previewCount?: number;
  deploymentDuration?: number;
  grouped?: boolean;
  fitNames?: boolean;
  onAttacker?: (unit: Unit) => void;
  onTarget: (unit: Unit) => void;
  seek?: (second: number) => void;
}) {
  const { t } = useI18n();
  const [limit, setLimit] = useState(previewCount ?? 12);
  const grid = useBalancedColumns();
  const repeated = repeatedLabels(events);
  const groups: Death[][] = [];
  let count = 0;
  for (const group of groupDeaths(events, grouped)) {
    groups.push(group);
    count += group.length;
    if (seek && deploymentDuration === undefined && count >= limit) break;
  }
  return (
    <div
      className="group/ledger @container/ledger min-w-0"
      data-fit={fitNames || undefined}
      data-testid="kill-ledger"
    >
      <div
        ref={grid}
        className={cn(
          ledgerGridClass,
          'group/columns data-measuring:[--ledger-left:max-content] data-measuring:[--ledger-right:max-content]',
        )}
      >
        <LedgerColumns />
        {groups.map((group) => {
          const first = group[0]!;
          const friendly = group.filter((event) => event.friendly).length;
          const gained = group.reduce(
            (total, event) => total + (event.friendly ? 0 : event.victim.cost),
            0,
          );
          return (
            <div
              key={first.victimId}
              data-testid="kill-group"
              data-attacker={first.killerId ?? ''}
              className={ledgerGroupClass}
            >
              <div className="grid min-w-0 gap-1.5">
                <Attacker
                  unit={first.killer}
                  showId={repeated.has(first.killerId ?? '')}
                  onActivate={onAttacker}
                />
                {(group.length > 1 || deploymentDuration !== undefined) && first.killer && (
                  <span
                    data-testid="kill-subtotal"
                    className="flex flex-wrap items-center justify-end gap-x-2 px-2 pb-0.5 text-xs text-muted-foreground tabular-nums group-data-measuring/columns:[contain:inline-size] @[31rem]/ledger:pr-3"
                  >
                    {deploymentDuration !== undefined && (
                      <DeploymentTime unit={first.killer} duration={deploymentDuration} />
                    )}
                    {t('timeline.count', { count: group.length - friendly })}
                    {friendly > 0 && (
                      <span>
                        {t('timeline.friendly')} {friendly}
                      </span>
                    )}
                    <span aria-hidden>·</span>
                    <span>
                      {t('timeline.killValue')}{' '}
                      <strong className="text-foreground">{fmt(gained)}</strong>
                    </span>
                  </span>
                )}
              </div>
              <span className="hidden h-14 items-center justify-center text-muted-foreground @[31rem]/ledger:flex">
                <ArrowRight className="size-3.5" />
              </span>
              <div className="relative grid min-w-0 gap-1 pl-4 @[31rem]/ledger:pl-0">
                <CornerDownRight className="absolute top-5 left-0 size-3.5 text-muted-foreground @[31rem]/ledger:hidden" />
                {group.map((event) => (
                  <Target
                    key={event.victimId}
                    event={event}
                    showId={repeated.has(event.victimId)}
                    seek={seek}
                    onTarget={onTarget}
                  />
                ))}
              </div>
            </div>
          );
        })}
      </div>
      {previewCount && (events.length > count || limit > previewCount) ? (
        <Button
          variant="ghost"
          size="sm"
          className="mt-2 w-full text-muted-foreground"
          onClick={() => setLimit(limit === previewCount ? Infinity : previewCount)}
          aria-expanded={limit > previewCount}
        >
          {limit > previewCount ? t('review.less') : t('review.allKills', { count: events.length })}
          <ChevronDown className={cn(limit > previewCount && 'rotate-180')} />
        </Button>
      ) : (
        events.length > count && (
          <Button
            variant="ghost"
            className="mt-2 w-full text-muted-foreground"
            onClick={() => setLimit(count + 30)}
          >
            <ChevronDown />
            {t('timeline.more', { count: fmt(events.length - count) })}
          </Button>
        )
      )}
    </div>
  );
}
