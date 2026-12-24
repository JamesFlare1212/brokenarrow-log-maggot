import { useTeamColors } from '@/lib/team-colors';
import type { Match, MatchPlayer, MatchTitle, TeamId } from '@ba/contracts';
import { cn } from '@/lib/utils';
import { chartMarkShapeClasses } from '@/lib/surfaces';
import { useI18n } from '@/hooks/useI18n';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { TeamDot as SideDot } from '../timeline/presentation';
import { MatchAwards } from './MatchAwards';

export type ReviewData = {
  match: Match;
  titles: Record<string, MatchTitle[]>;
  onPlayer: (id: string) => void;
};
export type PlayerReviewData = ReviewData & {
  player: MatchPlayer;
  players: MatchPlayer[];
  setPlayer: (id: string) => void;
};
export const signClass = (n: number | null) =>
  n == null || n === 0 ? '' : n > 0 ? 'text-success' : 'text-destructive';
export function TeamDot({ team }: { team: TeamId }) {
  return team == null || team === 100 ? null : <SideDot team={team} />;
}
export function Name({ player, match }: { player: MatchPlayer; match: Match }) {
  const { t } = useI18n();
  return (
    <span className="flex min-w-0 items-center gap-2 text-left font-medium">
      <TeamDot team={player.teamId} />
      <span title={player.name} className="truncate">
        {player.name || '#' + player.id}
      </span>
      {player.id === match.localPlayerId && (
        <span className="text-xs text-info">{t('review.self')}</span>
      )}
    </span>
  );
}
export function PlayerAwards({
  player,
  match,
  titles,
}: { player: MatchPlayer } & Pick<ReviewData, 'match' | 'titles'>) {
  return (
    <MatchAwards
      titles={titles[player.id] ?? []}
      scoreLabels={match.endedAt != null ? match.scoreLabels?.[player.id] : undefined}
    />
  );
}
export function Bar({
  amount,
  max,
  team,
  muted = false,
}: {
  amount: number | null;
  max: number;
  team?: number;
  muted?: boolean;
}) {
  const { teamBackground } = useTeamColors();
  return (
    <span
      className={cn(
        chartMarkShapeClasses,
        'block h-1.5',
        muted ? 'bg-muted-foreground/60' : team === undefined ? 'bg-success' : teamBackground(team),
      )}
      style={{ width: Math.min(100, (100 * (amount ?? 0)) / (max || 1)) + '%' }}
    />
  );
}
export function NetBar({ amount, max, team }: { amount: number; max: number; team?: number }) {
  const { teamBackground } = useTeamColors();
  return (
    <span
      className={cn(
        'relative flex h-1.5 w-full bg-muted before:absolute before:left-1/2 before:-inset-y-0.5 before:w-px before:bg-muted-foreground/50',
        chartMarkShapeClasses,
      )}
    >
      <span
        className={cn(
          chartMarkShapeClasses,
          'absolute h-full',
          amount < 0 ? 'right-1/2' : 'left-1/2',
          team != null ? teamBackground(team) : amount >= 0 ? 'bg-success' : 'bg-destructive',
        )}
        style={{ width: (50 * Math.abs(amount)) / (max || 1) + '%' }}
      />
    </span>
  );
}
export function Options<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly T[];
  value: T;
  onChange: (v: T) => void;
}) {
  const { t } = useI18n();
  return (
    <Tabs
      value={value}
      onValueChange={(v) => {
        if (options.includes(v as T)) onChange(v as T);
      }}
      className="min-w-0 max-w-full"
    >
      <TabsList aria-label={label} className="max-w-full">
        {options.map((k) => (
          <TabsTrigger key={k} value={k} className="text-xs">
            {t(k)}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}
