import { createContext, useContext } from 'react';
import type { TeamId } from '@ba/contracts';

function colors(localTeam: 0 | 1) {
  return {
    localTeam,
    teamText: (team: number) => (team === localTeam ? 'text-ally' : 'text-enemy'),
    teamBackground: (team: number) => (team === localTeam ? 'bg-ally' : 'bg-enemy'),
    ink: (team: number) => (team === localTeam ? 'var(--ally)' : 'var(--enemy)'),
  };
}

const palettes = [colors(0), colors(1)] as const;
export const teamColors = (team: TeamId | undefined) => palettes[team === 1 ? 1 : 0];
export const TeamPerspective = createContext(palettes[0]);
export const useTeamColors = () => useContext(TeamPerspective);
