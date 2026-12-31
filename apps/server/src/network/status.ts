import { affectsHealth, type ApiHealth, type ApiHealthCheck } from '@ba/contracts';
import type { Database } from '../storage/database';
import type { BatraceClient } from './client';
import { mapLimited } from './game-api';
import { failedHealthCheck } from './health';
import { regularProbes, extendedProbes, type Probe } from './health-probes';

type Check = ApiHealth['checks'][number];

function keyOf(check: ApiHealthCheck) {
  return check.endpoint ?? check.path.split('?')[0]!;
}

export class StatusService {
  private healthPending: Promise<ApiHealth> | null = null;
  private full = false;
  private currentHealth: ApiHealth = { state: 'unknown', at: 0, checks: [] };
  private checks = new Map<string, Check>();
  constructor(
    private db: Database,
    private client: BatraceClient,
    private online = !client.offline,
    private changed: (health: ApiHealth) => void = () => {},
  ) {
    if (client.replaying) this.currentHealth.recorded = true;
    if (client.fixtureCache) this.currentHealth = db.state('recordedApiHealth', this.currentHealth);
    client.onResult((check) => {
      if (!this.online) return;
      const fallback = check.path.startsWith('/player/')
        ? '/api/players/info'
        : check.path.startsWith('/match/')
          ? '/api/match'
          : null;
      if (fallback) {
        const previous = this.checks.get(fallback);
        if (!previous || previous.ok) return;
        this.checks.set(fallback, { ...previous, fallback: check });
      } else this.checks.set(keyOf(check), check);
      this.changed(this.publish());
    });
  }
  health(): ApiHealth {
    return this.currentHealth;
  }
  private publish(): ApiHealth {
    const checks = [...this.checks.values()];
    const primary = checks.filter(affectsHealth);
    const available = primary.some((check) => check.ok || check.fallback?.ok);
    const result: ApiHealth = {
      state: !primary.length
        ? 'unknown'
        : primary.every((check) => check.ok)
          ? 'ok'
          : available
            ? 'partial'
            : 'down',
      at: this.client.replaying ? 0 : Date.now(),
      ...(this.client.replaying && { recorded: true }),
      checks,
    };
    this.db.setState('health', result);
    this.currentHealth = result;
    return result;
  }
  private async check(probe: Probe): Promise<{ check: Check; value?: unknown }> {
    const { path, route, parse, head } = probe;
    const endpoint = route?.endpoint;
    const at = Date.now();
    const key = 'health:' + (endpoint ?? path);
    const meta = { ...(endpoint && { endpoint }), ...(head && { head }) };
    try {
      const response = await this.client.get(route?.path ?? path, key, 0, {
        health: true,
        force: true,
        maxAttempts: 1,
        timeoutMs: path.startsWith('/api/analysis/') ? undefined : 8000,
        service: route?.service,
        head,
        parse,
      });
      const check = {
        ...meta,
        path,
        ok: true,
        ms: Date.now() - at,
        status: response.status ?? 200,
      };
      return { check, value: response.value };
    } catch (error) {
      const check: Check = { ...meta, ...failedHealthCheck(path, Date.now() - at, error) };
      if (probe.fallback) check.fallback = (await this.check(probe.fallback)).check;
      return { check };
    }
  }
  probe(full = true): Promise<ApiHealth> {
    if (!this.online) return Promise.resolve(this.health());
    this.full ||= full;
    if (this.healthPending) return this.healthPending;
    this.healthPending = (async () => {
      const baseline = new Map(this.checks);
      const run = (probes: Probe[]) => mapLimited(probes, 4, (probe) => this.check(probe));
      const results = await run(regularProbes());
      if (this.full) {
        const user = results.find((r) => r.check.endpoint === 'user')?.value;
        const summary = results.find((r) => r.check.endpoint === 'replay')?.value;
        results.push(...(await run(extendedProbes(user, summary, this.client.time()))));
      }
      const fresh = new Map<string, Check>();
      for (const result of results) fresh.set(keyOf(result.check), result.check);
      for (const [key, check] of this.checks)
        if (check !== baseline.get(key)) fresh.set(key, check);
      this.checks = fresh;
      return this.publish();
    })().finally(() => {
      this.healthPending = null;
      this.full = false;
    });
    return this.healthPending;
  }
}
