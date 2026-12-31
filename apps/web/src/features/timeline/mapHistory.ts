import { useMemo, useState } from 'react';
import type { MapSelection } from './density';

type History = {
  past: MapSelection[];
  current: MapSelection | null;
  future: MapSelection[];
};

const initial: History = { past: [], current: null, future: [] };

export function useMapHistory() {
  const [history, setHistory] = useState(initial);
  return useMemo(() => {
    const { past, current, future } = history;
    return {
      current,
      undo: past.at(-1),
      redo: future.at(-1),
      reset: () => setHistory(initial),
      replace: (area: MapSelection) => setHistory({ ...history, current: area }),
      commit(previous: MapSelection, next: MapSelection) {
        if (next === previous) return;
        setHistory({
          past: [...past.slice(-99), previous],
          current: next,
          future: [],
        });
      },
      move(direction: 'undo' | 'redo') {
        if (!current) return;
        const backward = direction === 'undo';
        const next = (backward ? past : future).at(-1);
        if (!next) return;
        setHistory({
          current: next,
          past: backward ? past.slice(0, -1) : [...past, current],
          future: backward ? [...future, current] : future.slice(0, -1),
        });
      },
    };
  }, [history]);
}
