import { useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react';

type Modifiers = Pick<MouseEvent, 'shiftKey' | 'ctrlKey' | 'metaKey'>;
type Drag = {
  pointer: number;
  start: number;
  x: number;
  y: number;
  original: Set<number>;
  cells: DOMRect[];
  bounds: DOMRect;
  toggle: boolean;
  add: boolean;
  active: boolean;
};

function range(from: number, to: number) {
  return Array.from({ length: Math.abs(to - from) + 1 }, (_, i) => Math.min(from, to) + i);
}

export function useMatrixSelection(count: number, columns: number, initial: number) {
  const [selected, setSelected] = useState(() => new Set([initial]));
  const anchor = useRef(initial);
  const drag = useRef<Drag | null>(null);
  const suppressClick = useRef(false);
  const [preview, setPreview] = useState<Set<number> | null>(null);
  const [box, setBox] = useState<{
    left: number;
    top: number;
    width: number;
    height: number;
  } | null>(null);

  function choose(index: number, e: Modifiers) {
    const toggle = e.ctrlKey || e.metaKey;
    if (e.shiftKey) {
      const span = range(anchor.current, index);
      setSelected(new Set(toggle ? [...selected, ...span] : span));
      return;
    }
    anchor.current = index;
    const next = new Set(toggle ? selected : []);
    if (next.has(index)) next.delete(index);
    else next.add(index);
    setSelected(next);
  }

  function all() {
    setSelected(new Set(range(0, count - 1)));
  }

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const grid = e.currentTarget;
    const current = Number(
      (e.target as HTMLElement).closest<HTMLElement>('[data-pair]')?.dataset.pair,
    );
    const ctrl = e.ctrlKey || e.metaKey;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      if (drag.current) cancel();
      else setSelected(new Set());
      return;
    }
    if (drag.current) return;
    if (ctrl && e.key.toLowerCase() === 'a') {
      e.preventDefault();
      all();
      return;
    }
    if (!Number.isInteger(current)) return;
    if (e.key === ' ' && (ctrl || e.shiftKey)) {
      e.preventDefault();
      if (!e.repeat) choose(current, e);
      return;
    }
    const col = current % columns;
    let index = current;
    switch (e.key) {
      case 'ArrowLeft':
        if (col) index--;
        break;
      case 'ArrowRight':
        if (col < columns - 1) index++;
        break;
      case 'ArrowUp':
        if (index >= columns) index -= columns;
        break;
      case 'ArrowDown':
        if (index + columns < count) index += columns;
        break;
      case 'Home':
        index = ctrl ? 0 : current - col;
        break;
      case 'End':
        index = ctrl ? count - 1 : current - col + columns - 1;
        break;
      default:
        return;
    }
    e.preventDefault();
    grid.querySelectorAll<HTMLButtonElement>('[data-pair]')[index]?.focus();
    if (!ctrl || e.shiftKey) choose(index, e);
  }

  function onPointerDown(e: PointerEvent<HTMLDivElement>) {
    if (!e.isPrimary || e.button !== 0) return;
    suppressClick.current = false;
    if (e.pointerType === 'touch') return;
    const grid = e.currentTarget;
    const cell = (e.target as Element).closest<HTMLButtonElement>('[data-pair]');
    const cells = Array.from(grid.querySelectorAll<HTMLButtonElement>('[data-pair]'), (el) =>
      el.getBoundingClientRect(),
    );
    const first = cells[0];
    if (!first || (!cell && (e.clientX < first.left - 4 || e.clientY < first.top - 4))) return;
    (cell ?? grid).setPointerCapture(e.pointerId);
    drag.current = {
      pointer: e.pointerId,
      start: Number(cell?.dataset.pair),
      x: e.clientX,
      y: e.clientY,
      original: selected,
      cells,
      bounds: grid.getBoundingClientRect(),
      toggle: e.ctrlKey || e.metaKey,
      add: e.shiftKey,
      active: false,
    };
  }

  function onPointerMove(e: PointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (!d || e.pointerId !== d.pointer) return;
    if (!d.active && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 4) return;
    d.active = true;
    suppressClick.current = true;
    const x = Math.max(d.bounds.left, Math.min(e.clientX, d.bounds.right));
    const y = Math.max(d.bounds.top, Math.min(e.clientY, d.bounds.bottom));
    const left = Math.min(d.x, x),
      top = Math.min(d.y, y);
    const right = Math.max(d.x, x),
      bottom = Math.max(d.y, y);
    setBox({
      left: left - d.bounds.left,
      top: top - d.bounds.top,
      width: right - left,
      height: bottom - top,
    });
    const next = new Set(d.toggle || d.add ? d.original : []);
    d.cells.forEach((r, index) => {
      if (r.right < left || r.bottom < top || r.left > right || r.top > bottom) return;
      if (d.toggle && next.has(index)) next.delete(index);
      else next.add(index);
    });
    setPreview(next);
    return next;
  }

  function onPointerUp(e: PointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (!d || d.pointer !== e.pointerId) return;
    if (d.active) {
      const final = onPointerMove(e);
      if (final) setSelected(final);
      setPreview(null);
      if (Number.isInteger(d.start)) anchor.current = d.start;
    }
    setBox(null);
    drag.current = null;
  }

  function cancel() {
    if (!drag.current) return;
    setPreview(null);
    drag.current = null;
    suppressClick.current = true;
    setBox(null);
  }

  return {
    selected: preview ?? selected,
    committed: selected,
    box,
    all,
    clear: () => setSelected(new Set<number>()),
    gridProps: {
      onKeyDown,
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onPointerCancel: cancel,
      onLostPointerCapture: cancel,
    },
    click: (index: number, e: MouseEvent) => {
      if (!suppressClick.current || e.detail === 0) choose(index, e);
      suppressClick.current = false;
    },
  };
}
