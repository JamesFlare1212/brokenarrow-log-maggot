import { useRef, useState } from 'react';
import {
  RefreshCw,
  ChevronDown,
  Users,
  Swords,
  ChartNoAxesColumn,
  Globe,
  History,
} from 'lucide-react';
import { errorMessage } from '@ba/shared';
import { controlShapeClasses } from '@/lib/surfaces';
import { cn } from '@/lib/utils';
import { Button } from './ui/button';
import { Badge } from './ui/badge';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
  PopoverHeader,
  PopoverTitle,
  PopoverDescription,
} from './ui/popover';
import {
  affectsHealth,
  resourceUnavailable,
  healthGroups,
  type ApiHealth,
  type ApiHealthCheck,
  type HealthEndpoint,
} from '@ba/contracts';
import { useI18n } from '../hooks/useI18n';

export const serviceHealthLabel = {
  ok: 'serviceConnected',
  partial: 'servicePartial',
  down: 'serviceDown',
  unknown: 'unknown',
} satisfies Record<ApiHealth['state'], string>;

type HealthCheck = ApiHealth['checks'][number] & { unchecked?: boolean };

function reason(check: HealthCheck, recorded: boolean) {
  if (check.unchecked) return recorded ? 'healthNotRecorded' : 'healthEndpointNotChecked';
  if (check.ok) return recorded ? 'healthCaptured' : 'healthSuccess';
  if (resourceUnavailable(check)) return 'healthResourceUnavailable';
  if (check.failure && check.failure !== 'http') return 'healthFailure_' + check.failure;
  if (check.status === null) return 'healthFailure_network';
  return (
    {
      401: 'healthHttp401',
      403: 'healthHttp403',
      404: 'healthHttp404',
      429: 'healthHttp429',
    }[check.status] ?? 'healthHttpError'
  );
}

function Diagnostic({ check, recorded }: { check: ApiHealthCheck; recorded: boolean }) {
  const { t } = useI18n();
  return (
    <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-2 text-xs text-muted-foreground">
      <code className="min-w-0 wrap-anywhere">
        {check.head && 'HEAD '}
        {check.path}
      </code>
      {!recorded && (
        <span className="shrink-0 tabular-nums">
          {check.status === null ? t('healthNoHttpResponse') : 'HTTP ' + check.status}
          {' · '}
          {check.ms} ms
        </span>
      )}
      {recorded && check.status !== null && <span>HTTP {check.status}</span>}
      {check.rayId && <span className="w-full wrap-anywhere">Ray ID: {check.rayId}</span>}
    </div>
  );
}

function Endpoint({ check, recorded }: { check: HealthCheck; recorded: boolean }) {
  const { t } = useI18n();
  const tone =
    check.unchecked || (recorded && check.ok)
      ? 'text-muted-foreground'
      : check.ok
        ? 'text-success'
        : check.fallback?.ok || !affectsHealth(check)
          ? 'text-warning'
          : 'text-destructive';
  return (
    <li className="grid min-w-0 gap-0.5 py-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
        <span className="font-medium">
          {t(check.endpoint ? 'health.name.' + check.endpoint : 'healthEndpoint')}
        </span>
        <span className="flex flex-wrap gap-x-2 text-xs">
          <span className={tone}>{t(reason(check, recorded))}</span>
          {check.fallback && (
            <span className={check.fallback.ok ? 'text-success' : 'text-destructive'}>
              {t(check.fallback.ok ? 'healthFallbackSuccess' : 'healthFallbackFailed')}
            </span>
          )}
        </span>
      </div>
      {check.unchecked ? (
        <code className="text-xs wrap-anywhere text-muted-foreground">{check.path}</code>
      ) : (
        <Diagnostic check={check} recorded={recorded} />
      )}
      {check.fallback && <Diagnostic check={check.fallback} recorded={recorded} />}
    </li>
  );
}

const icons = {
  players: Users,
  matches: Swords,
  stats: ChartNoAxesColumn,
  batrace: Globe,
  compatibility: History,
};
type Group = keyof typeof healthGroups;

function rows(health: ApiHealth, group: Group): HealthCheck[] {
  return Object.entries(healthGroups[group]).map(([key, path]) => {
    const endpoint = key as HealthEndpoint;
    const hit = health.checks.find((check) =>
      check.endpoint ? check.endpoint === endpoint : check.path.split('?')[0] === path,
    );
    return hit
      ? { ...hit, endpoint }
      : { endpoint, path, ok: false, status: null, ms: 0, unchecked: true };
  });
}

export function HealthCheckList({ health }: { health: ApiHealth }) {
  const { t } = useI18n();
  const recorded = !!health.recorded;
  return (
    <div className="health-checks min-h-0 divide-y divide-border overflow-y-auto overscroll-contain border-y text-sm">
      {(Object.keys(healthGroups) as Group[]).map((group) => {
        const Icon = icons[group];
        const checks = rows(health, group);
        const measured = checks.filter((c) => !c.unchecked);
        const failures = measured.filter((c) => !c.ok && affectsHealth(c));
        const errors = failures.length;
        const limited = measured.filter((c) => !c.ok && !affectsHealth(c)).length;
        const status = errors
          ? 'healthIssues'
          : limited
            ? 'healthLimited'
            : recorded
              ? 'healthRecordedCount'
              : 'healthAvailableCount';
        return (
          <details key={group} className="group/health" data-service={group}>
            <summary
              className={cn(
                controlShapeClasses,
                'flex cursor-pointer list-none items-center gap-2 px-1.5 py-2.5 text-foreground select-none hover:text-primary focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring focus-visible:outline-none',
              )}
            >
              <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              <span className="flex min-w-0 flex-1 flex-col gap-0.5 font-medium">
                {t('health.group.' + group)}
                {failures.length === 1 && !recorded && (
                  <span className="text-xs font-normal text-muted-foreground group-open/health:hidden">
                    {t('health.name.' + failures[0]!.endpoint) +
                      ' · ' +
                      t(reason(failures[0]!, false))}
                  </span>
                )}
              </span>
              <span
                className={cn(
                  'shrink-0 text-xs tabular-nums',
                  errors && !recorded
                    ? 'text-destructive'
                    : limited
                      ? 'text-warning'
                      : measured.length && !recorded
                        ? 'text-success'
                        : 'text-muted-foreground',
                )}
              >
                {measured.length
                  ? t(status, { count: errors || limited || measured.length, total: checks.length })
                  : t('healthEndpointCount', { count: checks.length })}
              </span>
              <ChevronDown
                aria-hidden
                className="size-4 shrink-0 text-muted-foreground transition-transform group-open/health:rotate-180"
              />
            </summary>
            {group === 'compatibility' && (
              <p className="pb-1 text-xs text-muted-foreground">{t('healthCompatibilityHint')}</p>
            )}
            <ul className="divide-y divide-border pb-1">
              {[...failures, ...checks.filter((c) => !failures.includes(c))].map((check) => (
                <Endpoint key={check.endpoint} check={check} recorded={recorded} />
              ))}
            </ul>
          </details>
        );
      })}
    </div>
  );
}

export function ApiStatus({
  health,
  onCheck,
}: {
  health: ApiHealth;
  onCheck?: () => Promise<ApiHealth>;
}) {
  const { t, locale } = useI18n();
  const running = useRef(false);
  const [pending, setPending] = useState(false),
    [error, setError] = useState<string | null>(null),
    [result, setResult] = useState<ApiHealth | null>(null);
  const current = result && result.at > health.at ? result : health;
  const check = async () => {
    if (!onCheck || running.current) return;
    running.current = true;
    setPending(true);
    setError(null);
    try {
      setResult(await onCheck());
    } catch (value) {
      setError(errorMessage(value));
    } finally {
      running.current = false;
      setPending(false);
    }
  };
  const label = t(current.recorded ? 'healthRecorded' : serviceHealthLabel[current.state]);
  return (
    <Popover>
      <Button render={<PopoverTrigger />} variant="ghost" aria-label={`API · ${label}`}>
        API
        <Badge
          variant={
            current.state === 'ok'
              ? 'success'
              : current.state === 'down'
                ? 'destructive'
                : current.state === 'partial'
                  ? 'warning'
                  : 'secondary'
          }
        >
          {label}
        </Badge>
      </Button>
      <PopoverContent
        align="end"
        className="max-h-[min(80svh,var(--available-height,80svh))] w-[26rem] max-w-[calc(100vw-2rem)] overflow-hidden [&>button]:shrink-0"
      >
        <PopoverHeader>
          <PopoverTitle>{t('health')}</PopoverTitle>
          <PopoverDescription>
            {current.recorded
              ? current.at
                ? t('healthRecordedAt', { date: new Date(current.at).toLocaleDateString(locale) })
                : t('healthRecordedHint')
              : current.at
                ? t('healthCheckedAt', { time: new Date(current.at).toLocaleString(locale) })
                : t('healthNotChecked')}
          </PopoverDescription>
        </PopoverHeader>
        <HealthCheckList health={current} />
        {!current.recorded && (
          <p className="text-xs leading-relaxed text-muted-foreground">{t('healthRefreshHint')}</p>
        )}
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
        {onCheck && (
          <Button
            variant="outline"
            disabled={pending}
            aria-busy={pending}
            aria-label={t('health')}
            onClick={() => void check()}
          >
            <RefreshCw
              data-icon="inline-start"
              className={pending ? 'animate-spin' : undefined}
              aria-hidden="true"
            />
            {t(pending ? 'loading' : current.recorded ? 'healthReload' : 'healthCheck')}
          </Button>
        )}
      </PopoverContent>
    </Popover>
  );
}
