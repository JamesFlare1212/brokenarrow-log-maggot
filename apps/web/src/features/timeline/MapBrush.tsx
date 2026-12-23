import { memo, useId, useRef, type PointerEvent } from 'react';
import {
  paintSelection,
  type Grid,
  type LossArea,
  type MapPoint,
  type MapSelection,
  type MapStroke,
} from './density';

export const mapScale = 48;
type MapPointer = PointerEvent<SVGSVGElement>;

function mapPoint(event: MapPointer, grid: Grid) {
  const transform = event.currentTarget.getScreenCTM();
  if (!transform) return null;
  const local = new DOMPoint(event.clientX, event.clientY).matrixTransform(transform.inverse());
  return grid.unproject(local.x / mapScale, local.y / mapScale);
}

export function snapObjective(grid: Grid, point: MapPoint, width: number) {
  let closest = point;
  let distance = (14 * grid.step * grid.columns) / width;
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
  base,
  radius,
  eraser,
  objectives,
  commit,
  setHover,
  setDraft,
}: {
  grid: Grid;
  base: MapSelection;
  radius: number;
  eraser: boolean;
  objectives: boolean;
  commit: (area: MapSelection) => void;
  setHover: (point: MapPoint | null) => void;
  setDraft: (value: MapSelection | null) => void;
}) {
  const drag = useRef<{
    id: number;
    x: number;
    y: number;
    base: MapSelection;
    stroke: MapStroke;
  } | null>(null);
  function sample(event: MapPointer, finish: boolean) {
    const active = drag.current;
    if (!active || event.pointerId !== active.id) return;
    const { points } = active.stroke;
    const distance = Math.hypot(event.clientX - active.x, event.clientY - active.y);
    const dab = points.length === 1 && distance < 4;
    if (!finish && (dab || distance < 1.5)) return;
    const point = mapPoint(event, grid);
    if (!point) return;
    if (dab)
      points[0] =
        objectives && !event.shiftKey
          ? snapObjective(grid, point, event.currentTarget.getBoundingClientRect().width)
          : point;
    else if (distance > 0) points.push(point);
    active.x = event.clientX;
    active.y = event.clientY;
    return paintSelection(active.base, { ...active.stroke, points: points.slice() });
  }
  function cancel(event?: MapPointer) {
    if (!drag.current || (event && drag.current.id !== event.pointerId)) return;
    drag.current = null;
    setDraft(null);
  }
  return {
    drag,
    cancel,
    handlers: {
      onPointerDown(event: MapPointer) {
        if (!event.isPrimary || event.button !== 0 || drag.current) return;
        const point = mapPoint(event, grid);
        if (!point) return;
        event.currentTarget.focus({ preventScroll: true });
        event.currentTarget.setPointerCapture(event.pointerId);
        setHover(null);
        drag.current = {
          id: event.pointerId,
          x: event.clientX,
          y: event.clientY,
          base,
          stroke: { radius, erase: eraser || event.altKey, points: [point] },
        };
      },
      onPointerMove(event: MapPointer) {
        if (drag.current) {
          const next = sample(event, false);
          if (next) setDraft(next);
          return;
        }
        if (event.pointerType !== 'mouse' || event.buttons !== 0) return;
        setHover(mapPoint(event, grid));
      },
      onPointerUp(event: MapPointer) {
        if (drag.current?.id !== event.pointerId) return;
        const next = sample(event, true);
        cancel(event);
        if (next) commit(next);
      },
      onPointerCancel: cancel,
      onLostPointerCapture: cancel,
      onPointerLeave: () => setHover(null),
      onBlur: () => {
        setHover(null);
        cancel();
      },
    },
  };
}

const Stroke = memo(function Stroke({ grid, stroke }: { grid: Grid; stroke: MapStroke }) {
  const r = (mapScale * stroke.radius) / grid.step;
  const color = stroke.erase ? 'black' : 'white';
  const points = stroke.points.map((point) => {
    const { x, y } = grid.project(point);
    return [x * mapScale, y * mapScale];
  });
  if (points.length === 1)
    return <circle cx={points[0]![0]} cy={points[0]![1]} r={r} fill={color} />;
  return <polyline points={points.join(' ')} stroke={color} strokeWidth={r * 2} />;
});

export function BrushOutline({ grid, area, ratio }: { grid: Grid; area: LossArea; ratio: number }) {
  const id = useId().replaceAll(':', '');
  if (!area.full && !area.strokes?.length) return null;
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
        <mask id={id} maskUnits="userSpaceOnUse" x="0" y="0" width="100%" height="100%">
          {area.full && <rect width="100%" height="100%" fill="white" />}
          {area.strokes!.map((stroke, i) => (
            <Stroke key={i} stroke={stroke} grid={grid} />
          ))}
        </mask>
        <filter id={id + '-edge'} colorInterpolationFilters="sRGB">
          <feMorphology in="SourceAlpha" operator="dilate" radius={ratio} result="outer" />
          <feMorphology in="SourceAlpha" operator="erode" radius={ratio} result="inner" />
          <feComposite in="outer" in2="inner" operator="out" result="border" />
          <feFlood floodColor="white" />
          <feComposite in2="border" operator="in" result="outline" />
          <feDropShadow
            in="outline"
            dx="0"
            dy="0"
            stdDeviation={ratio}
            floodColor="#09111e"
            result="shadow"
          />
          <feComponentTransfer in="SourceGraphic">
            <feFuncA type="linear" slope=".13" />
          </feComponentTransfer>
          <feMerge>
            <feMergeNode />
            <feMergeNode in="shadow" />
          </feMerge>
        </filter>
      </defs>
      <g filter={'url(#' + id + '-edge)'}>
        <rect width="100%" height="100%" fill="white" mask={'url(#' + id + ')'} />
      </g>
    </g>
  );
}
