import { ExternalLink as faArrowUpRightFromSquare } from 'lucide-react';
import { Icon } from '../../components/Icon';
import { BrandLogo } from '../../components/BrandLogo';
import { BATRACE_ORIGIN } from '@ba/contracts';
import { useApp } from '../../app/state';
import { useI18n } from '../../hooks/useI18n';
import { Button, Notice } from '../../components/ui';
import { UpdatePanel } from './UpdatePanel';
import { detailShapeClasses } from '@/lib/surfaces';
import { cn } from '@/lib/utils';
import { SettingsSection } from './SettingsSection';
export function AboutSettings() {
  const { api, access, state, notify } = useApp(),
    { t } = useI18n();
  return (
    <div
      role="region"
      aria-label={t('about')}
      className="@container/about-settings flex flex-col gap-6"
    >
      <SettingsSection id="settings-update" title={t('appUpdates')}>
        <div className="p-(--card-control-inset)">
          <UpdatePanel />
        </div>
      </SettingsSection>
      <SettingsSection id="settings-links" title={t('projectLinks')}>
        <div className="flex min-w-0 flex-col gap-3 p-(--card-control-inset) @min-[32rem]/about-settings:flex-row @min-[32rem]/about-settings:items-center">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <span className={cn(detailShapeClasses, 'shrink-0 overflow-hidden')}>
              <BrandLogo size={32} />
            </span>
            <span className="font-medium">{t('brand')}</span>
          </div>
          <div className="settings-about-links grid grid-cols-2 gap-2 @min-[32rem]/about-settings:flex @min-[32rem]/about-settings:shrink-0">
            {[
              ['GitHub', 'https://github.com/JamesFlare1212/brokenarrow-log-maggot'],
              ['BATrace', BATRACE_ORIGIN + '/'],
            ].map(([label, url]) => (
              <Button
                className="w-full @min-[32rem]/about-settings:w-auto"
                key={label}
                disabled={!access.method('external.open')}
                onClick={() =>
                  void api
                    .invoke('external.open', { url: url! })
                    .catch((error) => notify(String(error), true))
                }
              >
                {label}
                <Icon icon={faArrowUpRightFromSquare} data-icon="inline-end" aria-hidden="true" />
              </Button>
            ))}
          </div>
        </div>
      </SettingsSection>
      {state.migration.warnings.length > 0 && (
        <Notice error>
          <strong>{t('migrationWarnings')}</strong>
          <ul>
            {state.migration.warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        </Notice>
      )}
    </div>
  );
}
