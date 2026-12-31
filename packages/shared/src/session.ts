import type { MiniInfo, PlayerReport, Session } from '@ba/contracts';

export function emptySession(generation: number): Session {
  return {
    generation,
    phase: 'idle',
    localName: '',
    localPlayerId: null,
    accountKey: '',
    loginSeen: false,
    localDeck: '',
    lobbyId: '',
    lobbyPlayers: [],
    current: null,
    recovering: false,
  };
}

export function miniInfoFromReport(report: PlayerReport): MiniInfo {
  return {
    name: report.name,
    elo: report.elo,
    kd: report.kd,
    winRate: report.winRate,
    matchCount: report.matchCount,
    sampleCount: report.sampleCount,
    fallback: report.fallback,
    category: report.categories[0]?.key ?? null,
    topUnits: report.favUnits.map((u) => u.name).join(', '),
    updatedAt: report.updatedAt,
    stale: report.stale,
  };
}
