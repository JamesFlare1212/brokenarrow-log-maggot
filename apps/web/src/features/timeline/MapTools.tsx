import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import {
  Brush,
  Eraser,
  Keyboard,
  Redo2,
  SquareX,
  SquareDashedMousePointer,
  Undo2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover';
import { segmentedControlClasses } from '@/lib/surfaces';
import { cn } from '@/lib/utils';
import { radiusStep, type MapPoint, type MapSelection } from './density';
import { clamp } from './model';
import { useTimeline } from './presentation';

type Action = 'undo' | 'redo' | 'all' | 'clear';
function shortcut(event: KeyboardEvent): Action | undefined {
  if (event.altKey || event.nativeEvent.isComposing) return;
  if (event.ctrlKey || event.metaKey) {
    switch (event.key.toLowerCase()) {
      case 'z':
        return event.shiftKey ? 'redo' : 'undo';
      case 'y':
        return 'redo';
      case 'a':
        return 'all';
      case 'd':
        return 'clear';
    }
  } else if (event.key === 'Backspace' || event.key === 'Delete') return 'clear';
}

export function useBrushEditor(automaticCenter: MapPoint | undefined, maximum: number) {
  const { prefs, mapScope, setSelected } = useTimeline();
  const history = mapScope ? prefs.scopedArea : prefs.area;
  const [radius, setRadius] = prefs.mapRadius;
  const [eraser, setEraser] = useState(false);
  const [alt, setAlt] = useState(false);
  const [shift, setShift] = useState(false);
  const [draft, setDraft] = useState<MapSelection | null>(null);
  const surface = useRef<SVGSVGElement>(null);
  const erase = draft?.strokes?.at(-1)?.erase ?? (eraser || alt);
  const base =
    history.current ?? (automaticCenter && { center: automaticCenter, radius, automatic: true });
  const target = draft ?? base;
  useEffect(() => {
    const modifier = (e: globalThis.KeyboardEvent) => {
      setAlt(e.altKey);
      setShift(e.shiftKey);
    };
    const reset = () => {
      setAlt(false);
      setShift(false);
    };
    window.addEventListener('keydown', modifier);
    window.addEventListener('keyup', modifier);
    window.addEventListener('blur', reset);
    return () => {
      window.removeEventListener('keydown', modifier);
      window.removeEventListener('keyup', modifier);
      window.removeEventListener('blur', reset);
    };
  }, []);
  const commit = (next: MapSelection) => {
    if (!base || next === base) return;
    history.commit(base, next);
    setSelected(null);
  };
  const adjustRadius = (delta: number) => {
    if (!base || draft) return;
    const next = clamp(radius + delta, radiusStep, maximum);
    if (next === radius) return;
    if (!base.strokes) history.replace(erase ? base : { ...base, radius: next });
    setRadius(next);
  };
  const disabled = {
    undo: !history.undo,
    redo: !history.redo,
    all: !!base?.full && !base.strokes?.length,
    clear: base?.strokes?.length === 0 && !base.full,
  };
  const perform = (action: Action) => {
    if (!base || draft || disabled[action]) return;
    if (action === 'undo' || action === 'redo') {
      const next = history[action]!;
      history.move(action);
      const size = next.radius ?? next.strokes?.at(-1)?.radius;
      if (size) setRadius(size);
      setSelected(null);
    } else {
      if (action === 'clear') setEraser(false);
      commit({ center: base.center, full: action === 'all', strokes: [] });
    }
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.defaultPrevented || !event.currentTarget.contains(event.target as Node)) return;
    if (
      (event.target as Element).closest(
        'input, textarea, select, [contenteditable], [role="textbox"]',
      )
    )
      return;
    const action = shortcut(event);
    if (!action) return;
    event.preventDefault();
    event.stopPropagation();
    if (!event.repeat || action === 'undo' || action === 'redo') perform(action);
  };
  return {
    surface,
    base,
    target,
    draft,
    setDraft,
    erase,
    shift,
    eraser,
    setEraser,
    commit,
    adjustRadius,
    disabled,
    perform,
    onKeyDown,
  };
}

export type BrushEditor = ReturnType<typeof useBrushEditor>;

export function BrushHelp() {
  const { t } = useTimeline();
  const keys = [
    [t('timeline.mapErase'), 'Alt'],
    [t('timeline.unsnap'), 'Shift'],
    [t('timeline.radius'), t('timeline.brushWheel')],
    [t('timeline.brushMove'), '← ↑ ↓ →'],
    [t('timeline.brushApply'), 'Space / Enter'],
    [t('timeline.brushCancel'), 'Esc'],
    [t('timeline.mapUndo'), 'Ctrl+Z'],
    [t('timeline.mapRedo'), 'Ctrl+Shift+Z / Ctrl+Y'],
    [t('timeline.mapAll'), 'Ctrl+A'],
    [t('timeline.mapClear'), 'Backspace / Del / Ctrl+D'],
  ] as const;
  return (
    <Popover>
      <PopoverTrigger
        render={<Button size="icon-xs" variant="ghost" className="text-muted-foreground" />}
        aria-label={t('timeline.brushKeys')}
        title={t('timeline.brushKeys')}
      >
        <Keyboard />
      </PopoverTrigger>
      <PopoverContent className="max-h-[80dvh] w-80 max-w-[calc(100vw-2rem)] gap-2 overflow-y-auto">
        <PopoverTitle>{t('timeline.brushKeys')}</PopoverTitle>
        <p className="text-xs leading-relaxed text-muted-foreground">
          {t('timeline.brushInstructions')}
        </p>
        <dl className="divide-y divide-border text-xs">
          {keys.map(([action, key]) => (
            <div key={action} className="flex items-baseline justify-between gap-2 py-1.5">
              <dt>{action}</dt>
              <dd className="text-right text-muted-foreground">
                <kbd className="font-sans">{key}</kbd>
              </dd>
            </div>
          ))}
        </dl>
      </PopoverContent>
    </Popover>
  );
}

export function BrushTools({ editor }: { editor: BrushEditor }) {
  const { t } = useTimeline();
  const actions = [
    ['undo', Undo2, t('timeline.mapUndo'), 'Ctrl+Z'],
    ['redo', Redo2, t('timeline.mapRedo'), 'Ctrl+Shift+Z'],
    ['all', SquareDashedMousePointer, t('timeline.mapAll'), 'Ctrl+A'],
    ['clear', SquareX, t('timeline.mapClear'), 'Backspace'],
  ] as const;
  return (
    <div
      role="group"
      aria-label={t('timeline.mapTools')}
      className={cn(segmentedControlClasses, 'inline-flex')}
    >
      {([false, true] as const).map((remove) => {
        const label = t(remove ? 'timeline.mapErase' : 'timeline.mapPaint');
        const active = remove === editor.erase;
        return (
          <Button
            key={label}
            size="icon-xs"
            variant={active ? 'secondary' : 'ghost'}
            aria-label={label}
            title={remove ? label + ' · Alt' : label}
            aria-pressed={active}
            disabled={!editor.base}
            onClick={() => editor.setEraser(remove)}
          >
            {remove ? <Eraser /> : <Brush />}
          </Button>
        );
      })}
      <span aria-hidden className="mx-1 h-3.5 w-px bg-border" />
      {actions.map(([action, Icon, label, keys]) => (
        <Button
          key={action}
          size="icon-xs"
          variant="ghost"
          aria-label={label}
          title={label + ' · ' + keys}
          aria-keyshortcuts={keys.replace('Ctrl', 'Control')}
          disabled={!editor.base || editor.disabled[action]}
          onClick={() => {
            editor.perform(action);
            editor.surface.current?.focus({ preventScroll: true });
          }}
        >
          <Icon />
        </Button>
      ))}
    </div>
  );
}
