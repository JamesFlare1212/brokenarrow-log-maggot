import { cn } from '@/lib/utils';
import { segmentedControlClasses } from '@/lib/surfaces';
import type { TimelineData } from '@ba/contracts';
import {
  ChartNoAxesGantt,
  ChartScatter,
  ChartSpline,
  Crosshair,
  Info,
  Map,
  Radio,
  RefreshCw,
  Clock3,
  ChevronDown,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover';
import { useI18n } from '@/hooks/useI18n';
import { fmt, type View } from './model';
import type { ScaleMode } from './scales';
import { TimelineRange } from './TimelineRange';
const tabs = [
  ['overview', ChartSpline],
  ['life', ChartNoAxesGantt],
  ['scatter', ChartScatter],
  ['settlement', Crosshair],
  ['map', Map],
] as const;

export function TimelineToolbar({
  data,
  view = 'overview',
  scale = 'linear',
  setScale,
  fetching = true,
  missing = 0,
}: {
  data?: TimelineData;
  view?: View;
  scale?: ScaleMode;
  setScale?: (scale: ScaleMode) => void;
  fetching?: boolean;
  missing?: number;
}) {
  const { t } = useI18n();
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="min-w-0 max-w-full @max-[42rem]/replay:w-full">
        <TabsList
          data-testid="timeline-views"
          aria-label={t('timeline.views')}
          className="h-auto! w-full gap-0.5 [--tabs-inset:--spacing(1)] @max-[38rem]/replay:grid @max-[38rem]/replay:grid-cols-5"
        >
          {tabs.map(([key, Icon]) => (
            <TabsTrigger
              value={key}
              key={key}
              disabled={!data}
              aria-label={t('timeline.view.' + key)}
              data-testid={data ? 'view-' + key : undefined}
              className="h-8 min-w-0 gap-2 px-3 text-[13px] transition @max-[38rem]/replay:h-auto @max-[38rem]/replay:flex-col @max-[38rem]/replay:gap-1 @max-[38rem]/replay:px-0.5 @max-[38rem]/replay:py-1.5 @max-[38rem]/replay:text-xs"
            >
              <Icon className="size-4" aria-hidden />
              <span className="@max-[38rem]/replay:hidden">{t('timeline.view.' + key)}</span>
              <span className="hidden @max-[38rem]/replay:inline">
                {t('timeline.short.' + key)}
              </span>
            </TabsTrigger>
          ))}
        </TabsList>
      </div>
      <div className="ml-auto flex flex-wrap items-center gap-2 @max-[42rem]/replay:w-full @max-[42rem]/replay:justify-between">
        <Popover>
          <PopoverTrigger
            render={
              <Button
                variant="ghost"
                disabled={!data}
                size="sm"
                className="gap-1.5 text-xs text-muted-foreground"
              />
            }
          >
            {fetching ? <RefreshCw className="animate-spin" /> : <Radio className="text-success" />}
            {t('timeline.source')}
            {fetching && (
              <span role="status" className="sr-only">
                {t('timeline.streamLoading')}
              </span>
            )}
            <Info className="size-3.5" />
          </PopoverTrigger>
          {data && (
            <PopoverContent
              align="end"
              className="w-80 max-w-[calc(100vw-2rem)] gap-2 text-sm leading-relaxed"
            >
              <PopoverTitle>
                {t('timeline.source')} · #{data.fid}
              </PopoverTitle>
              <p>
                {t('timeline.records', {
                  units: fmt(data.sorties.length),
                  deaths: fmt(data.replayDeaths.length),
                })}
              </p>
              <p>{t('timeline.method')}</p>
              {data.streamOrigin === 'download' && <p>{t('timeline.localReplay')}</p>}
              <p>
                {t(missing ? 'timeline.noRefundTime' : 'timeline.realRefunds', {
                  count: missing,
                })}
              </p>
              <p>{t('timeline.swingsMethod')}</p>
              <p>{t('timeline.netMethod')}</p>
              {view === 'scatter' && <p>{t('timeline.tradeScope')}</p>}
              <p>{t('timeline.scaleHelp')}</p>
            </PopoverContent>
          )}
        </Popover>
        <div
          role="group"
          data-testid="scale-control"
          aria-label={t('timeline.scale.' + view)}
          className={cn(segmentedControlClasses, 'inline-flex')}
        >
          {(['linear', 'log'] as const).map((value) => (
            <Button
              key={value}
              size="sm"
              variant={value === scale ? 'secondary' : 'ghost'}
              data-testid={'scale-' + value}
              aria-pressed={value === scale}
              title={t('timeline.scale.' + view) + ' · ' + t('timeline.' + value)}
              className="h-6 px-2 text-xs aria-pressed:font-semibold"
              disabled={!data}
              onClick={() => setScale?.(value)}
            >
              {t('timeline.' + value)}
            </Button>
          ))}
        </div>
        {data ? (
          <TimelineRange />
        ) : (
          <Button size="sm" variant="outline" disabled>
            <Clock3 data-icon="inline-start" />
            {t('timeline.wholeMatch')}
            <ChevronDown data-icon="inline-end" />
          </Button>
        )}
      </div>
    </div>
  );
}
