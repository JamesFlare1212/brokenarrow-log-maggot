import { useEffect, useRef, useState } from 'react';
import type { RpcOutputs } from '@ba/contracts';
import { Flag, RefreshCw, Search } from 'lucide-react';
import { useApp } from '@/app/state';
import { useI18n } from '@/hooks/useI18n';
import { useRequest } from '@/hooks/useRequest';
import { Button, Empty, Notice } from '@/components/ui';
import { LoadingStatus } from '@/components/LoadingState';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import { cn } from '@/lib/utils';
import { TabsContent } from '@/components/ui/tabs';
import { TrackingTable } from './TrackingTable';

export function TraceTable({ metOnly }: { metOnly: boolean }) {
  const { api, state } = useApp();
  const { t } = useI18n();
  const [query, setQuery] = useState('');
  const request = useRequest<RpcOutputs['bans.traces']>();
  const [lookup, setLookup] = useState<string | null>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const filter = query.trim().toLocaleLowerCase();
  const id = /^[1-9]\d{0,31}$/.test(filter) ? filter : undefined;
  const load = (sync = false, player?: string) => {
    setLookup(player ?? null);
    void request.load(
      () => api.invoke('bans.traces', { sync, ...(player && { id: player }) }),
      true,
    );
  };
  useEffect(() => {
    load();
  }, [api, state.bansRevision]);
  useEffect(() => {
    if (viewport.current) viewport.current.scrollTop = 0;
  }, [metOnly, filter]);
  const data = request.data;
  const loading = !data && !request.error;
  const rows =
    data?.players.filter(
      (p) =>
        (!metOnly || p.encountered || p.lastEncounterAt != null) &&
        (!filter || p.id.includes(filter) || p.name.toLocaleLowerCase().includes(filter)),
    ) ?? [];
  return (
    <>
      <form
        className="bans-toolbar flex min-w-0 items-center justify-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (!request.pending) load(true, id);
        }}
      >
        <InputGroup size="lg" className="min-w-0 max-w-68 flex-1 @max-[42rem]/bans:max-w-none">
          <InputGroupAddon>
            <Search />
          </InputGroupAddon>
          <InputGroupInput
            type="search"
            aria-label={t('trace.search')}
            placeholder={t('playerFilterPlaceholder')}
            value={query}
            maxLength={200}
            onChange={(e) => {
              setQuery(e.target.value);
              if (lookup) load();
            }}
          />
        </InputGroup>
        <Button
          size="lg"
          type="submit"
          variant="default"
          disabled={request.pending}
          aria-busy={request.pending}
        >
          {id ? (
            <Search data-icon="inline-start" aria-hidden="true" />
          ) : (
            <RefreshCw
              data-icon="inline-start"
              className={cn(request.pending && 'animate-spin')}
              aria-hidden="true"
            />
          )}
          {t(id ? 'trace.lookup' : 'sync')}
        </Button>
      </form>
      <TabsContent value="marks" className="col-span-full flex min-h-0 min-w-0 flex-col gap-3.5">
        {request.error && <Notice error>{request.error}</Notice>}
        {request.pending && !data && <LoadingStatus />}
        {data && (data.checked > 0 || data.failed > 0) && (
          <div className="text-xs text-muted-foreground" role="status">
            {t('trace.synced', { checked: data.checked, failed: data.failed })}
          </div>
        )}
        <TrackingTable
          kind="marks"
          viewport={viewport}
          rows={rows}
          pending={request.pending}
          loadingRows={loading ? (request.previewData?.players.length ?? 8) : undefined}
          empty={
            <Empty
              icon={<Flag />}
              description={t(metOnly ? 'metOnlyHint' : id ? 'trace.lookupHint' : 'trace.emptyHint')}
            >
              {t(metOnly ? 'noMetPlayers' : 'trace.empty')}
            </Empty>
          }
        />
      </TabsContent>
    </>
  );
}
