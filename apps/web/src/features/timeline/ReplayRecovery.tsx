import { contentShapeClasses } from '@/lib/surfaces';
import { useState, useEffect, useRef } from 'react';
import { MapPinOff, ChevronRight, RefreshCw, Copy, Check } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui';
import { cn } from '@/lib/utils';
import type { Grid } from './density';
import { MapPreview } from './ReplayMap';
import { useTimeline } from './presentation';

export const downloadDirectory = String.raw`%USERPROFILE%\AppData\LocalLow\SteelBalalaikaStudio\BrokenArrow\Downloads\Replays`;

function Source({ grid }: { grid: Grid }) {
  const { data, t } = useTimeline();
  const folder = useRef<HTMLElement>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2400);
    return () => clearTimeout(timer);
  }, [copied]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(downloadDirectory);
      setCopied(true);
    } catch {
      if (folder.current) {
        const range = document.createRange();
        range.selectNodeContents(folder.current);
        const selection = getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
      }
    }
  };
  return (
    <>
      <MapPreview grid={grid} />
      <p className="text-xs leading-relaxed text-muted-foreground">
        {t('timeline.stream.' + data.streamStatus)}
      </p>
      {!['private', 'pending'].includes(data.streamStatus) && (
        <>
          <p className="text-xs leading-relaxed wrap-anywhere text-muted-foreground">
            {t('timeline.fileHint', { name: 'fight_' + data.fid + '.replay.zip' })}
          </p>
          <div className={cn(contentShapeClasses, 'grid gap-1 bg-muted/60 px-2.5 py-2')}>
            <div className="flex items-center justify-between gap-1 text-xs font-medium">
              {t('timeline.directory')}
              <Button
                data-testid="copy-download-directory"
                variant="ghost"
                size="sm"
                className="h-6 gap-1 px-1.5 text-xs"
                onClick={copy}
              >
                {copied ? <Check /> : <Copy />}
                <span aria-live="polite">
                  {t(copied ? 'timeline.copyReady' : 'timeline.copyDirectory')}
                </span>
              </Button>
            </div>
            <code
              ref={folder}
              className="text-[11px] leading-relaxed wrap-anywhere text-muted-foreground select-all"
            >
              {downloadDirectory}
            </code>
          </div>
        </>
      )}
    </>
  );
}

export function ReplayRecovery({
  grid,
  pending,
  onRetry,
}: {
  grid: Grid;
  pending: boolean;
  onRetry?: () => void;
}) {
  const { data, t } = useTimeline();
  const [open, setOpen] = useState(false);
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-x-1 gap-y-1.5 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1.5" role="status">
          <MapPinOff className="size-4 shrink-0" />
          {t('timeline.noPositions')}
        </span>
        {onRetry && (
          <Button
            variant="outline"
            size="sm"
            className="h-7 gap-1 px-2 text-xs"
            data-testid="map-retry"
            onClick={onRetry}
            disabled={pending}
          >
            <RefreshCw className={cn('size-3.5', pending && 'animate-spin')} />
            {t('timeline.readAgain')}
          </Button>
        )}
      </div>
      <Button
        variant="ghost"
        size="sm"
        className="-mt-2 h-7 max-w-full justify-start gap-1.5 px-0.5 text-xs @[53rem]/replay:hidden"
        onClick={() => setOpen(true)}
        data-testid="time-show-map"
      >
        <span className="truncate">
          {data.mapName} · {t('timeline.seeFiles')}
        </span>
        <ChevronRight />
      </Button>
      {open && (
        <Dialog open title={data.mapName} onClose={() => setOpen(false)}>
          <div className="grid gap-3 p-4">
            <Source grid={grid} />
          </div>
        </Dialog>
      )}
    </>
  );
}

export function RecoveryPanel({ grid }: { grid: Grid }) {
  const { data, t } = useTimeline();
  return (
    <Card size="sm" className="hidden min-w-0 gap-2.5 px-4 @[53rem]/replay:flex">
      <h3 className="flex items-baseline justify-between gap-1 text-sm font-semibold">
        {data.mapName}
        <span className="text-xs font-normal text-muted-foreground">{t('timeline.seeFiles')}</span>
      </h3>
      <Source grid={grid} />
    </Card>
  );
}
