import type { ReactNode } from 'react';
import { Moon, RotateCcw, Sun } from 'lucide-react';
import { COLOR_SCHEMES, GLASS_OPACITY, THEME_MODES, type PublicConfig } from '@ba/contracts';
import { useI18n } from '../../hooks/useI18n';
import { colorSchemeFor } from '../../hooks/useAppearance';
import { Tooltip, TooltipButton } from '../../components/Tooltip';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from '@/components/ui/field';
import { Slider } from '@/components/ui/slider';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { ThemePreviewCircle } from './ThemePreviewCircle';
import { ThemeWireframe } from './ThemeWireframe';
import { SettingsSection } from './SettingsSection';

export function AppearanceSettings({
  draft,
  change,
}: {
  draft: PublicConfig;
  change: (patch: Partial<PublicConfig>, delay?: number) => void;
}) {
  const { t } = useI18n();
  const lightTheme = colorSchemeFor(draft, 'light');
  const darkTheme = colorSchemeFor(draft, 'dark');
  const resetOpacityLabel = t('glassOpacityReset', { opacity: GLASS_OPACITY.default });
  const pickPair = (color: (typeof COLOR_SCHEMES)[number]) =>
    change({ lightTheme: color, darkTheme: color });
  return (
    <div className="appearance-settings flex flex-col gap-(--content-gap) @container/appearance">
      <section
        className="appearance-section flex min-w-0 flex-col gap-2.5"
        aria-labelledby="settings-mode-heading"
      >
        <h3
          tabIndex={-1}
          className="appearance-section-title px-(--panel-control-inset) text-base font-semibold leading-snug"
          id="settings-mode-heading"
        >
          {t('appearanceThemes')}
        </h3>
        <FieldGroup>
          <Field>
            <ToggleGroup
              deselectable={false}
              value={[draft.themeMode]}
              variant="card"
              className="appearance-modes grid w-full grid-cols-3 gap-(--content-gap) items-stretch"
              aria-labelledby="settings-mode-heading"
              onValueChange={([value]) => {
                if (value) change({ themeMode: value as PublicConfig['themeMode'] });
              }}
            >
              {THEME_MODES.map((mode) => (
                <ToggleGroupItem
                  key={mode}
                  value={mode}
                  className="appearance-mode-option h-auto min-w-0 flex-col items-stretch gap-2"
                >
                  <ThemeWireframe
                    className="appearance-mode-preview h-25 appearance-max-28:h-16"
                    panes={
                      mode === 'system'
                        ? [
                            { clip: 'left', scheme: lightTheme, mode: 'light' },
                            { clip: 'right', scheme: darkTheme, mode: 'dark' },
                          ]
                        : [
                            {
                              scheme: mode === 'light' ? lightTheme : darkTheme,
                              mode,
                            },
                          ]
                    }
                  />
                  <span className="appearance-mode-label block min-h-5 whitespace-normal text-center">
                    {t('themeMode.' + mode)}
                  </span>
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </Field>
        </FieldGroup>
      </section>
      <section
        className="appearance-section flex min-w-0 flex-col gap-3"
        aria-labelledby="appearance-themes-heading"
      >
        <h3
          className="appearance-section-title px-(--panel-control-inset) text-base font-semibold leading-snug"
          id="appearance-themes-heading"
        >
          {t('appearanceColorScheme')}
        </h3>
        <div className="appearance-theme-grid grid transform-gpu grid-cols-3 gap-(--content-gap) @max-[38rem]/appearance:grid-cols-2 @max-[19rem]/appearance:grid-cols-1">
          {COLOR_SCHEMES.map((color) => {
            const label = t('theme.' + color);
            const activeModes = (['light', 'dark'] as const).filter(
              (mode) => colorSchemeFor(draft, mode) === color,
            );
            return (
              <Card
                key={color}
                variant="appearance"
                className="appearance-theme-card relative min-w-0 gap-0 p-0 cursor-pointer"
                data-theme-library-card={color}
                onClick={(event) => {
                  if (!(event.target as HTMLElement).closest('button')) pickPair(color);
                }}
              >
                <CardHeader className="sr-only">
                  <CardTitle>{label}</CardTitle>
                </CardHeader>
                <CardContent className="appearance-theme-content pt-3 px-3 pb-0">
                  <ToggleGroup
                    multiple
                    variant="sphere"
                    className="appearance-theme-swatches min-h-17 justify-center gap-2.5 mx-auto appearance-max-28:gap-1 appearance-max-28:min-h-14"
                    aria-label={t('appearanceThemeVariants', { theme: label })}
                    value={activeModes}
                    onValueChange={(values) => {
                      const mode = values.find(
                        (value) => !activeModes.includes(value as 'light' | 'dark'),
                      );
                      if (mode === 'light' || mode === 'dark')
                        change({ [mode === 'light' ? 'lightTheme' : 'darkTheme']: color });
                    }}
                  >
                    {(['light', 'dark'] as const).map((mode) => {
                      const ModeIcon = mode === 'light' ? Sun : Moon;
                      return (
                        <Tooltip
                          key={mode}
                          content={t('appearanceUseMode', { mode: t('themeMode.' + mode) })}
                        >
                          <ToggleGroupItem
                            value={mode}
                            className="appearance-theme-swatch relative flex-none transition-shadow duration-(--motion-fast) ease-(--ease-out) [&[aria-pressed='true']]:shadow-[inset_0_0_0_2px_var(--ring)] size-[68px] min-w-0 p-1 appearance-max-28:size-14"
                            aria-label={`${label} · ${t('themeMode.' + mode)}`}
                          >
                            <ThemePreviewCircle
                              className="appearance-max-28:size-11"
                              scheme={color}
                              mode={mode}
                            />
                            <span
                              className="appearance-swatch-state absolute right-0.5 bottom-0.5 flex w-5 h-5 items-center justify-center border border-border rounded-full bg-background text-foreground shadow-[0_1px_2px_rgb(0_0_0_/_0.1)] opacity-0 pointer-events-none [.appearance-theme-swatch[aria-pressed='true']>&]:opacity-100 [&>svg]:w-3 [&>svg]:h-3"
                              aria-hidden="true"
                            >
                              <ModeIcon />
                            </span>
                          </ToggleGroupItem>
                        </Tooltip>
                      );
                    })}
                  </ToggleGroup>
                </CardContent>
                <CardFooter
                  variant="plain"
                  className="appearance-theme-footer justify-center gap-2 pt-2 px-2 pb-3"
                >
                  <TooltipButton
                    variant="ghost"
                    className="h-auto min-w-0 justify-start p-0"
                    aria-label={`${label} · ${t('selectPalettePair')}`}
                    aria-pressed={activeModes.length === 2}
                    tooltip={t('selectPalettePair')}
                    onClick={() => pickPair(color)}
                  >
                    {label}
                  </TooltipButton>
                </CardFooter>
              </Card>
            );
          })}
        </div>
      </section>
      <SettingsSection id="appearance-glass-heading" title={t('appearanceGlass')}>
        <div className="p-(--card-control-inset)">
          <FieldGroup>
            <Field
              orientation="horizontal"
              className="appearance-opacity-field has-[>[data-slot=field-content]]:items-center grid grid-cols-[minmax(0,_1fr)_minmax(14rem,_20rem)] items-center gap-6 appearance-max-36:grid-cols-1 appearance-max-36:gap-4"
            >
              <FieldContent className="min-w-0">
                <div className="flex items-center gap-1">
                  <FieldLabel id="glass-opacity-label" htmlFor="glass-opacity">
                    {t('glassOpacity')}
                  </FieldLabel>
                  <TooltipButton
                    variant="ghost"
                    size="icon-xs"
                    aria-label={resetOpacityLabel}
                    tooltip={resetOpacityLabel}
                    disabled={draft.glassOpacity === GLASS_OPACITY.default}
                    onClick={() => change({ glassOpacity: GLASS_OPACITY.default })}
                  >
                    <RotateCcw data-icon="inline-start" aria-hidden="true" />
                  </TooltipButton>
                </div>
                <FieldDescription className="text-[0.8125rem]">
                  {t('glassOpacityHint')}
                </FieldDescription>
              </FieldContent>
              <div className="appearance-opacity-control flex min-w-0 items-center gap-3.5">
                <Badge variant="secondary" className="h-7 min-w-14 tabular-nums" aria-hidden="true">
                  {draft.glassOpacity}%
                </Badge>
                <Slider
                  id="glass-opacity"
                  className="min-h-6"
                  min={GLASS_OPACITY.min}
                  max={GLASS_OPACITY.max}
                  step={GLASS_OPACITY.step}
                  value={draft.glassOpacity}
                  aria-labelledby="glass-opacity-label"
                  format={(value) => `${value}%`}
                  onValueChange={(value) => {
                    change({ glassOpacity: value }, 180);
                  }}
                />
              </div>
            </Field>
          </FieldGroup>
        </div>
      </SettingsSection>
      <ColorChoice
        id="appearance-team-heading"
        title={t('teamColorScheme')}
        value={draft.teamColorScheme}
        onChange={(teamColorScheme) => change({ teamColorScheme })}
        options={(['relative', 'fixed'] as const).map((scheme) => ({
          value: scheme,
          label: t('teamColorScheme.' + scheme),
          description: t('teamColorScheme.' + scheme + 'Hint'),
          preview: (
            <>
              <span className="text-ally">
                {scheme === 'relative' ? t('teamColorScheme.ally') : 'Alpha'}
              </span>
              <span className="text-enemy">
                {scheme === 'relative' ? t('teamColorScheme.enemy') : 'Bravo'}
              </span>
            </>
          ),
        }))}
      />
      <ColorChoice
        id="appearance-elo-heading"
        title={t('eloColorScheme')}
        value={draft.eloColorScheme}
        onChange={(eloColorScheme) => change({ eloColorScheme })}
        options={(['green-up', 'red-up'] as const).map((scheme) => ({
          value: scheme,
          label: t('eloColorScheme.' + scheme),
          preview: (
            <>
              <span className={scheme === 'green-up' ? 'text-success' : 'text-destructive'}>
                +20.00
              </span>
              <span className={scheme === 'green-up' ? 'text-destructive' : 'text-success'}>
                -20.00
              </span>
            </>
          ),
        }))}
      />
    </div>
  );
}

function ColorChoice<T extends string>({
  id,
  title,
  value,
  options,
  onChange,
}: {
  id: string;
  title: string;
  value: T;
  options: { value: T; label: string; description?: string; preview: ReactNode }[];
  onChange: (value: T) => void;
}) {
  return (
    <section className="appearance-section flex min-w-0 flex-col gap-3" aria-labelledby={id}>
      <h3
        className="appearance-section-title px-(--panel-control-inset) text-base font-semibold leading-snug"
        id={id}
        tabIndex={-1}
      >
        {title}
      </h3>
      <FieldGroup>
        <Field>
          <ToggleGroup
            deselectable={false}
            value={[value]}
            variant="card"
            className="grid w-full grid-cols-2 items-stretch"
            aria-labelledby={id}
            onValueChange={([next]) => {
              const option = options.find((item) => item.value === next);
              if (option) onChange(option.value);
            }}
          >
            {options.map((option) => (
              <ToggleGroupItem
                key={option.value}
                value={option.value}
                aria-description={option.description}
                className="h-auto min-w-0 flex-col gap-2 py-3 whitespace-normal"
              >
                <span>{option.label}</span>
                <span
                  className="flex flex-wrap justify-center gap-x-4 gap-y-0.5 tabular-nums @max-[22rem]/appearance:gap-x-2"
                  aria-hidden="true"
                >
                  {option.preview}
                </span>
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </Field>
      </FieldGroup>
    </section>
  );
}
