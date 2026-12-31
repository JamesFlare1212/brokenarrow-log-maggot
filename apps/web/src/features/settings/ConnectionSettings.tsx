import { useApp } from '@/app/state';
import { useI18n } from '@/hooks/useI18n';
import { Icon } from '@/components/Icon';
import { useEffect, useRef, useState } from 'react';
import type { ApiHealth, PublicConfig } from '@ba/contracts';
import { FolderOpen as faFolderOpen, Activity } from 'lucide-react';
import { Button, Field, Notice } from '@/components/ui';
import {
  InputGroup,
  InputGroupInput,
  InputGroupAddon,
  InputGroupButton,
} from '@/components/ui/input-group';
import {
  CardHeader,
  CardAction,
  CardContent,
  CardDescription,
  CardTitle,
} from '@/components/ui/card';
import { Spinner } from '@/components/ui/spinner';
import { HealthCheckList, serviceHealthLabel } from '@/components/ApiStatus';
import { useIsMobile } from '@/hooks/use-mobile';
import { SettingsSection } from './SettingsSection';
export function ConnectionSettings() {
  const { api, access, settings, state, settingsTab: tab } = useApp();
  const { t } = useI18n();
  const isMobile = useIsMobile();
  const flush = settings.flush;
  const [healthPending, setHealthPending] = useState(false),
    [healthError, setHealthError] = useState<string | null>(null),
    [healthResult, setHealthResult] = useState<{ result: ApiHealth; baseline: ApiHealth } | null>(
      null,
    ),
    [detecting, setDetecting] = useState(false),
    [defaultDecksDir, setDefaultDecksDir] = useState(''),
    [logFeedback, setLogFeedback] = useState<{ key: string; error: boolean } | null>(null),
    [error, setError] = useState<string | null>(null);
  const logRevision = useRef(0),
    logRequest = useRef(0),
    healthRunning = useRef(false);
  const draft = settings.draft ?? state.config;
  const checkedHealth = healthResult
    ? state.health === healthResult.baseline || healthResult.result.at > state.health.at
      ? healthResult.result
      : state.health
    : state.health.checks.length
      ? state.health
      : null;
  const checkHealth = async () => {
    if (healthRunning.current) return;
    healthRunning.current = true;
    setHealthPending(true);
    setHealthError(null);
    setHealthResult(null);
    try {
      const result = await api.invoke('api.health', { force: true });
      setHealthResult({ result, baseline: state.health });
    } catch (error) {
      setHealthError(String(error));
    } finally {
      healthRunning.current = false;
      setHealthPending(false);
    }
  };
  useEffect(
    () => () => {
      logRequest.current++;
    },
    [],
  );
  useEffect(() => {
    if (tab !== 'connection' || state.config.decksDir) return;
    let active = true;
    void api
      .invoke('decks.list', null)
      .then((result) => {
        if (active) setDefaultDecksDir(result.decksDir);
      })
      .catch((e) => {
        if (active) setError(String(e));
      });
    return () => {
      active = false;
    };
  }, [api, tab, state.config.decksDir]);
  const set = <K extends keyof PublicConfig>(key: K, value: PublicConfig[K], delay = 0) => {
    if (key === 'logDir') {
      logRevision.current++;
      setLogFeedback(null);
    }
    settings.change({ [key]: value }, delay);
  };
  const detect = async () => {
    const request = ++logRequest.current,
      revision = logRevision.current;
    setDetecting(true);
    setLogFeedback(null);
    try {
      const dir = await api.invoke('directory.detect', null);
      if (request !== logRequest.current || revision !== logRevision.current) return;
      if (dir) set('logDir', dir);
      setLogFeedback({ key: dir ? 'logDetectFound' : 'logDetectNotFound', error: !dir });
    } catch {
      if (request === logRequest.current && revision === logRevision.current)
        setLogFeedback({ key: 'logDetectFailed', error: true });
    } finally {
      if (request === logRequest.current) setDetecting(false);
    }
  };
  const choose = async (kind: 'logs' | 'decks') => {
    setError(null);
    try {
      const dir = await api.invoke('directory.select', { kind });
      if (dir) set(kind === 'logs' ? 'logDir' : 'decksDir', dir);
    } catch (e) {
      setError(String(e));
    }
  };
  return (
    <>
      {error && <Notice error>{error}</Notice>}
      <SettingsSection id="settings-folders" title={t('localFolders')}>
        <div className="p-(--card-control-inset)">
          <Field id="settings-log" label={t('logDirectory')}>
            <InputGroup>
              <InputGroupInput
                id="settings-log"
                title={draft.logDir}
                className="not-focus:text-ellipsis not-focus:text-left not-focus:[direction:rtl]"
                readOnly={!access.preference('logDir')}
                value={draft.logDir}
                onChange={(e) => set('logDir', e.target.value, 500)}
                onBlur={() => void flush()}
                aria-describedby={logFeedback ? 'settings-log-feedback' : undefined}
              />
              <InputGroupAddon align={isMobile ? 'block-end' : 'inline-end'}>
                <InputGroupButton
                  disabled={!access.method('directory.select')}
                  onClick={() => void choose('logs')}
                >
                  <Icon icon={faFolderOpen} size={16} aria-hidden="true" />
                  {t('select')}
                </InputGroupButton>
                <InputGroupButton
                  disabled={detecting || !access.method('directory.detect')}
                  aria-busy={detecting}
                  onClick={() => void detect()}
                >
                  {t(detecting ? 'detectingLogs' : 'detect')}
                </InputGroupButton>
              </InputGroupAddon>
            </InputGroup>
            {logFeedback && (
              <div id="settings-log-feedback">
                <Notice error={logFeedback.error}>
                  <span role={logFeedback.error ? undefined : 'status'}>{t(logFeedback.key)}</span>
                </Notice>
              </div>
            )}
          </Field>
        </div>
        <div className="p-(--card-control-inset)">
          <Field id="settings-decks" label={t('decksDirectory')}>
            <InputGroup>
              <InputGroupInput
                id="settings-decks"
                title={draft.decksDir || defaultDecksDir}
                className="not-focus:text-ellipsis not-focus:text-left not-focus:[direction:rtl]"
                readOnly={!access.preference('decksDir')}
                value={draft.decksDir || defaultDecksDir}
                onChange={(e) => set('decksDir', e.target.value, 500)}
                onBlur={() => void flush()}
                placeholder={t('defaultDirectory')}
              />
              <InputGroupAddon align="inline-end">
                <InputGroupButton
                  disabled={!access.method('directory.select')}
                  onClick={() => void choose('decks')}
                >
                  <Icon icon={faFolderOpen} size={16} aria-hidden="true" />
                  {t('select')}
                </InputGroupButton>
              </InputGroupAddon>
            </InputGroup>
          </Field>
        </div>
      </SettingsSection>
      <SettingsSection id="settings-service" title={t('settingsService')}>
        <div
          className="settings-health-card @container/health-check py-(--card-control-inset)"
          role="region"
          aria-labelledby="settings-health-title"
        >
          <CardHeader className="flex flex-col gap-4 @min-[30rem]/health-check:flex-row @min-[30rem]/health-check:items-center">
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
              <CardTitle className="text-sm" id="settings-health-title">
                {t('health')}
              </CardTitle>
              <CardDescription className="text-[0.8125rem]" role="status">
                {healthPending
                  ? t('loading')
                  : checkedHealth
                    ? t(
                        checkedHealth.recorded
                          ? 'healthRecordedHint'
                          : serviceHealthLabel[checkedHealth.state],
                      )
                    : t('healthHint')}
              </CardDescription>
            </div>
            <CardAction className="w-full self-stretch @min-[30rem]/health-check:w-auto @min-[30rem]/health-check:shrink-0 @min-[30rem]/health-check:self-center">
              <Button
                className="w-full"
                disabled={healthPending}
                aria-busy={healthPending}
                onClick={() => void checkHealth()}
              >
                {healthPending ? (
                  <Spinner data-icon="inline-start" aria-hidden="true" />
                ) : (
                  <Activity data-icon="inline-start" aria-hidden="true" />
                )}
                {t(
                  checkedHealth?.recorded
                    ? 'healthReload'
                    : healthError || (checkedHealth && checkedHealth.state !== 'ok')
                      ? 'retry'
                      : 'healthCheck',
                )}
              </Button>
            </CardAction>
          </CardHeader>
          {!!checkedHealth?.checks.length && (
            <CardContent className="mt-3">
              <HealthCheckList health={checkedHealth} />
            </CardContent>
          )}
          {healthError && (
            <CardContent className="settings-health-feedback">
              <Notice error>
                <span>{healthError}</span>
              </Notice>
            </CardContent>
          )}
        </div>
      </SettingsSection>
    </>
  );
}
