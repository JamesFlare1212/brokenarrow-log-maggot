import { useAnalyticsSection } from '@/app/analytics';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft, Check, Menu, X } from 'lucide-react';
import { useApp } from '@/app/state';
import { Button, Dialog, DialogActions, Notice } from '@/components/ui';
import { Dialog as Modal, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Spinner } from '@/components/ui/spinner';
import { Tabs, TabsContent } from '@/components/ui/tabs';
import { useI18n } from '@/hooks/useI18n';
import { useIsMobile } from '@/hooks/use-mobile';
import { cn } from '@/lib/utils';
import { RecordingSettings } from '../replays/RecordingSettings';
import { RecordingRetirementNotice } from '../replays/RecordingRetirementNotice';
import { AboutSettings } from './AboutSettings';
import { AccountSettings } from './AccountSettings';
import { AppearanceSettings } from './AppearanceSettings';
import { CacheSettings } from './CacheSettings';
import { ConnectionSettings } from './ConnectionSettings';
import { GeneralSettings } from './GeneralSettings';
import { NavigationSettings } from './NavigationSettings';
import { SettingsNavigation, sectionFor } from './SettingsNavigation';
import { SETTINGS_TABS, type SettingsTab } from './routes';

export function SettingsPage() {
  const { state, settings, settingsTab, recordingRetired, openSettings, closeSettings } = useApp();
  const { t } = useI18n();
  const mobile = useIsMobile();
  const [menu, setMenu] = useState(false);
  const [query, setQuery] = useState('');
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [returning, setReturning] = useState(false);
  const [confirmLeaving, setConfirmLeaving] = useState(false);
  const search = useRef<HTMLInputElement>(null);
  const destination = useRef<string | null>(null);
  const tab = settingsTab ?? 'general';
  const showMenu = mobile && menu;
  useAnalyticsSection(showMenu ? null : `settings_${tab}`);
  const { flush, status, error } = settings;
  const current = sectionFor(tab, recordingRetired);
  const close = async () => {
    if (returning) return;
    setReturning(true);
    if (await flush()) closeSettings();
    else {
      setReturning(false);
      setConfirmLeaving(true);
    }
  };
  const select = (id: SettingsTab, target?: string) => {
    if (!showMenu && !query) return;
    destination.current = target || 'settings-panel-' + id;
    if (target === 'analytics-details') setPrivacyOpen(true);
    if (query && id !== tab) openSettings(id);
    setQuery('');
    setMenu(false);
  };
  useEffect(
    () => () => {
      void flush();
    },
    [flush],
  );
  useLayoutEffect(() => {
    if (!destination.current) return;
    const element = document.getElementById(destination.current);
    destination.current = null;
    if (!element) return;
    const focus = element.matches('[role=tabpanel]')
      ? element
      : (element.querySelector<HTMLElement>('[role=slider]') ?? element);
    element.scrollIntoView?.({ block: element.id === 'analytics-details' ? 'start' : 'center' });
    if (focus.matches(':disabled')) {
      const row = element.closest<HTMLElement>('[data-slot=field],section');
      if (row) {
        row.tabIndex = -1;
        row.focus({ preventScroll: true });
      }
    } else {
      if (!focus.matches('input,button,[tabindex]')) focus.tabIndex = -1;
      focus.focus({ preventScroll: true });
    }
  }, [tab, showMenu, query]);
  const toggleMenu = () => {
    setQuery('');
    setMenu(!showMenu);
  };
  const content = {
    general: <GeneralSettings privacyOpen={privacyOpen} onPrivacyChange={setPrivacyOpen} />,
    appearance: (
      <AppearanceSettings draft={settings.draft ?? state.config} change={settings.change} />
    ),
    navigation: <NavigationSettings />,
    connection: <ConnectionSettings />,
    accounts: <AccountSettings />,
    recording: recordingRetired ? <RecordingRetirementNotice /> : <RecordingSettings inline />,
    cache: <CacheSettings />,
    about: <AboutSettings />,
  };
  return (
    <Modal
      open
      onOpenChange={(open, details) => {
        if (open || confirmLeaving) return;
        if (details.reason === 'escape-key' && (query || showMenu)) {
          details.cancel();
          if (query) {
            setQuery('');
            search.current?.focus();
          } else {
            setMenu(false);
          }
          return;
        }
        void close();
      }}
    >
      <DialogContent
        variant="workspace"
        initialFocus="content"
        aria-describedby={undefined}
        className="settings-page flex h-187.5 w-[calc(100%-3rem)] max-w-250 flex-col gap-0 overflow-hidden p-0 sm:max-w-250 viewport-max-767:w-[calc(100%-1.5rem)]"
        onKeyDown={(event) => {
          if (
            event.key !== '/' ||
            event.ctrlKey ||
            event.altKey ||
            event.metaKey ||
            event.nativeEvent.isComposing
          )
            return;
          if (
            event.target instanceof HTMLElement &&
            event.target.closest('input,textarea,[contenteditable=true]')
          )
            return;
          event.preventDefault();
          if (mobile) setMenu(true);
          requestAnimationFrame(() => search.current?.focus());
        }}
      >
        <DialogTitle className="sr-only">{t('settings')}</DialogTitle>
        <Tabs
          orientation="vertical"
          value={tab}
          onValueChange={(value) => openSettings(value as SettingsTab)}
          className="grid min-h-0 flex-1 grid-cols-[auto_minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)] gap-0 viewport-max-767:grid-cols-1"
        >
          <SettingsNavigation
            query={query}
            setQuery={setQuery}
            select={select}
            search={search}
            show={showMenu}
          />
          <DialogHeader className="settings-page-toolbar flex-nowrap border-b border-foreground/8 md:pl-(--panel-dialog-inset) viewport-max-767:order-first">
            <Button
              size="icon"
              variant="ghost"
              className="md:hidden"
              aria-label={t(showMenu ? 'dialogBack' : 'settingsCategories')}
              aria-expanded={showMenu}
              aria-controls="settings-sidebar"
              onClick={toggleMenu}
            >
              {showMenu ? <ArrowLeft /> : <Menu />}
            </Button>
            <div className="flex min-w-0 flex-1 items-center gap-3 text-sm font-medium">
              <span className={cn('text-muted-foreground', !showMenu && 'viewport-max-479:hidden')}>
                {t('settings')}
              </span>
              {!showMenu && (
                <>
                  <span
                    aria-hidden="true"
                    className="text-muted-foreground/60 viewport-max-479:hidden"
                  >
                    /
                  </span>
                  <span className="truncate font-semibold">{t(current.label)}</span>
                </>
              )}
            </div>
            <div
              role="status"
              className="settings-save-state flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground"
            >
              {status === 'saved' ? (
                <Check aria-hidden="true" className="size-3.5" />
              ) : (
                status !== 'error' && <Spinner aria-hidden="true" />
              )}
              <span
                className={cn(
                  status === 'error' && 'text-destructive',
                  status === 'saved' && 'viewport-max-479:sr-only',
                )}
              >
                {t(
                  status === 'saved'
                    ? 'settingsAutoSaved'
                    : status === 'error'
                      ? 'settingsSaveFailed'
                      : 'settingsSaving',
                )}
              </span>
            </div>
            <Button
              variant="ghost"
              size="icon"
              aria-label={t('close')}
              disabled={returning}
              onClick={() => void close()}
            >
              <X />
            </Button>
          </DialogHeader>
          <div
            className={cn(
              'settings-main @container/settings flex min-h-0 min-w-0 flex-1 flex-col',
              showMenu && 'hidden',
            )}
          >
            {error && tab !== 'recording' && (
              <div className="flex max-h-40 flex-wrap items-center gap-2 overflow-auto px-5 py-3">
                <Notice error>{error}</Notice>
                <Button onClick={() => void flush()}>{t('settingsRetry')}</Button>
                <Button onClick={() => void settings.discard()}>{t('settingsDiscard')}</Button>
              </div>
            )}
            {SETTINGS_TABS.map((id) => (
              <TabsContent
                key={id}
                value={id}
                id={'settings-panel-' + id}
                aria-label={t(sectionFor(id, recordingRetired).label)}
                tabIndex={0}
                keepMounted={id === 'connection'}
                hidden={tab !== id}
                className="settings-content dialog-body min-h-0 overflow-auto mask-[linear-gradient(transparent,black_12px,black_calc(100%-12px),transparent)] forced-colors:mask-none overscroll-contain py-(--panel-dialog-inset) ps-(--panel-dialog-inset) [scroll-padding-block:var(--panel-dialog-inset)] [&>*]:w-[calc(100cqi-2*var(--panel-dialog-inset))] [&>*+*]:mt-6"
              >
                {content[id]}
              </TabsContent>
            ))}
          </div>
        </Tabs>
        <Dialog
          open={confirmLeaving}
          onClose={() => setConfirmLeaving(false)}
          title={t('settingsUnsavedTitle')}
        >
          <p>{t('settingsUnsavedDescription')}</p>
          <DialogActions>
            <Button disabled={returning} onClick={() => void close()}>
              {t('settingsRetry')}
            </Button>
            <Button disabled={returning} onClick={() => setConfirmLeaving(false)}>
              {t('settingsKeepEditing')}
            </Button>
            <Button
              variant="destructive"
              disabled={returning}
              onClick={async () => {
                setReturning(true);
                await settings.discard();
                closeSettings();
              }}
            >
              {t('settingsDiscard')}
            </Button>
          </DialogActions>
        </Dialog>
      </DialogContent>
    </Modal>
  );
}
