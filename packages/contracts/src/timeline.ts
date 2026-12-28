export interface ReplayPosition {
  x: number;
  z: number;
  ageSeconds: number;
}

export interface ReplayStream {
  fid: string;
  supply?: import('./supply').SupplyReport | null;
  clientVersion?: string;
  serverBuild?: string;
  mapId: number;
  start: number;
  positions: Record<string, ReplayPosition>;
  refunds: Record<string, number>;
  tracks?: Record<string, number[]>;
}

export type StreamAvailability =
  'deferred' | 'ready' | 'unavailable' | 'private' | 'pending' | 'failed';

export type TimelineUnitClass =
  | 'fighter'
  | 'bomber'
  | 'transport'
  | 'uav'
  | 'helicopter'
  | 'gunship'
  | 'infantry'
  | 'tank'
  | 'ifv'
  | 'apc'
  | 'recon'
  | 'truck'
  | 'artillery'
  | 'launcher'
  | 'air-defense'
  | 'ship';

export interface TimelineOption {
  unitId: string;
  icon?: string;
  slotZh: string;
  slotEn: string;
  zh: string;
  en: string;
  cost: number | null;
}

export interface TimelineSortie {
  icon?: string;
  baseName?: string;
  unitClass?: TimelineUnitClass;
  id: string;
  netId: string;
  unitId: string;
  options: string[];
  playerId: string;
  player: string;
  team: number;
  unit: string;
  role: string | null;
  spawn: number;
  death: number | null;
  refunded: boolean;
  returnedAt: number | null;
  kills: number;
  killValue: number;
  friendlyKills: number;
  damage: number;
  cost: number;
  lossCost: number;
}

export type TimelineEventType = 'turning-point' | 'kill-streak' | 'loss-burst' | 'best-trade';

export interface TimelineMoment {
  id: string;
  kind: 'highlight' | 'loss' | 'turn';
  eventType: TimelineEventType;
  team: number;
  playerId: string | null;
  player: string;
  start: number;
  end: number;
  value: number;
  unit: string;
  sorties: TimelineSortie[];
  weight: number;
  from?: number;
  to?: number;
}

export interface TimelinePoint {
  second: number;
  alpha: number;
  bravo: number;
  difference: number;
  alphaChange: number;
  bravoChange: number;
  alphaLoss: number;
  bravoLoss: number;
}

export interface TimelinePlayer {
  id: string;
  name: string;
  team: number;
}

export interface TimelineDeath {
  second: number;
  victimId: string;
  killerId: string | null;
  friendly: boolean;
  position: ReplayPosition | null;
  track?: number[];
}

export interface TimelineData {
  dataVersion?: string;
  clientVersion?: string;
  serverBuild?: string;
  optionDetails?: Record<string, TimelineOption>;
  fid: string;
  mapId: number;
  mapName: string;
  ranked: boolean;
  objectiveCount: number | null;
  duration: number;
  points: TimelinePoint[];
  frames: TimelinePoint[];
  sorties: TimelineSortie[];
  moments: TimelineMoment[];
  players: TimelinePlayer[];
  replayDeaths: TimelineDeath[];
  streamStatus: StreamAvailability;
  streamOrigin?: 'service' | 'download';
}

export type MatchTimelineResult = (
  | { status: 'ready'; reason: null; data: TimelineData }
  | {
      status: 'unavailable';
      reason: 'missing-unit-data' | 'invalid-time' | 'unsupported-mode' | 'replay-unavailable';
      data: null;
    }
) & {
  source: 'network' | 'cache' | 'stale' | 'local';
  updatedAt: number | null;
};
