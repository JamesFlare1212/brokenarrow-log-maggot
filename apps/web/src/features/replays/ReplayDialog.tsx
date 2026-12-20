import { cn } from '@/lib/utils';
import { contentShapeClasses, inheritedShapeClasses } from '@/lib/surfaces';
import { useEffect, useRef, useState } from 'react';
import { useApp } from '../../app/state';
import { useI18n } from '../../hooks/useI18n';
import { useRequest } from '../../hooks/useRequest';
import { Dialog, Button, Notice, DialogActions } from '../../components/ui';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
export function ReplayDialog({ id, title }: { id: string; title: string }) {
  const { api, closeModal, backModal } = useApp(),
    { t } = useI18n(),
    request = useRequest<{ url: string }>(),
    video = useRef<HTMLVideoElement>(null),
    [speed, setSpeed] = useState(1),
    [attempt, setAttempt] = useState(0),
    [error, setError] = useState<string | null>(null);
  const retry = () => {
    setError(null);
    setAttempt((value) => value + 1);
    void request.load(() => api.invoke('replays.play', { name: id }), true);
  };
  useEffect(() => {
    void request.load(() => api.invoke('replays.play', { name: id }));
    return () => {
      video.current?.pause();
      video.current?.removeAttribute('src');
      video.current?.load();
    };
  }, [api, id]);
  return (
    <Dialog
      open
      onClose={closeModal}
      onBack={backModal}
      title={title || t('play')}
      className="dialog-wide w-[calc(100%_-_3rem)] max-w-320 sm:max-w-320 viewport-max-767:w-[calc(100%_-_1.5rem)]"
    >
      <div
        className={cn(
          contentShapeClasses,
          'replay-stage relative w-full aspect-video min-h-48 max-h-[65svh] shrink-0 overflow-hidden bg-muted',
        )}
        aria-busy={request.pending || (!request.data && !request.error)}
      >
        {request.data && (
          <>
            <video
              key={attempt}
              className="replay-video absolute inset-0 block size-full object-contain"
              ref={video}
              src={request.data.url}
              controls
              autoPlay
              onError={() => setError(t('error'))}
              onLoadedMetadata={() => {
                if (video.current) video.current.playbackRate = speed;
              }}
            />
          </>
        )}
        {(request.pending || (!request.data && !request.error)) && (
          <>
            {!request.data && (
              <Skeleton
                className={cn(inheritedShapeClasses, 'absolute inset-0 size-full')}
                aria-hidden="true"
              />
            )}
            <div
              className="replay-status absolute inset-0 flex flex-col items-center justify-center gap-3 overflow-auto p-4 bg-[color-mix(in_srgb,_var(--background)_85%,_transparent)]"
              role="status"
            >
              <Spinner aria-hidden="true" />
              <span>{t('loading')}</span>
            </div>
          </>
        )}
        {(request.error || error) && (
          <div className="replay-status absolute inset-0 flex flex-col items-center justify-center gap-3 overflow-auto p-4 bg-[color-mix(in_srgb,_var(--background)_85%,_transparent)]">
            <Notice error>{request.error || error}</Notice>
            <Button onClick={retry} disabled={request.pending}>
              {t('retry')}
            </Button>
          </div>
        )}
      </div>
      <DialogActions className="justify-start">
        <ToggleGroup
          deselectable={false}
          variant="outline"
          value={[String(speed)]}
          disabled={!request.data || request.pending}
          aria-label={t('speed')}
          onValueChange={([value]) => {
            if (!value) return;
            setSpeed(Number(value));
            if (video.current) video.current.playbackRate = Number(value);
          }}
        >
          {[1, 2, 3].map((value) => (
            <ToggleGroupItem key={value} value={String(value)}>
              {value}×
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </DialogActions>
    </Dialog>
  );
}
