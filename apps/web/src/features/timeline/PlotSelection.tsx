import { useRef, useState, type PointerEvent } from 'react';
import { clamp, clock, type TimeRange } from './model';

export function useBrush(
  range: TimeRange,
  left: number,
  width: number,
  seek: (second: number) => void,
  zoom: (r: TimeRange) => void,
  hover: (second: number | null) => void,
) {
  const start = useRef<{ x: number; time: number; id: number } | null>(null);
  const [brush, setBrush] = useState<TimeRange | null>(null);
  function point(event: PointerEvent<SVGRectElement>) {
    const svg = event.currentTarget.ownerSVGElement!;
    const x =
      ((event.clientX - svg.getBoundingClientRect().left) * svg.viewBox.baseVal.width) /
      svg.getBoundingClientRect().width;
    return clamp(
      Math.round(range.start + clamp((x - left) / width, 0, 1) * (range.end - range.start)),
      range.start,
      range.end,
    );
  }
  function dragged(event: PointerEvent<SVGRectElement>) {
    const anchor = start.current;
    if (!anchor || anchor.id !== event.pointerId || Math.abs(anchor.x - event.clientX) < 6)
      return null;
    const time = point(event);
    return Math.abs(anchor.time - time) >= 2
      ? { start: Math.min(anchor.time, time), end: Math.max(anchor.time, time) }
      : null;
  }
  const cancel = () => {
    setBrush(null);
    start.current = null;
  };
  return {
    brush,
    label: brush ? clock(brush.start) + '–' + clock(brush.end) : null,
    handlers: {
      onPointerDown: (e: PointerEvent<SVGRectElement>) => {
        if (e.button !== 0 || !e.isPrimary) return;
        start.current = { x: e.clientX, time: point(e), id: e.pointerId };
        e.currentTarget.setPointerCapture?.(e.pointerId);
      },
      onPointerMove: (e: PointerEvent<SVGRectElement>) => {
        if (start.current) setBrush(dragged(e));
        else if (e.pointerType !== 'touch') hover(point(e));
      },
      onPointerLeave: () => hover(null),
      onPointerUp: (e: PointerEvent<SVGRectElement>) => {
        if (start.current?.id !== e.pointerId) return;
        const next = dragged(e);
        cancel();
        hover(null);
        if (next) zoom(next);
        else seek(point(e));
      },
      onPointerCancel: cancel,
      onLostPointerCapture: cancel,
    },
  };
}
