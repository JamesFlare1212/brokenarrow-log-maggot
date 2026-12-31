import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import type { Match } from '@ba/contracts';
import { awaitingMatchReport, matchReportWindow } from '@ba/shared';
import { Badge } from '@/components/ui/badge';
import { useI18n } from '@/hooks/useI18n';
import { useApp } from '@/app/state';
import { cn } from '@/lib/utils';

export const ReportPreviewContext = createContext(false);

export function usePendingReports(source: Match[] | Match | null | undefined) {
  const [revision, tick] = useState(0);
  const { ids, next } = useMemo(() => {
    const now = Date.now();
    const ids = new Set<string>();
    let next = Infinity;
    for (const match of Array.isArray(source) ? source : source ? [source] : []) {
      if (!awaitingMatchReport(match, now)) continue;
      ids.add(match.id);
      next = Math.min(next, match.endedAt + matchReportWindow);
    }
    return { ids, next };
  }, [source, revision]);
  useEffect(() => {
    if (!Number.isFinite(next)) return;
    const timeout = setTimeout(() => tick((value) => value + 1), Math.max(0, next - Date.now()));
    return () => clearTimeout(timeout);
  }, [next, revision]);
  return ids;
}

export function PendingReport({
  compact = false,
  responsive = false,
}: {
  compact?: boolean;
  responsive?: boolean;
}) {
  const { t } = useI18n();
  const { state } = useApp();
  const preview = useContext(ReportPreviewContext);
  const auto = preview || state.config.matchSyncEnabled;
  const hint = t(
    preview ? 'devReportRestore' : auto ? 'matchReportRetryHint' : 'matchReportPausedHint',
  );
  return (
    <Badge
      variant="info"
      className="gap-1.5 px-1.5"
      data-testid="pending-report"
      role="status"
      title={hint}
      aria-description={hint}
    >
      <span className="inline-flex h-3 items-center gap-0.5" aria-hidden>
        {['h-1.5 [animation-delay:-360ms]', 'h-2.5 [animation-delay:-180ms]', 'h-1.5'].map(
          (bar, i) => (
            <span
              key={i}
              className={cn(
                'w-0.5 rounded-full bg-current',
                bar,
                auto && 'motion-safe:animate-[pulse_1.35s_ease-in-out_infinite]',
              )}
            />
          ),
        )}
      </span>
      {responsive ? (
        <>
          <span className="@max-[34rem]/match-detail:hidden">{t('matchWaitingReport')}</span>
          <span className="@min-[34rem]/match-detail:hidden">{t('matchPending')}</span>
        </>
      ) : (
        t(compact ? 'matchPending' : 'matchWaitingReport')
      )}
    </Badge>
  );
}
