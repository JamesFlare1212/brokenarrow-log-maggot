import type { ReactNode } from 'react';
import { Switch } from '@/components/ui/switch';
import { Field, FieldContent, FieldDescription, FieldLabel } from '@/components/ui/field';
import { Card, cardControlInsets } from '@/components/ui/card';
import { useApp } from '@/app/state';
import { useI18n } from '@/hooks/useI18n';
import { cn } from '@/lib/utils';

export function SettingsSection({
  id,
  title,
  children,
  actions,
}: {
  id: string;
  title: string;
  children: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <section className="flex min-w-0 flex-col gap-2.5" aria-labelledby={id}>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-(--panel-control-inset)">
        <h3 tabIndex={-1} id={id} className="text-base font-semibold leading-snug">
          {title}
        </h3>
        {actions}
      </div>
      <Card className={cn(cardControlInsets, 'gap-0 divide-y divide-foreground/8 py-0')}>
        {children}
      </Card>
    </section>
  );
}

export function SettingRow({
  id,
  label,
  hint,
  children,
  stack,
}: {
  id: string;
  label: string;
  hint: ReactNode;
  children: ReactNode;
  stack?: boolean;
}) {
  return (
    <Field
      orientation="horizontal"
      className={cn(
        'min-w-0 gap-5 px-(--card-text-inset) py-3.5 has-[>[data-slot=field-content]]:items-center',
        stack &&
          '@max-[26rem]/settings:pb-(--card-control-inset) @max-[26rem]/settings:flex-col @max-[26rem]/settings:gap-2 @max-[26rem]/settings:has-[>[data-slot=field-content]]:items-stretch',
      )}
    >
      <FieldContent className="min-w-0 gap-1">
        <FieldLabel className="cursor-pointer font-medium" htmlFor={id}>
          {label}
        </FieldLabel>
        <FieldDescription id={id + '-hint'} className="text-[0.8125rem] leading-5 wrap-anywhere">
          {hint}
        </FieldDescription>
      </FieldContent>
      {children}
    </Field>
  );
}

const preferenceLabels = {
  autoQueryCurrentMatch: 'autoQuery',
  banPollEnabled: 'banPolling',
  matchSyncEnabled: 'matchSync',
  multiAccountBond: 'multiAccount',
};

export function PreferenceSwitch({ name }: { name: keyof typeof preferenceLabels }) {
  const { settings, state, access } = useApp();
  const { t } = useI18n();
  const label = preferenceLabels[name];
  const id = 'setting-' + name;
  return (
    <SettingRow id={id} label={t(label)} hint={t(label + 'Hint')}>
      <Switch
        id={id}
        disabled={!access.preference(name)}
        aria-describedby={id + '-hint'}
        checked={(settings.draft ?? state.config)[name]}
        onCheckedChange={(value) => settings.change({ [name]: value })}
      />
    </SettingRow>
  );
}
