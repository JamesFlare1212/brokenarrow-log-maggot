import { useApp } from '@/app/state';
import { useI18n } from '@/hooks/useI18n';
import { useIsMobile } from '@/hooks/use-mobile';
import { Icon } from '@/components/Icon';
import { useEffect, useLayoutEffect, useRef } from 'react';
import { ArrowUp as faArrowUp, ArrowDown as faArrowDown, RotateCcw } from 'lucide-react';
import { SIDEBAR_WIDTH_LIMITS, type PublicConfig } from '@ba/contracts';
import { Button } from '@/components/ui';
import { TooltipButton } from '@/components/Tooltip';
import { Item, ItemContent, ItemTitle, ItemActions } from '@/components/ui/item';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { Slider } from '@/components/ui/slider';
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from '@/components/ui/field';
import { cn } from '@/lib/utils';
import { panelLabelKey } from '@/lib/navigation';
import { SettingsSection } from './SettingsSection';
export function NavigationSettings() {
  const { settings, state, recordingRetired } = useApp();
  const { t } = useI18n();
  const orderButtonSize = useIsMobile() ? 'icon-lg' : 'icon-sm';
  const { change } = settings;
  const set = <K extends keyof PublicConfig>(key: K, value: PublicConfig[K]) =>
    change({ [key]: value });
  const draft = settings.draft ?? state.config;
  const panelOrder = recordingRetired
    ? draft.panelOrder.filter((panel) => panel !== 'replays')
    : draft.panelOrder;
  const orderList = useRef<HTMLOListElement>(null),
    orderFocus = useRef<HTMLButtonElement | null>(null),
    orderPositions = useRef(new Map<string, number>()),
    orderAnimations = useRef<Animation[]>([]);
  useLayoutEffect(() => {
    const button = orderFocus.current;
    orderFocus.current = null;
    if (button?.isConnected && !button.disabled) button.focus({ preventScroll: true });
  }, [draft.panelOrder]);
  useLayoutEffect(() => {
    const positions = orderPositions.current;
    orderPositions.current = new Map();
    if (!positions.size) return;
    orderAnimations.current.forEach((animation) => animation.cancel());
    orderAnimations.current = [];
    const list = orderList.current;
    if (!list || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const styles = getComputedStyle(list);
    const movements = Array.from(list.children, (child) => {
      const row = child as HTMLElement;
      const previous = positions.get(row.dataset.panel!);
      return {
        row,
        offset: previous === undefined ? 0 : previous - row.getBoundingClientRect().top,
      };
    });
    orderAnimations.current = movements
      .filter(({ row, offset }) => offset !== 0 && typeof row.animate === 'function')
      .map(({ row, offset }) =>
        row.animate([{ transform: `translateY(${offset}px)` }, { transform: 'translateY(0)' }], {
          duration: Number.parseFloat(styles.getPropertyValue('--motion-normal')) || 220,
          easing: styles.getPropertyValue('--ease-out').trim() || 'ease-out',
        }),
      );
  }, [draft.panelOrder]);
  useEffect(() => () => orderAnimations.current.forEach((animation) => animation.cancel()), []);
  const move = (index: number, direction: number, button: HTMLElement) => {
    const order = [...panelOrder],
      other = index + direction;
    if (other < 0 || other >= order.length) return;
    const first = order[index],
      second = order[other];
    if (first && second) {
      const focusDirection = other === 0 ? 1 : other === order.length - 1 ? -1 : direction;
      orderFocus.current =
        button
          .closest('.panel-order-actions')
          ?.querySelector<HTMLButtonElement>(`[data-order-direction="${focusDirection}"]`) ?? null;
      orderPositions.current = new Map(
        Array.from(orderList.current?.children ?? [], (child) => [
          (child as HTMLElement).dataset.panel!,
          child.getBoundingClientRect().top,
        ]),
      );
      order[index] = second;
      order[other] = first;
      set('panelOrder', recordingRetired ? [...order, 'replays'] : order);
    }
  };
  return (
    <div className="flex min-h-full flex-col [&>section]:shrink-0">
      <SettingsSection title={t('sidebarSettings')} id="sidebar-heading">
        <div className="p-(--card-control-inset)">
          <FieldGroup>
            <Field
              orientation="horizontal"
              className="has-[>[data-slot=field-content]]:items-center grid grid-cols-[minmax(0,1fr)_min(47%,20rem)] items-center gap-6 @max-[31rem]/settings:grid-cols-1 @max-[31rem]/settings:gap-4"
            >
              <FieldContent className="min-w-0">
                <div className="flex items-center gap-1">
                  <FieldLabel id="sidebar-width-label" htmlFor="sidebar-width">
                    {t('sidebarWidth')}
                  </FieldLabel>
                  <TooltipButton
                    variant="ghost"
                    size="icon-xs"
                    aria-label={t('sidebarWidthReset')}
                    tooltip={t('sidebarWidthReset')}
                    disabled={draft.sidebarWidth === SIDEBAR_WIDTH_LIMITS.default}
                    onClick={() => change({ sidebarWidth: SIDEBAR_WIDTH_LIMITS.default })}
                  >
                    <RotateCcw data-icon="inline-start" aria-hidden="true" />
                  </TooltipButton>
                </div>
                <FieldDescription className="text-[0.8125rem]" id="sidebar-width-hint">
                  {t('sidebarWidthHint')}
                </FieldDescription>
              </FieldContent>
              <div className="flex min-w-0 items-center gap-3.5">
                <Badge variant="secondary" className="h-7 shrink-0 tabular-nums" aria-hidden="true">
                  {t('sidebarWidthPixels', { width: draft.sidebarWidth })}
                </Badge>
                <Slider
                  id="sidebar-width"
                  className="min-h-6"
                  min={SIDEBAR_WIDTH_LIMITS.min}
                  max={SIDEBAR_WIDTH_LIMITS.max}
                  step={1}
                  value={draft.sidebarWidth}
                  aria-labelledby="sidebar-width-label"
                  aria-describedby="sidebar-width-hint"
                  format={(width) => t('sidebarWidthPixels', { width })}
                  onValueChange={(value) => {
                    change({ sidebarWidth: value }, 180);
                  }}
                />
              </div>
            </Field>
          </FieldGroup>
        </div>
      </SettingsSection>
      <div aria-hidden="true" className="min-h-6 max-h-9 flex-1" />
      <SettingsSection
        title={t('panelOrder')}
        id="navigation-order-heading"
        actions={
          <div className="ml-auto flex shrink-0 items-center gap-3" aria-hidden="true">
            <span className="w-8 text-center text-xs text-muted-foreground">
              {t('navigationVisibleLabel')}
            </span>
            <span className="w-[calc(2*var(--control-compact)+--spacing(0.5))] viewport-max-767:w-[calc(2*var(--control-large)+--spacing(0.5))] text-center text-xs text-muted-foreground">
              {t('navigationOrderLabel')}
            </span>
          </div>
        }
      >
        <ol className="panel-order flex flex-col divide-y divide-foreground/8" ref={orderList}>
          {panelOrder.map((panel, index) => (
            <li key={panel} data-panel={panel} data-hidden={draft.hiddenPanels.includes(panel)}>
              <Item
                className="panel-order-row min-h-12 flex-nowrap gap-3 border-0 px-(--card-text-inset) py-1"
                size="sm"
              >
                <ItemContent className="min-w-0">
                  <ItemTitle className="block w-full line-clamp-none">
                    <span className="panel-order-label grid min-w-0 grid-cols-[1.25rem_minmax(0,_1fr)] items-center gap-3 @max-[23rem]/settings:block">
                      <small
                        className="text-xs text-muted-foreground tabular-nums @max-[23rem]/settings:hidden"
                        aria-hidden="true"
                      >
                        {String(index + 1).padStart(2, '0')}
                      </small>
                      <span
                        className={cn(
                          'wrap-anywhere',
                          draft.hiddenPanels.includes(panel) && 'text-muted-foreground',
                        )}
                      >
                        {t(panelLabelKey(panel))}
                      </span>
                    </span>
                  </ItemTitle>
                </ItemContent>
                <ItemActions>
                  <div className="panel-order-actions flex shrink-0 items-center gap-3">
                    <Switch
                      id={`navigation-visible-${panel}`}
                      aria-label={t('showInNavigation') + ' ' + t(panelLabelKey(panel))}
                      checked={!draft.hiddenPanels.includes(panel)}
                      onCheckedChange={(visible) =>
                        set(
                          'hiddenPanels',
                          visible
                            ? draft.hiddenPanels.filter((hidden) => hidden !== panel)
                            : [...draft.hiddenPanels, panel],
                        )
                      }
                    />
                    <div className="flex items-center gap-0.5">
                      <Button
                        variant="ghost"
                        size={orderButtonSize}
                        disabled={index === 0}
                        data-order-direction={-1}
                        aria-label={t('moveUp') + ' ' + t(panelLabelKey(panel))}
                        onClick={(event) => move(index, -1, event.currentTarget)}
                      >
                        <Icon icon={faArrowUp} size={16} />
                      </Button>
                      <Button
                        variant="ghost"
                        size={orderButtonSize}
                        disabled={index === panelOrder.length - 1}
                        data-order-direction={1}
                        aria-label={t('moveDown') + ' ' + t(panelLabelKey(panel))}
                        onClick={(event) => move(index, 1, event.currentTarget)}
                      >
                        <Icon icon={faArrowDown} size={16} />
                      </Button>
                    </div>
                  </div>
                </ItemActions>
              </Item>
            </li>
          ))}
        </ol>
      </SettingsSection>
    </div>
  );
}
