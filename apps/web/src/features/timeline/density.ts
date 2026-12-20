import type { ReplayPosition, TimelineData } from '@ba/contracts';
import { heatContrast, magnitude, type ScaleMode } from './scales';
import maps from './map-reference.json';
import { clamp, type Death } from './model';

export type LocatedDeath = Death & { position: ReplayPosition };
export function located(event: Death): event is LocatedDeath {
  return event.position !== null;
}
const refs: Record<
  string,
  { slug: string; width: number; height: number; points: { name: string; x: number; z: number }[] }
> = maps;
export function battlefieldGrid(data: TimelineData, events: LocatedDeath[]) {
  const scene = Object.hasOwn(refs, data.mapName) ? refs[data.mapName] : undefined;
  const objectives =
    scene && data.ranked && scene.points.length === data.objectiveCount ? scene.points : [];
  let x0 = 0,
    z0 = 0,
    x1 = scene?.width ?? 0,
    z1 = scene?.height ?? 0;
  for (const {
    position: { x, z },
  } of events) {
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    z0 = Math.min(z0, z);
    z1 = Math.max(z1, z);
  }
  const step = Math.max(750, Math.ceil(Math.max(x1 - x0, z1 - z0) / 18 / 250) * 250);
  const left = Math.floor(x0 / step) * step,
    top = Math.ceil(z1 / step) * step;
  const columns = Math.max(1, Math.ceil((x1 - left) / step)),
    rows = Math.max(1, Math.ceil((top - z0) / step));
  const project = (point: { x: number; z: number }) => ({
    x: (point.x - left) / step,
    y: (top - point.z) / step,
  });
  const label = (col: number, row: number) => String.fromCharCode(65 + col) + (row + 1);
  const cell = (point: { x: number; z: number }) => {
    const { x, y } = project(point);
    return label(clamp(Math.floor(x), 0, columns - 1), clamp(Math.floor(y), 0, rows - 1));
  };
  const corner = scene && project({ x: 0, z: scene.height });
  const image =
    scene && corner
      ? {
          left: corner.x / columns,
          top: corner.y / rows,
          width: scene.width / (step * columns),
          height: scene.height / (step * rows),
        }
      : undefined;
  return { left, top, columns, rows, step, objectives, scene, project, label, cell, image };
}
export type Grid = ReturnType<typeof battlefieldGrid>;
export function cellsFor(grid: Grid, events: LocatedDeath[]) {
  const cells = new Map<
    string,
    {
      key: string;
      col: number;
      row: number;
      events: LocatedDeath[];
      value: number;
      alpha: number;
      bravo: number;
    }
  >();
  for (const event of events) {
    const key = grid.cell(event.position);
    const cell = cells.get(key) ?? {
      key,
      col: key.charCodeAt(0) - 65,
      row: Number(key.slice(1)) - 1,
      events: [],
      value: 0,
      alpha: 0,
      bravo: 0,
    };
    cell.events.push(event);
    cell.value += event.victim.cost;
    if (event.victim.team === 0) cell.alpha += event.victim.cost;
    else cell.bravo += event.victim.cost;
    cells.set(key, cell);
  }
  return [...cells.values()].sort((a, b) => b.value - a.value || b.events.length - a.events.length);
}

export function density(grid: Grid, events: LocatedDeath[]) {
  const resolution = 32;
  const width = grid.columns * resolution,
    height = grid.rows * resolution;
  const field = new Float32Array(width * height);
  const sigma = resolution * 0.33,
    radius = Math.ceil(sigma * 3);
  for (const event of events) {
    const pos = grid.project(event.position);
    const x = Math.round(pos.x * resolution),
      y = Math.round(pos.y * resolution);
    for (let row = Math.max(y - radius, 0); row <= Math.min(y + radius, height - 1); row++) {
      const base = row * width;
      const scale = event.victim.cost * Math.exp(-((row - y) ** 2) / (2 * sigma * sigma));
      for (let col = Math.max(0, x - radius); col <= Math.min(x + radius, width - 1); col++)
        field[base + col]! += scale * Math.exp(-((col - x) ** 2) / (2 * sigma * sigma));
    }
  }
  let peak = 0;
  for (const value of field) peak = Math.max(value, peak);
  return { field, width, height, peak };
}

export const ramp = [
  '#233853',
  '#08809b',
  '#26bfbd',
  '#c7e678',
  '#ffcc47',
  '#ff7739',
  '#fa3822',
  '#fff0c0',
];
export function paintDensity(
  ctx: CanvasRenderingContext2D,
  heat: ReturnType<typeof density>,
  ceiling: number,
  mode: ScaleMode,
) {
  const { width, height, field } = heat;
  const pixels = ctx.createImageData(width, height);
  const palette = ramp.map((color) => [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16)));
  for (let i = 0; i < field.length; i++) {
    const t = magnitude(field[i]!, ceiling, mode, heatContrast);
    const v = t * (ramp.length - 1),
      a = Math.min(ramp.length - 2, Math.floor(v)),
      ratio = v - a;
    for (let c = 0; c < 3; c++)
      pixels.data[4 * i + c] = palette[a]![c]! * (1 - ratio) + palette[a + 1]![c]! * ratio;
    pixels.data[4 * i + 3] = Math.round(235 * (0.87 * (1 - Math.exp(-6 * t)) + 0.13 * t));
  }
  ctx.putImageData(pixels, 0, 0);
}
