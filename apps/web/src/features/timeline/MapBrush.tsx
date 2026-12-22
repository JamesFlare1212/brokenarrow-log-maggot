import { useId, useRef, type PointerEvent } from 'react';
import type { Grid, LossArea, MapPoint, MapSelection } from './density';

export const mapScale = 48;
type MapPointer = PointerEvent<SVGSVGElement>;

function mapPoint(event: MapPointer, grid: Grid, snap: boolean) {
  const transform = event.currentTarget.getScreenCTM();
  if (!transform) return null;
  const local = new DOMPoint(event.clientX, event.clientY).matrixTransform(transform.inverse());
  const point = grid.unproject(local.x / mapScale, local.y / mapScale);
  if (!snap || event.altKey) return point;
  let closest = point;
  let distance = (14 * grid.step) / (mapScale * transform.a);
  for (const objective of grid.objectives) {
    const d = Math.hypot(point.x - objective.x, point.z - objective.z);
    if (d <= distance) {
      closest = objective;
      distance = d;
    }
  }
  return closest;
}

export function useMapPointer({
  grid,
  focus,
  objectives,
  width,
  setFocus,
  setHover,
  setDraft,
}: {
  grid: Grid;
  focus: LossArea;
  objectives: boolean;
  width: number;
  setFocus: (point: MapPoint, strokes?: MapPoint[][]) => void;
  setHover: (point: MapPoint | null) => void;
  setDraft: (value: MapSelection | null) => void;
}) {
  const drag = useRef<{
    id: number;
    x: number;
    y: number;
    previous: MapPoint[][];
    points: MapPoint[];
  } | null>(null);
  function sample(event: MapPointer, finish: boolean) {
    const active = drag.current;
    if (!active || event.pointerId !== active.id) return;
    const point = mapPoint(event, grid, false);
    if (!point) return;
    const distance = Math.hypot(event.clientX - active.x, event.clientY - active.y);
    if (active.points.length === 1 && distance < 4) return;
    if (!finish && distance < 1.5) return;
    if (distance > 0) active.points.push(point);
    active.x = event.clientX;
    active.y = event.clientY;
    return { center: point, strokes: [...active.previous, active.points.slice()] };
  }
  function cancel(event: MapPointer) {
    if (drag.current?.id !== event.pointerId) return;
    drag.current = null;
    setDraft(null);
  }
  return {
    onPointerDown(event: MapPointer) {
      if (!event.isPrimary || event.button !== 0 || drag.current) return;
      const point = mapPoint(event, grid, false);
      if (!point) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      setHover(null);
      drag.current = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        previous: focus.strokes ?? [],
        points: [point],
      };
    },
    onPointerMove(event: MapPointer) {
      if (drag.current) {
        const next = sample(event, false);
        if (next) setDraft(next);
        return;
      }
      if (event.pointerType !== 'mouse' || width < 440 || event.buttons !== 0) return;
      const point = mapPoint(event, grid, objectives);
      setHover(
        point &&
          Math.hypot(point.x - focus.center.x, point.z - focus.center.z) >
            (grid.step * 3 * grid.columns) / width
          ? point
          : null,
      );
    },
    onPointerUp(event: MapPointer) {
      if (drag.current?.id !== event.pointerId) return;
      const stroke = sample(event, true);
      const point = stroke?.center ?? mapPoint(event, grid, objectives);
      cancel(event);
      if (point) setFocus(point, stroke?.strokes);
    },
    onPointerCancel: cancel,
    onLostPointerCapture: cancel,
    onPointerLeave: () => setHover(null),
  };
}

export function BrushOutline({
  grid,
  area,
  diameter,
  ratio,
}: {
  grid: Grid;
  area: LossArea;
  diameter: number;
  ratio: number;
}) {
  const id = useId().replaceAll(':', '');
  const path = area
    .strokes!.map(
      (stroke) =>
        'M' +
        stroke
          .map((point) => {
            const { x, y } = grid.project(point);
            return x * mapScale + ' ' + y * mapScale;
          })
          .join('L'),
    )
    .join(' ');
  const line = '#' + id + '-line';
  return (
    <g
      data-testid="map-selection"
      data-radius={area.radius}
      data-strokes={area.strokes!.length}
      data-value={area.value}
      data-count={area.events.length}
      pointerEvents="none"
      aria-hidden
      fill="none"
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      <defs>
        <path id={id + '-line'} d={path} />
        <mask id={id + '-edge'} maskUnits="userSpaceOnUse" x="0" y="0" width="100%" height="100%">
          <rect width="100%" height="100%" fill="white" />
          <use href={line} stroke="black" strokeWidth={diameter - 1.6 * ratio} />
        </mask>
      </defs>
      <use href={line} stroke="#fff" strokeOpacity=".13" strokeWidth={diameter} />
      <g mask={'url(#' + id + '-edge)'}>
        <use href={line} stroke="#09111e" strokeOpacity=".85" strokeWidth={diameter + 4 * ratio} />
        <use href={line} stroke="white" strokeWidth={diameter + 1.6 * ratio} />
      </g>
    </g>
  );
}
