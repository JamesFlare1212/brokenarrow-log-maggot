import { useEffect, useMemo, useRef, useState } from 'react';
import type { Bridge, RpcInputs, RpcMethod, RpcOutputs } from '@ba/contracts';
import { errorMessage } from '@ba/shared';
import { archiveMatchFromHash } from '../features/matches/routes';

type Stage = { fid: string; step: 1 | 2 | 3 };
type Run = Stage & { id: string };

export function usePlayback(api: Bridge) {
  const [run, setRun] = useState<Run>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const active = useRef<string | undefined>(undefined);
  const origin = useRef('');
  const id = run?.id;
  const bridge = useMemo<Bridge | undefined>(
    () =>
      id
        ? {
            setWindowTheme: api.setWindowTheme,
            invoke<K extends RpcMethod>(method: K, input: RpcInputs[K]) {
              return api.invoke('dev.playback', { action: 'invoke', id, method, input }) as Promise<
                RpcOutputs[K]
              >;
            },
            subscribe(callback) {
              return api.subscribe((event) => {
                if (event.playbackId === id) callback(event);
              });
            },
          }
        : undefined,
    [api, id],
  );

  useEffect(() => {
    const release = () => {
      const id = active.current;
      active.current = undefined;
      if (id) void api.invoke('dev.playback', { id, action: 'stop' }).catch(() => {});
    };
    window.addEventListener('pagehide', release);
    return () => {
      window.removeEventListener('pagehide', release);
      release();
    };
  }, [api]);

  async function change(action: 'start' | 'advance' | 'stop') {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    const session = id ?? crypto.randomUUID();
    if (action === 'start') {
      origin.current = location.href;
      active.current = session;
    }
    try {
      const match = archiveMatchFromHash(location.hash);
      const result = await api.invoke(
        'dev.playback',
        action === 'start'
          ? { id: session, action, fid: match && /^\d{1,32}$/.test(match) ? match : undefined }
          : { id: session, action },
      );
      if (active.current !== session) return;
      if (action !== 'stop') {
        const stage = result as Stage;
        history.replaceState(null, '', stage.step === 3 ? '#archive' : '#radar');
        setRun({ ...stage, id: session });
        if (action === 'advance') window.dispatchEvent(new PopStateEvent('popstate'));
      }
    } catch (cause) {
      if (action === 'start') active.current = undefined;
      setError(errorMessage(cause));
    } finally {
      if (action === 'stop') {
        active.current = undefined;
        history.replaceState(null, '', origin.current);
        setRun(undefined);
      }
      setBusy(false);
    }
  }
  return { run, bridge, busy, error, change };
}
