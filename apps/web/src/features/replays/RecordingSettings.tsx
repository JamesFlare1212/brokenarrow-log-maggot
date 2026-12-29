import { cn } from '@/lib/utils';
import { contentShapeClasses, inheritedShapeClasses } from '@/lib/surfaces';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { FolderOpen } from 'lucide-react';
import {
  Card,
  cardControlInsets,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardAction,
} from '@/components/ui/card';
import { FieldGroup, FieldDescription } from '@/components/ui/field';
import {
  InputGroup,
  InputGroupInput,
  InputGroupAddon,
  InputGroupButton,
} from '@/components/ui/input-group';
import { Slider } from '@/components/ui/slider';
import { Skeleton } from '@/components/ui/skeleton';
import {
  isRecordingActive,
  RECORDING_QUALITIES,
  RECORDING_FPS,
  RECORDING_QUALITY_SCORE,
  RECORDING_CODEC_LABELS,
  type Display,
  type PublicConfig,
} from '@ba/contracts';
import { normalizeQuality } from '@ba/shared';
import { useApp } from '../../app/state';
import { useI18n } from '../../hooks/useI18n';
import { useRequest } from '../../hooks/useRequest';
import { SettingsSection } from '../settings/SettingsSection';
import { Dialog, Button, Field, Toggle, Notice } from '../../components/ui';
import { RecordingRetirementNotice } from './RecordingRetirementNotice';

function RecordingSection({
  inline,
  title,
  description,
  action,
  children,
  className,
}: {
  inline: boolean;
  title: string;
  description?: string | undefined;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const { t } = useI18n();
  if (inline)
    return (
      <SettingsSection id={'settings-' + title} title={t(title)} actions={action}>
        <div className="flex flex-col gap-3 p-(--card-control-inset) [&_[data-slot=field-description]]:text-[0.8125rem]">
          {description && <FieldDescription>{t(description)}</FieldDescription>}
          {children}
        </div>
      </SettingsSection>
    );
  return (
    <Card className={cn(cardControlInsets, className)}>
      <CardHeader>
        <CardTitle>{t(title)}</CardTitle>
        {description && <CardDescription>{t(description)}</CardDescription>}
        {action && <CardAction>{action}</CardAction>}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

export function RecordingSettings({
  enable = false,
  inline = false,
}: {
  enable?: boolean;
  inline?: boolean;
}) {
  const { api, access, state, settings, recordingPreferences, closeModal, backModal, notify } =
      useApp(),
    { t } = useI18n(),
    [displays, setDisplays] = useState<Display[]>([]),
    [previewAspectRatio, setPreviewAspectRatio] = useState(16 / 9),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<string | null>(null),
    thumbnail = useRequest<string | null>();
  const canRecord = access.preference('replayEnabled');
  const recordingActive = isRecordingActive(state.recording.phase);
  const active = useRef(recordingActive);
  active.current = recordingActive;
  const selection = useRef(0);
  const { cancelStaged } = settings;
  useLayoutEffect(() => {
    if (recordingActive) cancelStaged('replaySaveDir');
    return () => {
      selection.current++;
    };
  }, [canRecord, recordingActive, cancelStaged]);
  const { moveFiles: move, setMoveFiles: setMove } = recordingPreferences;
  const prepareDirectory = useCallback(
    async (patch: Partial<PublicConfig>) => {
      if (patch.replaySaveDir === undefined) return;
      if (active.current) throw new Error(t('recordingFolderLocked'));
      if (!move || !patch.replaySaveDir) return;
      const { dir } = await api.invoke('replays.directory', null);
      if (dir === patch.replaySaveDir) return;
      if (active.current) throw new Error(t('recordingFolderLocked'));
      const result = await api.invoke('replays.move', { from: dir, to: patch.replaySaveDir });
      if (result.failed.length) throw new Error(t('movePartial', { n: result.failed.length }));
    },
    [api, move, t],
  );
  const draft = settings.draft ?? state.config;
  const directory = recordingActive ? state.config.replaySaveDir : draft.replaySaveDir;
  const directorySaving = settings.savingFields.includes('replaySaveDir');
  const directoryLocked = !canRecord || recordingActive || busy || directorySaving;
  const { stage, prepareField, change, flush } = settings;
  useEffect(() => {
    prepareField('replaySaveDir', prepareDirectory);
  }, [prepareField, prepareDirectory]);
  const latest = useRef({ notify, t, status: settings.status });
  latest.current = { notify, t, status: settings.status };
  useEffect(
    () => () => {
      if (inline && latest.current.status === 'error') return;
      void flush().then((saved) => {
        if (!saved) latest.current.notify(latest.current.t('settingsSaveFailed'), true);
      });
    },
    [flush, inline],
  );
  useEffect(() => {
    if (enable && canRecord) change({ replayEnabled: true });
  }, [enable, canRecord, change]);
  useEffect(() => {
    if (!canRecord) return;
    void api
      .invoke('displays.list', null)
      .then(setDisplays)
      .catch((e) => setError(String(e)));
  }, [api, canRecord]);
  useEffect(() => {
    if (!canRecord) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = async () => {
      await thumbnail.load(
        () => api.invoke('displays.thumbnail', { id: draft.replayDisplayId }),
        true,
      );
      if (active) timer = setTimeout(() => void refresh(), 2000);
    };
    void refresh();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [api, canRecord, draft.replayDisplayId]);
  const set = <K extends keyof PublicConfig>(key: K, value: PublicConfig[K], delay = 0) =>
    change({ [key]: value }, delay, key === 'replaySaveDir' ? prepareDirectory : undefined);
  const close = async (back = false) => {
    if (await flush()) {
      if (back && backModal) backModal();
      else closeModal();
    }
  };
  const discard = async () => {
    await settings.discard();
    if (!inline) closeModal();
  };
  const selectDirectory = async () => {
    const request = ++selection.current;
    try {
      const dir = await api.invoke('directory.select', { kind: 'replays' });
      if (dir && request === selection.current) set('replaySaveDir', dir);
    } catch (e) {
      if (request === selection.current) setError(String(e));
    }
  };
  const test = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      if (!(await flush()) || active.current) return;
      await api.invoke('replays.test', null);
      notify(t('success'));
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };
  const displayOptions = [
    { value: 'auto', label: t('autoDisplay') },
    ...displays.map(({ id, label }) => ({ value: id, label })),
  ];
  const audioOptions = [
    { value: 'default' as const, label: t('audio') },
    { value: 'off' as const, label: t('audioOff') },
  ];
  const content = (
    <div className="recording-settings [.recording-settings-dialog_&]:w-[calc(100cqi-2*var(--panel-dialog-inset))] [.recording-settings-dialog_&]:shrink-0 grid min-w-0 flex-col gap-(--content-gap) @container/recording grid-cols-2 [.settings-content_&]:grid-cols-1 [.settings-content_&>section]:mt-2 [&>[role='alert']]:col-span-full viewport-max-767:grid-cols-1">
      <RecordingRetirementNotice />
      <RecordingSection
        inline={inline}
        title="recordingBehavior"
        description={inline ? undefined : 'recordingHint'}
        className="recording-behavior-card recording-max-28:[&>[data-slot='card-header']]:grid-cols-1 recording-max-28:[&_[data-slot='card-action']]:col-start-1 recording-max-28:[&_[data-slot='card-action']]:[grid-row:3] recording-max-28:[&_[data-slot='card-action']]:justify-self-start recording-max-28:[&_[data-slot='card-action']]:mt-2 col-span-full"
        action={
          <Button
            id="rec-test"
            disabled={directoryLocked}
            aria-busy={busy}
            onClick={() => void test()}
          >
            {t('recordingTest')}
          </Button>
        }
      >
        <FieldGroup className={inline ? 'gap-1' : undefined}>
          <Toggle
            id="rec-enabled"
            label={t('autoRecord')}
            labelClickable={false}
            aria-describedby="rec-enabled-hint"
            disabled={!canRecord}
            checked={draft.replayEnabled}
            onChange={(value) => set('replayEnabled', value)}
          />
          <FieldDescription id="rec-enabled-hint">
            {inline && <>{t('recordingHint')} </>}
            <span>{t(canRecord ? 'recordingTestHint' : 'devModeHint.captured')}</span>
          </FieldDescription>
        </FieldGroup>
      </RecordingSection>
      <RecordingSection
        inline={inline}
        title="recordingVideo"
        description="recordingCodecAutomatic"
        className="recording-video-card col-span-full"
      >
        <FieldGroup className={inline ? 'gap-4' : undefined}>
          <Field id="rec-display" label={t('display')}>
            <Select
              disabled={!canRecord}
              items={displayOptions}
              value={
                !draft.replayDisplayId
                  ? 'auto'
                  : displays.some((display) => display.id === draft.replayDisplayId)
                    ? draft.replayDisplayId
                    : null
              }
              onValueChange={(value) =>
                value !== null && set('replayDisplayId', value === 'auto' ? '' : value)
              }
            >
              <SelectTrigger id="rec-display">
                <SelectValue placeholder={t('autoDisplay')} />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {displayOptions.map(({ value, label }) => (
                    <SelectItem key={value} value={value}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </Field>
          <div className="recording-video-grid grid grid-cols-2 gap-6 items-center @max-[34rem]/recording:grid-cols-1">
            <div
              className={cn(
                contentShapeClasses,
                'display-preview-slot flex w-full max-w-[calc(20rem_*_var(--display-preview-ratio))] [aspect-ratio:var(--display-preview-ratio)] items-center justify-center overflow-hidden bg-muted',
              )}
              style={{ '--display-preview-ratio': previewAspectRatio } as CSSProperties}
              aria-busy={thumbnail.pending && !thumbnail.data}
            >
              {thumbnail.data ? (
                <img
                  className="display-preview block size-full object-contain"
                  src={thumbnail.data}
                  alt={t('display')}
                  onLoad={({ currentTarget: image }) => {
                    if (image.naturalWidth > 0 && image.naturalHeight > 0)
                      setPreviewAspectRatio(image.naturalWidth / image.naturalHeight);
                  }}
                />
              ) : thumbnail.pending ? (
                <Skeleton className={cn(inheritedShapeClasses, 'size-full')} />
              ) : (
                <span
                  role={thumbnail.error ? 'alert' : 'status'}
                  className="muted text-muted-foreground"
                >
                  {thumbnail.error || t('previewUnavailable')}
                </span>
              )}
            </div>
            <FieldGroup>
              <Field id="rec-quality" label={`${t('quality')} · ${draft.replayQuality}p`}>
                <Slider
                  disabled={!canRecord}
                  id="rec-quality"
                  min={0}
                  max={RECORDING_QUALITIES.length - 1}
                  step={1}
                  value={RECORDING_QUALITIES.indexOf(draft.replayQuality)}
                  aria-label={t('quality')}
                  format={(value) => RECORDING_QUALITIES[value] + 'p'}
                  onValueChange={(value) =>
                    set('replayQuality', normalizeQuality(RECORDING_QUALITIES[value]), 250)
                  }
                />
              </Field>
              <Field id="rec-fps" label={`${t('fps')} · ${draft.replayFps}`}>
                <Slider
                  disabled={!canRecord}
                  id="rec-fps"
                  min={RECORDING_FPS.min}
                  max={RECORDING_FPS.max}
                  step={RECORDING_FPS.step}
                  value={draft.replayFps}
                  aria-label={t('fps')}
                  onValueChange={(value) => set('replayFps', value, 250)}
                />
              </Field>
              <Field
                id="rec-quality-score"
                label={`${t('recordingQualityScore')} · ${draft.replayQualityScore}`}
              >
                <Slider
                  disabled={!canRecord}
                  id="rec-quality-score"
                  min={RECORDING_QUALITY_SCORE.min}
                  max={RECORDING_QUALITY_SCORE.max}
                  step={1}
                  value={draft.replayQualityScore}
                  aria-label={t('recordingQualityScore')}
                  aria-describedby="rec-quality-score-hint"
                  onValueChange={(value) => set('replayQualityScore', value, 250)}
                />
                <FieldDescription id="rec-quality-score-hint">
                  {t('recordingQualityHint', {
                    min: RECORDING_QUALITY_SCORE.recommendedMin,
                    max: RECORDING_QUALITY_SCORE.recommendedMax,
                    value: RECORDING_QUALITY_SCORE.default,
                  })}
                </FieldDescription>
              </Field>
            </FieldGroup>
          </div>
          <FieldDescription>{t('recordingVariableSize')}</FieldDescription>
          {state.recording.codec && ['recording', 'stopping'].includes(state.recording.phase) && (
            <FieldDescription role="status">
              {t('recordingCodecSelected', {
                codec: RECORDING_CODEC_LABELS[state.recording.codec],
              })}
            </FieldDescription>
          )}
        </FieldGroup>
      </RecordingSection>
      <RecordingSection inline={inline} title="recordingSound">
        <FieldGroup className={inline ? 'gap-4' : undefined}>
          <Field id="rec-audio" label={t('audio')}>
            <Select
              disabled={!canRecord}
              items={audioOptions}
              value={draft.replayAudio}
              onValueChange={(value) => value && set('replayAudio', value)}
            >
              <SelectTrigger id="rec-audio">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {audioOptions.map(({ value, label }) => (
                    <SelectItem key={value} value={value}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </Field>
          <Toggle
            id="rec-microphone"
            label={t('recordMicrophone')}
            checked={draft.replayMicrophone}
            disabled={!canRecord || draft.replayAudio === 'off'}
            onChange={(value) => set('replayMicrophone', value)}
          />
        </FieldGroup>
      </RecordingSection>
      <RecordingSection inline={inline} title="recordingStorage">
        <FieldGroup className={inline ? 'gap-4' : undefined}>
          <Toggle
            id="rec-migrate"
            label={t('migrateFilesOnChange')}
            checked={move}
            onChange={setMove}
            disabled={directoryLocked}
          />
          <Field id="rec-directory" label={t('saveDirectory')}>
            <InputGroup title={directoryLocked ? directory : undefined}>
              <InputGroupInput
                id="rec-directory"
                title={directoryLocked ? undefined : directory}
                className="not-focus:text-ellipsis not-focus:text-left not-focus:[direction:rtl]"
                value={directory}
                onChange={(e) => stage({ replaySaveDir: e.target.value }, prepareDirectory)}
                onBlur={() => void flush()}
                disabled={directoryLocked}
                placeholder={t('defaultDirectory')}
              />
              <InputGroupAddon align="inline-end">
                <InputGroupButton disabled={directoryLocked} onClick={() => void selectDirectory()}>
                  <FolderOpen data-icon="inline-start" />
                  {t('select')}
                </InputGroupButton>
              </InputGroupAddon>
            </InputGroup>
            {recordingActive && <FieldDescription>{t('recordingFolderLocked')}</FieldDescription>}
          </Field>
        </FieldGroup>
      </RecordingSection>
      {error && <Notice error>{error}</Notice>}
      {settings.error && (
        <Notice error>
          {settings.error}
          <Button onClick={() => void flush()}>{t('settingsRetry')}</Button>
          <Button onClick={() => void discard()}>{t('settingsDiscard')}</Button>
        </Notice>
      )}
    </div>
  );

  return inline ? (
    content
  ) : (
    <Dialog
      open
      onClose={() => void close()}
      onBack={backModal ? () => void close(true) : undefined}
      title={t('recordingSettings')}
      className="recording-settings-dialog panel-dialog @container/recording-dialog [&>.dialog-body]:pe-0 w-[calc(100%_-_3rem)] max-w-192 sm:max-w-192 viewport-max-767:w-[calc(100%_-_1.5rem)]"
    >
      {content}
    </Dialog>
  );
}
