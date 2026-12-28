import { useEffect, useRef, useState } from 'react';
import { ChevronDown, LoaderCircle } from 'lucide-react';
import type { MatchPlayer, RpcOutputs, SupplyReport } from '@ba/contracts';
import { useApp } from '@/app/state';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Empty } from '@/components/ui';
import { useI18n } from '@/hooks/useI18n';
import { useRequest } from '@/hooks/useRequest';
import { fmt } from '../timeline/model';
import { SupplyDiagram } from './SupplyDiagram';
import { teamFlow } from './supply-order';
import { TeamLabel } from '../timeline/presentation';
import { Name, type PlayerReviewData } from './ReviewParts';
import { playerMetric, sortPlayers, total } from './detail-model';

type Props = Pick<PlayerReviewData, 'players' | 'match' | 'onPlayer'> & {
  waiting: boolean;
  refreshVersion: number;
};

function matchedReport(
  report: SupplyReport | undefined | null,
  players: MatchPlayer[],
  version?: string,
) {
  if (!report || (version && version !== report.version)) return;
  const teams = new Map(players.map((p) => [Number(p.id), p.teamId]));
  if (report.teams.some((team, i) => team.inputs.some((p) => teams.get(p.id) !== i))) return;
  return report;
}

export function SupplyFlow({ players, match, onPlayer, waiting, refreshVersion }: Props) {
  const { locale, t } = useI18n();
  const zh = locale === 'zh';
  const { api } = useApp();
  const fid = match.fid;
  const eligible = !!fid && !waiting && match.mode !== 'pve';
  const request = useRequest<RpcOutputs['matches.supply']>();
  const { load, invalidate } = request;
  const [selection, choose] = useState<number>();
  const [showSelf, setShowSelf] = useState(true);
  const [override, setController] = useState<boolean>();
  const lastRefresh = useRef(refreshVersion);
  useEffect(() => {
    if (!eligible || !fid) {
      invalidate();
      return;
    }
    let current = true;
    queueMicrotask(() => {
      if (!current) return;
      const force = lastRefresh.current !== refreshVersion;
      lastRefresh.current = refreshVersion;
      void load(() => api.invoke('matches.supply', { fid, force }));
    });
    return () => {
      current = false;
    };
  }, [api, eligible, fid, refreshVersion, load, invalidate]);

  const local = players.find((p) => p.id === match.localPlayerId)?.teamId === 1 ? 1 : 0;
  const team = selection ?? local;
  const roster = players.filter((p) => p.teamId === team);
  const report = matchedReport(request.data?.supply, players, match.clientVersion);
  const base = report?.teams[team];
  const byController = override ?? base?.preferController ?? false;
  const flow = byController && base?.controller ? base.controller : base;
  const graph =
    report && flow ? teamFlow(flow, team, report.captures, roster, showSelf) : undefined;
  const names = new Map(players.map((p) => [Number(p.id), p.name]));
  for (const id of graph?.players.keys() ?? [])
    if (id < 0) names.set(id, zh ? '混合来源' : 'Mixed sources');
  const given = flow
    ? flow.inputs.reduce((n, p) => n + p.given, 0)
    : total(roster, 'supplyProvided');
  const amount = flow?.links.reduce((n, p) => n + p.estimate, 0) ?? 0;
  const loading = eligible && (request.pending || (!request.data && !request.error));
  const available = roster.some((p) => p.supplyProvided != null || p.supplyFromAllies != null);
  const retry = eligible && !!fid && !report && !loading;
  const method = base?.controller
    ? byController
      ? zh
        ? '混堆按控制者归属'
        : 'Mixed stock by controller'
      : zh
        ? '混堆按出资比例归属'
        : 'Mixed stock by share'
    : null;
  return (
    <div className="min-w-0 tabular-nums" data-testid="review-logistics">
      <Card
        size="sm"
        data-testid="supply-flow"
        aria-busy={loading}
        className="min-w-0 px-4 gap-3 @max-[30rem]/match-detail:px-2.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="mr-auto text-base font-semibold">{zh ? '补给流向' : 'Supply flow'}</h3>
          {graph && graph.selfTotal !== 0 && (
            <label className="inline-flex items-center gap-2 mr-2 cursor-pointer text-xs text-muted-foreground hover:text-foreground">
              {zh ? '显示自用' : 'Show self-use'}
              <Switch size="sm" checked={showSelf} onCheckedChange={setShowSelf} />
            </label>
          )}
          <Tabs
            value={String(team)}
            onValueChange={(v) => {
              choose(Number(v));
              setController(undefined);
            }}
          >
            <TabsList aria-label={zh ? '补给阵营' : 'Supply team'}>
              {[local, 1 - local].map((i) => (
                <TabsTrigger key={i} value={String(i)}>
                  <TeamLabel team={i} />
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        </div>
        {(flow || available || loading) && (
          <dl className="flex items-center justify-between gap-2 text-xs text-muted-foreground [&>div]:flex [&>div]:items-baseline [&>div]:gap-x-1.5 @max-[32rem]/match-detail:[&>div]:flex-col [&_dd]:text-lg [&_dd]:font-semibold [&_dd]:text-foreground @max-[30rem]/match-detail:[&_dd]:text-base">
            <div>
              <dt>{zh ? '队内供给' : 'Shared'}</dt>
              <dd>{given != null ? fmt(given) : '—'}</dd>
            </div>
            <div>
              <dt>{zh ? '自用' : 'Self-use'}</dt>
              <dd>{graph?.selfTotal != null ? fmt(graph.selfTotal) : '—'}</dd>
            </div>
            <div>
              <dt>{zh ? '可见流向' : 'Visible flows'}</dt>
              <dd>{graph?.links.length ?? '—'}</dd>
            </div>
            <div className="justify-end">
              <dt>{zh ? '被毁成本' : 'Destroyed stock'}</dt>
              <dd>{flow ? fmt(flow.cost) : '—'}</dd>
            </div>
          </dl>
        )}
        {loading ? (
          <div role="status" className="relative">
            <Skeleton className="h-80 w-full" />
            <span className="absolute inset-0 flex items-center justify-center gap-2 text-muted-foreground text-sm">
              <LoaderCircle className="size-4 motion-safe:animate-spin" />
              {zh ? '正在分析回放补给…' : 'Analyzing supply in the replay…'}
            </span>
          </div>
        ) : graph && flow ? (
          <SupplyDiagram
            key={team + '-' + byController + '-' + showSelf}
            flow={graph}
            names={names}
            onPlayer={onPlayer}
          />
        ) : available ? (
          <div data-testid="supply-totals" className="grid grid-cols-2 gap-3 border-t pt-3">
            {(['supplyProvided', 'supplyFromAllies'] as const).map((metric) => (
              <div key={metric} className="grid gap-1 min-w-0">
                <span className="text-xs text-muted-foreground px-1">
                  {t(metric === 'supplyProvided' ? 'review.provided' : 'review.received')}
                </span>
                {sortPlayers(roster, metric).map((p) => (
                  <Button
                    key={p.id}
                    variant="ghost"
                    className="w-full min-w-0 gap-1 px-1 justify-between @max-[32rem]/match-detail:text-xs"
                    onClick={() => onPlayer(p.id)}
                  >
                    <Name player={p} match={match} />
                    <b>{playerMetric(p, metric)}</b>
                  </Button>
                ))}
              </div>
            ))}
          </div>
        ) : (
          <Empty>{t(waiting ? 'matchTimelinePending' : 'review.noSupply')}</Empty>
        )}
        {!loading && !graph && (available || retry) && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>
              {zh
                ? '缺少可用的回放明细，无法确定玩家间流向。'
                : 'Individual transfers require usable replay data.'}
            </span>
            {retry && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() =>
                  void load(() => api.invoke('matches.supply', { fid: fid!, force: true }))
                }
              >
                {t('retry')}
              </Button>
            )}
          </div>
        )}
        {graph && (
          <details className="group/method text-xs text-muted-foreground">
            <summary className="flex items-center gap-1.5 w-fit list-none cursor-pointer hover:text-foreground">
              <ChevronDown className="size-3.5 -rotate-90 group-open/method:rotate-0" />
              {method && method + ' · '}
              {zh ? '查看推算依据' : 'How flows are estimated'}
            </summary>
            <div className="grid gap-2 pt-2 leading-relaxed">
              {base?.controller && (
                <Tabs
                  value={byController ? 'owner' : 'shares'}
                  onValueChange={(v) => setController(v === 'owner')}
                >
                  <TabsList aria-label={zh ? '混合补给归属' : 'Mixed stock attribution'}>
                    <TabsTrigger value="shares" className="text-xs">
                      {zh ? '按出资比例' : 'By share'}
                    </TabsTrigger>
                    <TabsTrigger value="owner" className="text-xs">
                      {zh ? '按控制者' : 'By controller'}
                    </TabsTrigger>
                  </TabsList>
                </Tabs>
              )}
              {base?.controller && (
                <p>
                  {base.preferController
                    ? zh
                      ? '按控制者归属能匹配更多战报收支，默认采用此口径。'
                      : 'Controller attribution explains more of the reported totals.'
                    : zh
                      ? '默认按剩余出资比例分摊混合补给。'
                      : 'Mixed stock is allocated by remaining shares by default.'}
                </p>
              )}
              <p>
                {zh
                  ? '自用 = 个人补给消耗 − 取自队友。显示自用时，流出和流入都包含本人的自用量。队内供给只统计队友之间的补给。'
                  : 'Self-use equals total consumption minus supplies received from teammates. When shown, it counts toward both inflow and outflow. Shared totals only count transfers between teammates.'}
              </p>
              <p>
                {zh
                  ? '玩家间流向根据回放中的库存、位置、维修和补弹推算。可行范围涵盖多组参数，各条上限不能相加。'
                  : 'Transfers are estimated from stock, positions, repairs and reloads. Ranges span several scenarios. Upper bounds cannot be added.'}
              </p>
              {graph.hasCaptures && (
                <p>
                  {zh
                    ? '双色线由原持有方指向缴获方。流出含被夺，流入含缴获。完整夺回已抵消，队内供给不计缴获。'
                    : 'Two-tone links run from the former owner to the capturing player. Recovered stock is offset. Team supply excludes captures.'}
                </p>
              )}
              <span>
                {zh ? '队内已归属' : 'Attributed'} {fmt(amount)} / {fmt(given ?? 0)} ·{' '}
                {zh ? '未归属' : 'Unattributed'} {fmt(Math.max(0, (given ?? 0) - amount))}
              </span>
            </div>
          </details>
        )}
      </Card>
    </div>
  );
}
