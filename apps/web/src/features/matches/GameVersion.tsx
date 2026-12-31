import { gameDataMatch } from '@ba/shared';
import { TooltipBadge } from '@/components/Tooltip';
import { useI18n } from '@/hooks/useI18n';

export function GameVersion({ version }: { version: string }) {
  const { t } = useI18n();
  const source = gameDataMatch(version);
  if (source && !source.fallback)
    return (
      <span title={t('matchGameVersion')} className="tabular-nums">
        v{version}
      </span>
    );
  return (
    <TooltipBadge
      variant="warning"
      aria-label={`${t('matchGameVersion')} v${version}`}
      className="cursor-help px-1.5 align-middle tabular-nums"
      tooltip={
        <>
          <strong>
            {t('matchGameVersion')} v{version}
          </strong>
          <span className="leading-relaxed text-muted-foreground">
            {source
              ? t('matchDataFallback', { version: source.version })
              : t('matchDataUnavailable')}
          </span>
        </>
      }
    >
      v{version}
    </TooltipBadge>
  );
}
