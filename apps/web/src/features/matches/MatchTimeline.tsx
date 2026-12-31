import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { MatchTimelineResult, Mode } from '@ba/contracts';
import { RefreshCw } from 'lucide-react';
import { useApp } from '@/app/state';
import { useI18n } from '@/hooks/useI18n';
import { useRequest } from '@/hooks/useRequest';
import { Empty, Notice } from '@/components/ui';
import { Button } from '@/components/ui/button';
import type { ReplayTarget } from '../timeline/model';
import { TimelineLoading } from '../timeline/TimelineLoading';
import { LoadingStatus } from '@/components/LoadingState';

const loadView = () => import('../timeline/TimelineView');
const TimelineView = lazy(() => loadView().then((module) => ({ default: module.TimelineView })));

export function timelineScrollContainer(element: HTMLElement): HTMLElement | null {
  let container: HTMLElement | null = element.parentElement;
  while (container && container !== document.body && container !== document.documentElement) {
    if (/(auto|scroll|overlay)/.test(getComputedStyle(container).overflowY)) break;
    container = container.parentElement;
  }
  return container === document.body || container === document.documentElement ? null : container;
}

export function MatchTimeline({
  fid,
  mode,
  duration,
  report,
  refreshVersion = 0,
  initialTarget,
}: {
  fid: string | null;
  mode?: Mode;
  duration?: number | null;
  report?: 'waiting' | 'ready';
  refreshVersion?: number;
  initialTarget?: ReplayTarget;
}) {
  const { api } = useApp();
  const { t } = useI18n();
  const request = useRequest<MatchTimelineResult>();
  const host = useRef<HTMLDivElement>(null);
  const previousRefresh = useRef(refreshVersion);
  const waiting = report === 'waiting';
  const previousWaiting = useRef(waiting);
  const [scrollContainer, setScrollContainer] = useState<HTMLElement | null>(null);
  const supported = !!fid && mode !== 'pve';
  useLayoutEffect(() => {
    if (host.current) setScrollContainer(timelineScrollContainer(host.current));
  }, []);
  useEffect(() => {
    const force = previousRefresh.current !== refreshVersion;
    previousRefresh.current = refreshVersion;
    if (!supported) {
      request.invalidate();
      return;
    }
    void loadView().catch(() => {});
    let current = true;
    void request
      .load(
        () =>
          api.invoke('matches.timeline', {
            fid: fid!,
            force,
            ...(force && { includeStream: true }),
          }),
        force,
      )
      .then((result) => {
        if (current && result?.data?.streamStatus === 'deferred')
          void request.load(
            () => api.invoke('matches.timeline', { fid: fid!, force: false, includeStream: true }),
            true,
          );
      });
    return () => {
      current = false;
    };
  }, [api, fid, supported, refreshVersion, request.load, request.invalidate]);
  const reload = () => {
    if (supported)
      void request.load(
        () => api.invoke('matches.timeline', { fid: fid!, force: true, includeStream: true }),
        !!request.data,
      );
  };
  const result = request.data ?? request.previewData;
  const reason = !fid
    ? 'matchTimelineLocalUnavailable'
    : mode === 'pve' || result?.reason === 'unsupported-mode'
      ? 'matchTimelineUnsupported'
      : result?.reason === 'replay-unavailable'
        ? 'timeline.unavailable'
        : result?.reason === 'invalid-time'
          ? 'matchTimelineInvalidTime'
          : 'matchTimelineMissingData';
  const ready =
    supported &&
    result?.status === 'ready' &&
    !!result.data?.frames.length &&
    !!result.data.points.length;
  useEffect(() => {
    if (previousWaiting.current && report === 'ready' && !ready && supported) {
      if (request.pending) return;
      reload();
    }
    previousWaiting.current = waiting;
  }, [report, ready, supported, request.pending]);
  return (
    <div
      ref={host}
      className="flex min-w-0 flex-col gap-4"
      aria-label={t('matchTimeline')}
      aria-busy={request.pending}
      data-testid="match-timeline"
    >
      {supported && request.error && !waiting && (
        <Notice error>
          <span>
            {t('matchTimelineError')}: {request.error}
          </span>
          <Button variant="outline" onClick={reload} disabled={request.pending}>
            {t('retry')}
          </Button>
        </Notice>
      )}
      {supported && !result && !request.error ? (
        <TimelineLoading duration={duration} />
      ) : !ready && (!supported || !!result || waiting) ? (
        <Empty
          description={t(waiting ? 'matchTimelinePendingHint' : reason)}
          action={
            supported && result?.reason !== 'unsupported-mode' ? (
              <Button variant="outline" onClick={reload} disabled={request.pending}>
                <RefreshCw data-icon="inline-start" />
                {t('refresh')}
              </Button>
            ) : undefined
          }
        >
          {t(waiting ? 'matchTimelinePending' : 'matchTimelineUnavailable')}
        </Empty>
      ) : null}
      {ready && result?.data && (
        <>
          {request.pending && result.data.streamStatus !== 'deferred' && <LoadingStatus />}
          {result.source === 'stale' && <Notice>{t('matchTimelineCached')}</Notice>}
          <Suspense fallback={<TimelineLoading duration={duration} />}>
            <TimelineView
              key={fid}
              onRetry={reload}
              pending={request.pending}
              data={result.data}
              initialTarget={initialTarget}
              scrollContainer={scrollContainer}
            />
          </Suspense>
        </>
      )}
    </div>
  );
}
