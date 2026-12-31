import { createContext } from 'react';
import type { useReplayState } from './presentation';

export const ReplayContext = createContext<ReturnType<typeof useReplayState> | null>(null);
