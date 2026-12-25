import { createContext, useContext } from 'react';
import type { PublicConfig, TeamId } from '@ba/contracts';

function colors(blueTeam: 0 | 1) {
  return {
    blueTeam,
    teamText: (team: number) => (team === blueTeam ? 'text-ally' : 'text-enemy'),
    teamBackground: (team: number) => (team === blueTeam ? 'bg-ally' : 'bg-enemy'),
    ink: (team: number) => (team === blueTeam ? 'var(--ally)' : 'var(--enemy)'),
  };
}

const palettes = [colors(0), colors(1)] as const;
export const TeamColorScheme = createContext<PublicConfig['teamColorScheme']>('relative');
export const TeamPerspective = createContext<0 | 1>(0);

export function useTeamPalette(localTeam: TeamId | undefined) {
  const scheme = useContext(TeamColorScheme);
  return palettes[scheme === 'relative' && localTeam === 1 ? 1 : 0];
}

export function useTeamColors() {
  return useTeamPalette(useContext(TeamPerspective));
}
