import type { PlayerProfile, PlayerReport } from '@ba/contracts';
import { formatMetric } from '@ba/shared';
import { Stats } from '../../components/ui';
import { OfficialStats } from './GameStatistics';
import { PlayerPreferences } from './PlayerPreferences';
import { RatingTrendChart } from './RatingTrendChart';
import { useI18n } from '../../hooks/useI18n';

export function ProfileOverview({
  id,
  profile,
  report,
  previewReport,
  profilePending,
  reportPending,
}: {
  id: string;
  profile: PlayerProfile | null;
  report: PlayerReport | null;
  previewReport?: PlayerReport | null;
  profilePending: boolean;
  reportPending: boolean;
}) {
  const { t } = useI18n();
  const info = report ?? profile?.info;
  const metricsPending = !info && (profilePending || reportPending);
  const preferencesPending = reportPending || (!report && profilePending);

  return (
    <div className="profile-overview flex min-w-0 flex-col gap-(--content-gap) @container/profile-overview">
      <Stats
        items={[
          {
            label: 'ELO',
            value: formatMetric(info?.elo ?? profile?.latestElo ?? null, 0),
            pending: metricsPending && profile?.latestElo == null,
          },
          {
            label: t(info?.fallback ? 'winRate' : 'recentWinRate'),
            value: info?.winRate == null ? '—' : `${formatMetric(info.winRate, 0)}%`,
            pending: metricsPending,
          },
          {
            label: t('latestKd'),
            value: formatMetric(info?.kd ?? null),
            pending: metricsPending,
          },
          {
            label: t('latestDmr'),
            value: formatMetric(report?.dmr ?? null),
            pending: reportPending,
          },
        ]}
      />
      <OfficialStats
        report={report ?? previewReport ?? null}
        preview={!report && !!previewReport}
        pending={reportPending && !report && !previewReport}
      />
      <RatingTrendChart report={report} pending={reportPending} />
      <PlayerPreferences id={id} profile={profile} report={report} pending={preferencesPending} />
    </div>
  );
}
