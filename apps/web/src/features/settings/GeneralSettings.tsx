import { ChevronDown } from 'lucide-react';
import { useApp } from '@/app/state';
import { useI18n } from '@/hooks/useI18n';
import { Button } from '@/components/ui';
import { Switch } from '@/components/ui/switch';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { PreferenceSwitch, SettingRow, SettingsSection } from './SettingsSection';

const languages = [
  { value: 'zh' as const, label: '中文' },
  { value: 'en' as const, label: 'English' },
];

export function GeneralSettings({
  privacyOpen,
  onPrivacyChange,
}: {
  privacyOpen: boolean;
  onPrivacyChange: (value: boolean) => void;
}) {
  const { settings, state } = useApp();
  const { t } = useI18n();
  const draft = settings.draft ?? state.config;
  return (
    <>
      <SettingsSection id="settings-interface" title={t('settingsInterface')}>
        <SettingRow id="settings-language" label={t('language')} hint={t('languageHint')} stack>
          <Select
            items={languages}
            value={draft.lang}
            onValueChange={(value) => value && settings.change({ lang: value })}
          >
            <SelectTrigger
              id="settings-language"
              aria-describedby="settings-language-hint"
              className="w-44 @max-[26rem]/settings:w-full"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {languages.map(({ value, label }) => (
                  <SelectItem key={value} value={value}>
                    {label}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </SettingRow>
      </SettingsSection>
      <SettingsSection id="settings-automation" title={t('settingsSync')}>
        <PreferenceSwitch name="autoQueryCurrentMatch" />
        <PreferenceSwitch name="matchSyncEnabled" />
        <PreferenceSwitch name="banPollEnabled" />
      </SettingsSection>
      <SettingsSection id="analytics-heading" title={t('analytics')}>
        <SettingRow
          id="setting-analyticsEnabled"
          label={t('analyticsEnabledShort')}
          hint={
            <>
              <span id="analytics-description">{t('analyticsSummary')}</span>{' '}
              <span id="analytics-privacy">{t('analyticsPrivacySummary')}</span>
            </>
          }
        >
          <Switch
            id="setting-analyticsEnabled"
            aria-label={t('analyticsEnabledShort') + ' · ' + t('analyticsEnabled')}
            aria-describedby="analytics-description analytics-privacy"
            checked={draft.analyticsEnabled}
            onCheckedChange={(value) =>
              settings.change({ analyticsEnabled: value, analyticsChoiceSaved: true })
            }
          />
        </SettingRow>
        <Collapsible
          open={privacyOpen}
          onOpenChange={onPrivacyChange}
          className="group/privacy-details"
        >
          <CollapsibleTrigger
            id="analytics-details"
            render={
              <Button
                variant="ghost"
                data-joined="flush"
                className="h-auto w-full justify-between border-0 px-(--card-text-inset) py-3 focus-visible:ring-inset text-[0.8125rem] text-muted-foreground"
              />
            }
          >
            {t('analyticsDetails')}
            <ChevronDown
              aria-hidden="true"
              className="transition-transform group-data-open/privacy-details:rotate-180 motion-reduce:transition-none"
            />
          </CollapsibleTrigger>
          <CollapsibleContent className="flex flex-col gap-3 px-(--card-text-inset) pb-(--card-control-inset) text-[0.8125rem] leading-relaxed text-muted-foreground wrap-anywhere">
            <p>{t('analyticsDescription')}</p>
            <p>{t('analyticsPrivacy')}</p>
          </CollapsibleContent>
        </Collapsible>
      </SettingsSection>
    </>
  );
}
