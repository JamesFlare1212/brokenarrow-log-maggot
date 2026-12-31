export const ANALYTICS_FEATURES = [
  'current',
  'radar',
  'players',
  'archive',
  'replays',
  'decks',
  'bans',
  'settings',
] as const;
export type AnalyticsFeature = (typeof ANALYTICS_FEATURES)[number];
export const ANALYTICS_SECTIONS = [
  'review_core',
  'review_combat',
  'review_support',
  'review_summary',
  'review_opponents',
  'review_contribution',
  'review_distribution',
  'review_matrix',
  'review_logistics',
  'review_timeline',
  'timeline_overview',
  'timeline_life',
  'timeline_scatter',
  'timeline_settlement',
  'timeline_map',
  'profile_statistics',
  'profile_maps',
  'profile_encounters',
  'preferences_units',
  'preferences_categories',
  'statistics_leaderboard',
  'statistics_maps',
  'statistics_specs',
  'statistics_countries',
  'tracking_bans',
  'tracking_marks',
  'settings_general',
  'settings_appearance',
  'settings_navigation',
  'settings_connection',
  'settings_accounts',
  'settings_recording',
  'settings_cache',
  'settings_about',
] as const;
export type AnalyticsSection = (typeof ANALYTICS_SECTIONS)[number];
export const DIAGNOSTIC_ERROR_TYPES = [
  'Error',
  'TypeError',
  'RangeError',
  'ReferenceError',
  'SyntaxError',
  'URIError',
  'AggregateError',
  'AbortError',
  'TimeoutError',
  'NetworkError',
] as const;
export type DiagnosticErrorType = (typeof DIAGNOSTIC_ERROR_TYPES)[number];
export interface DiagnosticFrame {
  filename: string;
  lineno: number;
  colno: number;
}
export interface AnalyticsRuntimeSample {
  foreground: boolean;
  active: boolean;
  renderer_cpu_percent?: number;
  renderer_rss_mb?: number;
  renderer_processes?: number;
}
const appModules = new Set([
  'main.cjs',
  'index.cjs',
  'app.ts',
  'client.ts',
  'analyzer.ts',
  'tracker.ts',
  'files.ts',
  'service.ts',
  'watcher.ts',
  'parser.ts',
  'controller.ts',
]);
export function isDiagnosticFilename(value: string): boolean {
  return (
    appModules.has(value) || /^[A-Za-z][A-Za-z0-9_-]{0,64}-[A-Za-z0-9_-]{6,32}\.js$/.test(value)
  );
}
export function diagnosticFrames(stack: unknown): DiagnosticFrame[] {
  if (typeof stack !== 'string') return [];
  const frames = stack
    .split('\n')
    .slice(1, 31)
    .flatMap((line) => {
      const match = /[\\/]([^\\/():]+\.(?:ts|cjs|js)):(\d+):(\d+)\)?$/.exec(line.trim());
      if (!match || !isDiagnosticFilename(match[1]!)) return [];
      const lineno = Number(match[2]),
        colno = Number(match[3]);
      return lineno > 0 && lineno <= 10000000 && colno > 0 && colno <= 10000000
        ? [{ filename: match[1]!, lineno, colno }]
        : [];
    })
    .slice(0, 8);
  return frames;
}
export function hasAnalyticsChoice(config: { analyticsChoiceSaved: boolean }): boolean {
  return config.analyticsChoiceSaved;
}
