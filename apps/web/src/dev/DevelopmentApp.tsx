import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { FlaskConical, GripVertical, Play, RefreshCw } from 'lucide-react';
import { cn } from '@/lib/utils';
import { glassOverlaySurfaceClasses, actionFrameClasses } from '@/lib/surfaces';
import toolStyles from '../styles/index.css?inline';
import { useDevelopmentLayer, useDevelopmentTheme, useToolPosition } from './layer';
import { errorMessage } from '@ba/shared';
import { usePlayback } from './usePlayback';
import { browserFixtureAccess, type Bridge } from '@ba/contracts';
import { App } from '../app/App';
import { AppProvider } from '../app/state';
import { archiveMatchFromHash } from '../features/matches/routes';
import { ReportPreviewContext } from '../features/matches/PendingReport';
import { translate } from '../hooks/useI18n';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Separator } from '@/components/ui/separator';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Popover, PopoverContent, PopoverTrigger, PopoverHeader } from '@/components/ui/popover';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import {
  createDevelopmentRuntime,
  developmentLobbyPlayerCounts,
  type DevelopmentLobbyPlayerCount,
  type DevelopmentRuntime,
  type DevelopmentSnapshot,
  type DevelopmentMode,
} from './runtime';

import { LoadingPreviewContext } from '../hooks/useLoadingPreview';

function DevelopmentTools({
  runtime,
  playback,
  snapshot,
  loadingPreview,
  setLoadingPreview,
}: {
  playback: ReturnType<typeof usePlayback>;
  loadingPreview: boolean;
  setLoadingPreview: (value: boolean) => void;
  runtime: DevelopmentRuntime;
  snapshot: DevelopmentSnapshot;
}) {
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    const toggle = (event: KeyboardEvent) => {
      if (
        !(event.ctrlKey || event.metaKey) ||
        !event.shiftKey ||
        event.code !== 'Period' ||
        event.repeat
      )
        return;
      event.preventDefault();
      setOpen(false);
      setHidden((value) => !value);
    };
    window.addEventListener('keydown', toggle, true);
    return () => window.removeEventListener('keydown', toggle, true);
  }, []);
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const escape = useCallback(() => {
    setOpen(false);
    trigger.current?.focus();
  }, []);
  const layer = useDevelopmentLayer(escape),
    theme = useDevelopmentTheme();
  const { dock, position, handle } = useToolPosition(layer?.root ?? null);
  const t = (key: string, vars?: Record<string, string | number>) =>
    translate(snapshot.locale, key, vars);
  const changeMode = (mode: DevelopmentMode) => {
    if (snapshot.pending) return;
    setError(null);
    void runtime.controls.setMode(mode).catch((value) => setError(errorMessage(value)));
  };
  const local = snapshot.mode !== 'captured';
  const previewReport = async (enabled: boolean) => {
    if (snapshot.pending) return;
    setError(null);
    try {
      const applied = await runtime.controls.setPendingReport(
        enabled,
        archiveMatchFromHash(location.hash),
      );
      if (applied === false) setError(t('devReportUnavailable'));
      if (applied) setLoadingPreview(false);
    } catch (value) {
      setError(errorMessage(value));
    }
  };
  const recordingOptions = (['idle', 'recording', 'error'] as const).map((value) => ({
    value,
    label: t('devRecording.' + value),
  }));
  if (!layer) return null;
  return createPortal(
    <>
      <style>{toolStyles}</style>
      <div
        ref={setContainer}
        className={cn(
          'development-tools-theme [font-family:var(--font-sans)] text-[14px] leading-[1.5] text-foreground pointer-events-none',
          theme.dark && 'dark',
        )}
        style={theme.style}
      >
        <div
          ref={dock}
          className="development-tools fixed w-max pointer-events-auto"
          style={{ left: position.x, top: position.y }}
          data-dev-tools
          hidden={hidden}
        >
          <Popover open={open} onOpenChange={setOpen}>
            <div
              className={cn(
                glassOverlaySurfaceClasses,
                actionFrameClasses,
                'development-tools-launcher flex items-center gap-1 border border-transparent',
              )}
            >
              <Button
                variant="ghost"
                size="icon"
                className="development-tools-handle touch-none cursor-grab [&:active]:cursor-grabbing"
                aria-label={t('devMoveTools')}
                aria-describedby="development-move-hint"
                {...handle}
              >
                <GripVertical aria-hidden="true" />
              </Button>
              <span className="sr-only" id="development-move-hint">
                {t('devMoveToolsHint')}
              </span>
              <Button
                render={<PopoverTrigger />}
                ref={trigger}
                variant="ghost"
                aria-label={t('devTools')}
                title={t('devTools')}
                className="max-sm:size-8 max-sm:px-0"
              >
                <FlaskConical data-icon="inline-start" aria-hidden="true" />
                <span className="max-sm:hidden">{t('devTools')}</span>
                <Badge className="max-sm:hidden" variant="secondary">
                  {playback.run ? t('devStage.' + playback.run.step) : 'DEV'}
                </Badge>
              </Button>
            </div>
            <PopoverContent
              align={
                position.x + (dock.current?.offsetWidth ?? 0) / 2 < innerWidth / 2 ? 'start' : 'end'
              }
              side="top"
              sideOffset={8}
              collisionPadding={8}
              container={container}
              anchor={dock.current}
              aria-label={t('devTools')}
              className="development-tools-panel pointer-events-auto w-80 max-w-[calc(100dvw-1rem)] max-h-(--available-height) gap-4 overflow-x-hidden overflow-y-auto overscroll-contain [--popover-inset:--spacing(4)]"
            >
              <FieldGroup className="gap-4">
                {playback.run ? (
                  <Field>
                    <PopoverHeader className="flex-row items-center justify-between">
                      <FieldLabel>{t('devPlayback')}</FieldLabel>
                      <span className="text-xs tabular-nums text-muted-foreground">
                        #{playback.run.fid}
                      </span>
                    </PopoverHeader>
                    <FieldDescription role="status">
                      {t('devStep.' + playback.run.step)}
                    </FieldDescription>
                    <div className="flex gap-2">
                      {playback.run.step < 3 && (
                        <Button
                          className="flex-1"
                          disabled={playback.busy}
                          onClick={() => void playback.change('advance')}
                        >
                          {t(playback.run.step === 1 ? 'devBegin' : 'devEnd')}
                        </Button>
                      )}
                      <Button
                        variant="outline"
                        className="flex-1"
                        disabled={playback.busy}
                        onClick={() => void playback.change('stop')}
                      >
                        {t('devExit')}
                      </Button>
                    </div>
                  </Field>
                ) : (
                  <>
                    <Field>
                      <PopoverHeader className="flex-row items-center justify-between gap-2">
                        <FieldLabel id="development-scene-label">{t('devScene')}</FieldLabel>
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label={t('devReset')}
                          className="aria-disabled:opacity-50"
                          aria-disabled={snapshot.pending}
                          aria-busy={snapshot.pending}
                          onClick={() => changeMode(snapshot.mode)}
                        >
                          <RefreshCw data-icon="inline-start" aria-hidden="true" />
                          {t('devResetShort')}
                        </Button>
                      </PopoverHeader>
                      <ToggleGroup
                        deselectable={false}
                        variant="filter"
                        className="grid w-full grid-cols-3"
                        aria-labelledby="development-scene-label"
                        value={[snapshot.mode]}
                        onValueChange={([value]) => {
                          if (value) changeMode(value as DevelopmentMode);
                        }}
                      >
                        {(['captured', 'empty', 'demo'] as const).map((mode) => (
                          <ToggleGroupItem
                            value={mode}
                            key={mode}
                            aria-disabled={snapshot.pending}
                            className="aria-disabled:opacity-50"
                          >
                            {t('devMode.' + mode)}
                          </ToggleGroupItem>
                        ))}
                      </ToggleGroup>
                      <FieldDescription role="status">
                        {t(
                          snapshot.pending
                            ? 'loading'
                            : (snapshot.recordingRetired ? 'devSceneHint.' : 'devModeHint.') +
                                snapshot.mode,
                        )}
                      </FieldDescription>
                    </Field>
                    {!local && (
                      <Field orientation="horizontal">
                        <Button
                          variant="outline"
                          size="sm"
                          aria-busy={playback.busy}
                          disabled={snapshot.pending || playback.busy}
                          onClick={() => {
                            setError(null);
                            void playback.change('start');
                          }}
                        >
                          <Play data-icon="inline-start" aria-hidden="true" />
                          {t('devPlayback')}
                        </Button>
                        <FieldDescription>{t('devPlaybackHint')}</FieldDescription>
                      </Field>
                    )}
                    <Field data-disabled={!snapshot.hasLobbyRoster || snapshot.pending}>
                      <FieldLabel id="development-lobby-label">{t('devLobbyPlayers')}</FieldLabel>
                      <ToggleGroup
                        deselectable={false}
                        variant="outline"
                        size="sm"
                        className="grid w-full grid-cols-6"
                        spacing={1}
                        aria-labelledby="development-lobby-label"
                        aria-description={t('devLobbyPlayersHint')}
                        value={[
                          snapshot.lobbyPlayerCount === null
                            ? 'match'
                            : String(snapshot.lobbyPlayerCount),
                        ]}
                        disabled={!snapshot.hasLobbyRoster || snapshot.pending}
                        onValueChange={([value]) => {
                          if (value)
                            runtime.controls.setLobbyPlayerCount(
                              value === 'match'
                                ? null
                                : (Number(value) as DevelopmentLobbyPlayerCount),
                            );
                        }}
                      >
                        <ToggleGroupItem value="match">5v5</ToggleGroupItem>
                        {developmentLobbyPlayerCounts.map((count) => (
                          <ToggleGroupItem value={String(count)} key={count}>
                            {count}
                          </ToggleGroupItem>
                        ))}
                      </ToggleGroup>
                    </Field>
                    <Separator />
                    {!snapshot.recordingRetired && (
                      <Field orientation="horizontal" data-disabled={!local || snapshot.pending}>
                        <FieldLabel htmlFor="development-recording">{t('devRecording')}</FieldLabel>
                        <Select
                          items={recordingOptions}
                          value={snapshot.recording}
                          disabled={!local || snapshot.pending}
                          onValueChange={(value) => value && runtime.controls.setRecording(value)}
                        >
                          <SelectTrigger id="development-recording" className="max-w-[60%]">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent
                            container={layer.selectPortal}
                            className="pointer-events-auto"
                          >
                            <SelectGroup>
                              {recordingOptions.map(({ value, label }) => (
                                <SelectItem key={value} value={value}>
                                  {label}
                                </SelectItem>
                              ))}
                            </SelectGroup>
                          </SelectContent>
                        </Select>
                      </Field>
                    )}
                    <Field orientation="horizontal">
                      <FieldLabel htmlFor="development-cache-expired">
                        {t('devCacheExpiry')}
                      </FieldLabel>
                      <Switch
                        id="development-cache-expired"
                        checked={snapshot.cacheExpiryEnabled}
                        disabled={snapshot.pending}
                        onCheckedChange={runtime.controls.setCacheExpiryEnabled}
                      />
                    </Field>
                    <Field data-disabled={snapshot.mode === 'empty'}>
                      <div className="flex items-center justify-between gap-3">
                        <FieldLabel htmlFor="development-pending-report">
                          {t('devPendingReport')}
                        </FieldLabel>
                        <Switch
                          id="development-pending-report"
                          aria-describedby="development-pending-report-hint"
                          checked={!!snapshot.pendingReport}
                          disabled={snapshot.mode === 'empty' || snapshot.pending}
                          onCheckedChange={(value) => void previewReport(value)}
                        />
                      </div>
                      <FieldDescription id="development-pending-report-hint">
                        {snapshot.pendingReport
                          ? t('devReportActive', { fid: snapshot.pendingReport.fid })
                          : t(snapshot.mode === 'empty' ? 'devReportUnavailable' : 'devReportHint')}
                      </FieldDescription>
                    </Field>
                    <Field orientation="horizontal">
                      <FieldLabel htmlFor="development-loading">{t('devLoadingState')}</FieldLabel>
                      <Switch
                        id="development-loading"
                        checked={loadingPreview}
                        onCheckedChange={(value) => {
                          if (value) void previewReport(false);
                          setLoadingPreview(value);
                        }}
                      />
                    </Field>
                    <Field>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setOpen(false);
                          setHidden(true);
                        }}
                      >
                        {t('devHideLauncher')}
                      </Button>
                      <FieldDescription>{t('devLauncherHint')}</FieldDescription>
                    </Field>
                  </>
                )}
                {(playback.error || error) && (
                  <Alert variant="destructive">
                    <AlertDescription>{playback.error || error}</AlertDescription>
                  </Alert>
                )}
              </FieldGroup>
            </PopoverContent>
          </Popover>
        </div>
      </div>
      <slot name="select-content" />
    </>,
    layer.root,
  );
}

export function DevelopmentApp({ api, desktop = false }: { api: Bridge; desktop?: boolean }) {
  const [loadingPreview, setLoadingPreview] = useState(false);
  const playback = usePlayback(api);
  const runtime = useMemo(() => createDevelopmentRuntime(api), [api]);
  const snapshot = useSyncExternalStore(runtime.controls.subscribe, runtime.controls.getSnapshot);
  useEffect(() => () => runtime.dispose(), [runtime]);
  useEffect(() => {
    if (snapshot.mode === 'empty' && archiveMatchFromHash(location.hash)) {
      history.replaceState(null, '', '#archive');
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
  }, [snapshot.mode, snapshot.generation]);
  return (
    <>
      <AppProvider
        key={playback.run?.id ?? snapshot.generation}
        api={playback.bridge ?? runtime.api}
        bootstrapApi={playback.bridge ?? runtime.bootstrapApi}
        access={
          playback.bridge
            ? browserFixtureAccess
            : desktop && snapshot.mode === 'captured'
              ? undefined
              : runtime.access
        }
      >
        <LoadingPreviewContext value={!playback.run && loadingPreview}>
          <ReportPreviewContext value={!playback.run && !!snapshot.pendingReport}>
            <App />
          </ReportPreviewContext>
        </LoadingPreviewContext>
      </AppProvider>
      <DevelopmentTools
        playback={playback}
        runtime={runtime}
        snapshot={snapshot}
        loadingPreview={loadingPreview}
        setLoadingPreview={setLoadingPreview}
      />
    </>
  );
}
