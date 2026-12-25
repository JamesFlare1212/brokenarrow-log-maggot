import { useTeamPalette } from '@/lib/team-colors';
import { memo } from 'react';
import type { ModalRoute } from '../../app/state';
import type { Match, TeamId } from '@ba/contracts';
import { formatDelta, formatDuration, formatMetric, formatTime, teamLabel } from '@ba/shared';
import { PendingReport } from './PendingReport';
import { GameVersion } from './GameVersion';
import { eloChangeClass } from '@/lib/elo';
import { cn } from '@/lib/utils';
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useI18n } from '../../hooks/useI18n';
import { Skeleton } from '@/components/ui/skeleton';
import { TooltipTrigger } from '@/components/ui/tooltip';

function ArchiveTeamTitle({
  team,
  localTeam,
  pending,
}: {
  team: TeamId;
  localTeam?: TeamId;
  pending: boolean;
}) {
  const { t } = useI18n();
  const { teamText, teamBackground } = useTeamPalette(localTeam);
  return (
    <h4 className="archive-card-team-title flex items-center gap-2 mb-2.5 text-muted-foreground text-[0.875rem] font-semibold [&>span:last-child]:wrap-anywhere">
      {(team === 0 || team === 1) && (
        <span
          className={cn('team-indicator w-0.75 h-3.5 shrink-0 rounded-full', teamBackground(team))}
          aria-hidden="true"
        />
      )}
      <span>
        {team === 100 ? (
          t('spectator')
        ) : team === null ? (
          t('unknown')
        ) : (
          <span className={teamText(team)}>{teamLabel(team)}</span>
        )}
        {pending ? (
          <span aria-hidden className="invisible select-none">
            {' '}
            · {t('enemyTeam')}
          </span>
        ) : (
          (team === 0 || team === 1) &&
          (localTeam === 0 || localTeam === 1) && (
            <> · {t(team === localTeam ? 'friendlyTeam' : 'enemyTeam')}</>
          )
        )}
      </span>
    </h4>
  );
}

function ArchiveRoster({
  match,
  waiting = false,
  openModal,
}: {
  match?: Match;
  waiting?: boolean;
  openModal?: (route: ModalRoute) => void;
}) {
  const { t } = useI18n();
  const localTeam = match?.players.find((player) => player.id === match.localPlayerId)?.teamId;
  if (match && !match.players.length && !waiting)
    return (
      <p className="archive-card-roster-empty pt-4 pb-1 text-muted-foreground">
        {t('archiveRosterUnavailable')}
      </p>
    );

  return (
    <div className="archive-card-teams mt-4 grid grid-cols-2 gap-4">
      {waiting && !match?.players.length && (
        <span className="sr-only">{t('matchRosterPending')}</span>
      )}
      {([0, 1, 100, null] as const).map((team) => {
        const players = match?.players.filter((player) => player.teamId === team) ?? [];
        const missingTeam = !match?.players.length && (team === 0 || team === 1);
        const count = missingTeam ? 5 : players.length;
        if (!count) return null;
        return (
          <section
            className={`archive-card-team row-span-2 grid min-w-0 grid-rows-subgrid items-start gap-y-0 team-${team}`}
            key={String(team)}
          >
            <ArchiveTeamTitle team={team} localTeam={localTeam} pending={missingTeam} />
            <ul className="archive-card-players flex flex-col gap-2.5">
              {Array.from({ length: count }, (_, index) => {
                const player = players[index];
                const rating = player && (player.newRating ?? player.oldRating);
                const value = formatMetric(rating ?? null, 0);
                return (
                  <li
                    className="grid min-h-[calc(1lh+2px)] grid-cols-[minmax(0,1fr)_minmax(2.75rem,auto)] items-center gap-2"
                    key={player?.id ?? index}
                  >
                    {openModal && player ? (
                      <Button
                        type="button"
                        variant="link"
                        className="archive-card-player block h-auto w-full min-w-0 p-0 text-left text-[length:inherit] leading-[inherit] font-medium text-inherit underline-offset-2"
                        onClick={() =>
                          openModal({ type: 'profile', id: player.id, name: player.name })
                        }
                      >
                        <span className="block truncate">{player.name || '#' + player.id}</span>
                      </Button>
                    ) : (
                      <Skeleton
                        aria-hidden
                        className="h-3 w-28 max-w-full motion-reduce:animate-none"
                      />
                    )}
                    {!openModal || !player || (waiting && rating === null) ? (
                      <Skeleton
                        aria-hidden
                        className="h-3 w-10 justify-self-end motion-reduce:animate-none"
                      />
                    ) : (
                      <TooltipTrigger
                        render={
                          <strong
                            role="group"
                            tabIndex={0}
                            className="justify-self-end text-[0.9375rem] leading-5 font-[750] tabular-nums"
                            aria-label={value}
                            aria-description={t('ELO')}
                          />
                        }
                      >
                        {value}
                      </TooltipTrigger>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

const archiveCardClass =
  "archive-card [--card-spacing:--spacing(5)] [&_[data-slot='card-header']]:min-w-0 [&_[data-slot='card-header']]:gap-2";

export function MatchArchiveCardSkeleton({ match }: { match?: Match }) {
  return (
    <Card className={archiveCardClass} aria-hidden="true">
      <CardHeader className="items-center">
        <CardTitle className="archive-card-title min-w-0 text-[1.125rem] leading-snug font-bold">
          <div className="flex box-content h-lh items-center border-y border-transparent">
            <Skeleton className="h-5 w-36 max-w-full" />
          </div>
        </CardTitle>
        <CardDescription className="archive-card-meta col-span-full flex flex-wrap items-center gap-1.5 wrap-anywhere">
          <div className="flex h-lh w-full items-center">
            <Skeleton className="h-3 w-48 max-w-full" />
          </div>
        </CardDescription>
        <CardDescription className="archive-card-time col-span-full">
          <div className="flex h-lh items-center">
            <Skeleton className="h-3 w-36 max-w-full" />
          </div>
        </CardDescription>
        <CardAction className="row-span-1 self-center">
          <Skeleton className="h-5 w-16" />
        </CardAction>
      </CardHeader>
      <CardContent>
        <Separator />
        <ArchiveRoster match={match} />
      </CardContent>
    </Card>
  );
}

export const MatchArchiveCard = memo(function MatchArchiveCard({
  match,
  waiting,
  onOpen,
  openModal,
}: {
  match: Match;
  waiting: boolean;
  onOpen: (match: Match) => void;
  openModal: (route: ModalRoute) => void;
}) {
  const { t, locale } = useI18n();
  const mapName = match.map || (match.fid ? '#' + match.fid : t('matchUnrecorded'));
  const timestamp = match.endedAt ?? match.startedAt;
  const eloDelta =
    match.eloBefore !== null && match.eloAfter !== null ? match.eloAfter - match.eloBefore : null;

  return (
    <Card
      className={cn(archiveCardClass, 'cursor-pointer')}
      onClick={(event) => {
        if (
          event.button !== 0 ||
          !(event.target instanceof Element) ||
          event.target.closest(
            'button, a, input, select, textarea, [role="menu"], [role="menuitem"]',
          ) ||
          window.getSelection()?.toString()
        )
          return;
        onOpen(match);
      }}
    >
      <CardHeader className="items-center">
        <CardTitle
          role="heading"
          aria-level={3}
          aria-label={mapName}
          className="archive-card-title min-w-0 text-[1.125rem] leading-snug font-bold"
        >
          <Button
            type="button"
            variant="link"
            className="archive-card-map block h-auto w-full min-w-0 p-0 text-left text-inherit text-[length:inherit] leading-[inherit] font-[weight:inherit] whitespace-normal wrap-anywhere underline-offset-2"
            data-match-open={match.id}
            aria-label={t('matchOpenDetail', {
              map: mapName,
              time: formatTime(match.endedAt ?? match.startedAt, locale),
            })}
            onClick={() => onOpen(match)}
          >
            {mapName}
          </Button>
        </CardTitle>
        <CardDescription className="archive-card-meta col-span-full flex flex-wrap items-center gap-1.5 wrap-anywhere">
          <span>{match.fid ? '#' + match.fid : t('matchLocalOnly')}</span>
          <span aria-hidden="true">·</span>
          <span>{t(!match.fid && match.mode === 'unknown' ? 'matchUnrecorded' : match.mode)}</span>
          {(!waiting || match.players.length > 0) && (
            <>
              <span aria-hidden="true">·</span>
              <span>{t('playersCount', { n: match.players.length })}</span>
            </>
          )}
        </CardDescription>
        <CardDescription className="archive-card-time col-span-full flex flex-wrap items-center gap-x-2 gap-y-1">
          <span>
            <time dateTime={timestamp === null ? undefined : new Date(timestamp).toISOString()}>
              {formatTime(timestamp, locale)}
            </time>
            {match.durationSec !== null && <> · {formatDuration(match.durationSec)}</>}
          </span>
          {match.clientVersion && <GameVersion version={match.clientVersion} />}
        </CardDescription>
        <CardAction className="row-span-1 flex items-center gap-1.5 self-center">
          {waiting && <PendingReport />}
          {(!waiting || eloDelta !== null) && (
            <Badge variant="value" aria-label={`${t('eloDelta')}: ${formatDelta(eloDelta)}`}>
              <span className={eloChangeClass(eloDelta)}>{formatDelta(eloDelta)}</span>
            </Badge>
          )}
        </CardAction>
      </CardHeader>
      <CardContent>
        <Separator />
        <ArchiveRoster match={match} waiting={waiting} openModal={openModal} />
      </CardContent>
    </Card>
  );
});
