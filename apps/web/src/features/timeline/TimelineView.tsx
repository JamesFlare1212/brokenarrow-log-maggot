import { useAnalyticsSection } from '@/app/analytics';
import { useEffect, useLayoutEffect, useRef } from 'react';
import type { TimelineData } from '@ba/contracts';
import { ArrowLeft, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent } from '@/components/ui/tabs';
import { useI18n } from '@/hooks/useI18n';
import { useReplayState } from './presentation';
import { ReplayContext } from './replay-context';
import { type ReplayTarget, type View } from './model';
import { scrollToElement } from './scroll';
import { TimelineToolbar } from './TimelineToolbar';
import { TimelinePlot } from './TimelinePlot';
import { Lifetimes } from './Lifetimes';
import { Efficiency } from './Efficiency';
import { Settlement, UnitDialog } from './Settlement';
import { Battlefield } from './Battlefield';

export function TimelineView({
  data,
  scrollContainer,
  onRetry,
  pending = false,
  initialTarget,
}: {
  data: TimelineData;
  scrollContainer?: HTMLElement | null;
  onRetry?: () => void;
  pending?: boolean;
  initialTarget?: ReplayTarget;
}) {
  const ctx = useReplayState(data, typeof initialTarget === 'number' ? initialTarget : undefined);
  const applied = useRef(false);
  useLayoutEffect(() => {
    if (applied.current || typeof initialTarget !== 'object') return;
    const unit = ctx.index.units.get(initialTarget.unitId);
    if (!unit) return;
    applied.current = true;
    ctx.locate(unit, initialTarget.view, ctx.range);
  }, [initialTarget, ctx]);
  const { view, setView, scale, setScale } = ctx;
  useAnalyticsSection(
    typeof initialTarget === 'object' &&
      !applied.current &&
      ctx.index.units.has(initialTarget.unitId)
      ? null
      : `timeline_${view}`,
  );
  const { t } = useI18n();
  const root = useRef<HTMLDivElement>(null);
  const previous = useRef(view);
  useEffect(() => {
    if (previous.current === view) return;
    previous.current = view;
    const el = root.current;
    if (el && el.getBoundingClientRect().top < (scrollContainer?.getBoundingClientRect().top ?? 0))
      scrollToElement(el, scrollContainer, 8, 'start');
  }, [view, scrollContainer]);
  const missing = data.sorties.filter((u) => u.refunded && u.returnedAt === null).length;
  const fetching = pending || data.streamStatus === 'deferred';
  return (
    <ReplayContext.Provider value={ctx}>
      <div
        ref={root}
        className="@container/replay min-w-0"
        data-testid="replay-analysis"
        data-scale={scale}
      >
        <Tabs value={view} onValueChange={(v) => setView(v as View)} className="min-w-0 gap-3.5">
          <TimelineToolbar
            data={data}
            view={view}
            scale={scale}
            setScale={setScale}
            fetching={fetching}
            missing={missing}
          />
          {view !== 'overview' && ((ctx.origin && !ctx.mapScope) || ctx.relaxed.length > 0) && (
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              {ctx.origin && !ctx.mapScope && (
                <Button size="sm" variant="outline" onClick={() => setView('overview')}>
                  <ArrowLeft />
                  {t('timeline.backToMoment')}
                </Button>
              )}
              {ctx.relaxed.length > 0 && (
                <>
                  <span role="status">
                    {t('timeline.relaxed', {
                      filters: ctx.relaxed.map((k) => t('timeline.' + k)).join(' · '),
                    })}
                  </span>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label={t('close')}
                    onClick={() => ctx.setRelaxed([])}
                  >
                    <X />
                  </Button>
                </>
              )}
            </div>
          )}
          <TabsContent key={view} value={view} className="min-w-0">
            {view === 'overview' && <TimelinePlot missing={missing} />}
            {view === 'life' && <Lifetimes scrollContainer={scrollContainer} />}
            {view === 'scatter' && <Efficiency />}
            {view === 'settlement' && <Settlement />}
            {view === 'map' && <Battlefield pending={fetching} onRetry={onRetry} />}
          </TabsContent>
        </Tabs>
        <UnitDialog />
      </div>
    </ReplayContext.Provider>
  );
}
