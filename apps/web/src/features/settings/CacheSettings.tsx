import { useEffect, useRef, useState } from 'react';
import {
  RefreshCw as faArrowsRotate,
  BrushCleaning as faBroom,
  Trash2 as faTrashCan,
} from 'lucide-react';
import type { CacheClearMode, CacheStats } from '@ba/contracts';
import { errorMessage, formatSize } from '@ba/shared';
import { useApp } from '../../app/state';
import { useConfirmation } from '../../components/Confirmation';
import { Icon } from '../../components/Icon';
import { Button, Notice } from '../../components/ui';
import { LoadingStatus } from '../../components/LoadingState';
import { Skeleton } from '@/components/ui/skeleton';
import { useI18n } from '../../hooks/useI18n';
import { useRequest } from '../../hooks/useRequest';
import { SettingsSection } from './SettingsSection';
export function CacheSettings() {
  const { api } = useApp(),
    { t, locale } = useI18n(),
    confirm = useConfirmation(),
    request = useRequest<CacheStats>();
  const [clearing, setClearing] = useState<CacheClearMode | null>(null),
    [error, setError] = useState<string | null>(null),
    [removed, setRemoved] = useState<number | null>(null);
  const running = useRef(false);
  const load = request.load;
  useEffect(() => {
    void load(() => api.invoke('cache.stats', null));
  }, [api, load]);

  const clear = async (mode: CacheClearMode) => {
    if (running.current) return;
    running.current = true;
    try {
      if (
        mode === 'all' &&
        !(await confirm({
          title: t('cacheClearAll'),
          description: t('cacheClearConfirm'),
          detail: t('cachePreserved'),
          confirmLabel: t('cacheClearAll'),
        }))
      )
        return;
      setClearing(mode);
      setError(null);
      setRemoved(null);
      const result = await api.invoke('cache.clear', { mode });
      request.setData(result.stats);
      setRemoved(result.removed);
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      running.current = false;
      setClearing(null);
    }
  };
  const stats = request.data,
    entries = stats ? stats.api.entries + stats.snapshots.entries : 0,
    expired = stats ? stats.api.expired + stats.snapshots.expired : 0,
    busy = request.pending || clearing !== null;
  const count = (value: number) => value.toLocaleString(locale);
  const loading = !stats && (request.pending || !request.error);

  const metrics = [
    ['cacheEntries', stats && count(entries)],
    ['cacheExpired', stats && count(expired)],
    ['cacheDataSize', stats && formatSize(stats.api.bytes + stats.snapshots.bytes)],
  ] as const;
  return (
    <>
      <SettingsSection
        id="cache-usage-heading"
        title={t('cacheUsage')}
        actions={
          <Button
            size="sm"
            disabled={busy}
            aria-busy={request.pending}
            onClick={() => {
              setError(null);
              setRemoved(null);
              void load(() => api.invoke('cache.stats', null), true);
            }}
          >
            <Icon icon={faArrowsRotate} size={14} spin={request.pending} aria-hidden="true" />
            {t('refresh')}
          </Button>
        }
      >
        {loading && <LoadingStatus />}
        {request.error && <Notice error>{request.error}</Notice>}
        <dl className="stats grid grid-cols-3 divide-x divide-foreground/8 py-4 @max-[28rem]/settings:grid-cols-1 @max-[28rem]/settings:gap-2 @max-[28rem]/settings:divide-x-0">
          {metrics.map(([label, value]) => (
            <div
              key={label}
              className="flex min-w-0 flex-col gap-1 px-(--card-text-inset) @max-[28rem]/settings:flex-row @max-[28rem]/settings:items-center @max-[28rem]/settings:justify-between"
            >
              <dt className="text-[0.8125rem] text-muted-foreground">{t(label)}</dt>
              <dd
                aria-busy={loading}
                className="text-xl font-semibold tabular-nums @max-[28rem]/settings:text-base"
              >
                {loading ? <Skeleton className="h-lh w-20" /> : (value ?? '—')}
              </dd>
            </div>
          ))}
        </dl>
        {(['api', 'snapshots'] as const).map((category) => (
          <div
            key={category}
            className="cache-category flex flex-wrap items-center justify-between gap-2 px-(--card-text-inset) py-3.5"
            role="group"
            aria-labelledby={'cache-' + category + '-heading'}
          >
            <div className="flex flex-col gap-1">
              <h4 id={'cache-' + category + '-heading'} className="font-medium">
                {t('cacheCategory.' + category)}
              </h4>
              <p className="text-[0.8125rem] text-muted-foreground">
                {t('cacheCategoryHint.' + category)}
              </p>
            </div>
            <div className="flex flex-col gap-1 text-right @max-[26rem]/settings:w-full @max-[26rem]/settings:flex-row-reverse @max-[26rem]/settings:justify-between">
              <span className="self-end font-medium tabular-nums">
                {loading ? (
                  <Skeleton className="h-5 w-16" />
                ) : stats ? (
                  formatSize(stats[category].bytes)
                ) : (
                  '—'
                )}
              </span>
              <dl className="cache-category-counts flex flex-wrap gap-x-4 gap-y-1 text-xs">
                {(['entries', 'expired'] as const).map((metric) => (
                  <div className="flex min-h-4.5 items-center gap-1.5" key={metric}>
                    <dt className="text-muted-foreground">
                      {t(metric === 'entries' ? 'cacheEntriesShort' : 'cacheExpiredShort')}
                    </dt>
                    <dd className="font-medium tabular-nums">
                      {loading ? (
                        <Skeleton className="h-4 w-10" aria-hidden="true" />
                      ) : stats ? (
                        count(stats[category][metric])
                      ) : (
                        '—'
                      )}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>
        ))}
        <p className="px-(--card-text-inset) py-3 text-[0.8125rem] text-muted-foreground">
          {t('cacheSizeHint')}
        </p>
      </SettingsSection>
      <SettingsSection id="cache-cleanup-heading" title={t('cacheCleanup')}>
        <div className="flex flex-col gap-4 p-(--card-control-inset) @min-[38rem]/settings:flex-row @min-[38rem]/settings:items-center">
          <p className="flex-1 text-[0.8125rem] leading-5 text-muted-foreground">
            {t('cacheCleanupHint')} {t('cachePreservedShort')}
          </p>
          <div className="flex flex-wrap gap-2 [&_button]:grow">
            <Button
              disabled={busy || !stats || expired === 0}
              aria-busy={clearing === 'expired'}
              onClick={() => void clear('expired')}
            >
              <Icon icon={faBroom} size={14} aria-hidden="true" />
              {t(clearing === 'expired' ? 'cacheClearing' : 'cacheClearExpired')}
            </Button>
            <Button
              variant="destructive"
              disabled={busy || !stats || entries === 0}
              aria-busy={clearing === 'all'}
              onClick={() => void clear('all')}
            >
              <Icon icon={faTrashCan} size={14} aria-hidden="true" />
              {t(clearing === 'all' ? 'cacheClearing' : 'cacheClearAll')}
            </Button>
          </div>
        </div>
        {error && <Notice error>{error}</Notice>}
        {removed !== null && (
          <p className="px-(--card-text-inset) py-3" role="status">
            {t('cacheCleared', { count: count(removed) })}
          </p>
        )}
      </SettingsSection>
    </>
  );
}
