import { createContext, useContext, useEffect, useRef } from 'react';
import type { AnalyticsSection, Bridge } from '@ba/contracts';
import { usePanelVisible } from './panel-visibility';

export const AnalyticsBridge = createContext<Bridge | null>(null);

export function useAnalyticsSection(section: AnalyticsSection | null) {
  const api = useContext(AnalyticsBridge);
  const visible = usePanelVisible();
  const previous = useRef<AnalyticsSection | null>(null);
  useEffect(() => {
    const current = api && visible ? section : null;
    if (previous.current === current) return;
    previous.current = current;
    if (api && current)
      void api.invoke('diagnostics.report', { type: 'section', section: current }).catch(() => {});
  }, [api, visible, section]);
}

export function SectionView({ section }: { section: AnalyticsSection }) {
  useAnalyticsSection(section);
  return null;
}
