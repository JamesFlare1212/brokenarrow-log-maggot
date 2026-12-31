import { z } from 'zod';
import { RECORDING_QUALITIES, RECORDING_FPS, RECORDING_QUALITY_SCORE } from './recording';

export const PANELS = [
  'current',
  'radar',
  'players',
  'archive',
  'replays',
  'decks',
  'bans',
] as const;
const panelListSchema = z
  .array(z.enum([...PANELS, 'about', 'apm']))
  .transform((panels) => panels.filter((panel) => panel !== 'about' && panel !== 'apm'));
export const THEMES = ['dark', 'light', 'cyan', 'orange', 'violet', 'forest', 'ocean'] as const;
export const THEME_MODES = ['system', 'light', 'dark'] as const;
export const COLOR_SCHEMES = ['dark', 'cyan', 'orange', 'violet', 'forest', 'ocean'] as const;
export const GLASS_OPACITY = { min: 40, max: 100, step: 5, default: 50 } as const;
export const SIDEBAR_WIDTH_LIMITS = { min: 200, max: 400, default: 256 } as const;
export function legacyThemeMode(theme: unknown): ThemeMode {
  if (theme === undefined) return 'system';
  return ['light', 'cyan', 'orange'].includes(String(theme)) ? 'light' : 'dark';
}
export const configSchema = z.object({
  analyticsEnabled: z.boolean().default(false),
  analyticsChoiceSaved: z.boolean().default(false),
  logDir: z.string().max(4096).default(''),
  decksDir: z.string().max(4096).default(''),
  autoQueryCurrentMatch: z.boolean().default(true),
  banPollEnabled: z.boolean().default(true),
  matchSyncEnabled: z.boolean().default(true),
  banCardVisible: z.boolean().default(false),
  multiAccountBond: z.boolean().default(true),
  theme: z.enum(THEMES).default('dark'),
  themeMode: z.enum(THEME_MODES).default('system'),
  lightTheme: z.enum(COLOR_SCHEMES).optional(),
  darkTheme: z.enum(COLOR_SCHEMES).optional(),
  eloColorScheme: z.enum(['green-up', 'red-up']).default('green-up'),
  teamColorScheme: z.enum(['relative', 'fixed']).default('relative'),
  glassOpacity: z
    .number()
    .int()
    .min(GLASS_OPACITY.min)
    .max(GLASS_OPACITY.max)
    .default(GLASS_OPACITY.default),
  sidebarCollapsed: z.boolean().default(false),
  sidebarWidth: z
    .number()
    .int()
    .min(SIDEBAR_WIDTH_LIMITS.min)
    .max(SIDEBAR_WIDTH_LIMITS.max)
    .default(SIDEBAR_WIDTH_LIMITS.default),
  lang: z.enum(['zh', 'en']).default('zh'),
  panelOrder: panelListSchema.default([...PANELS]),
  hiddenPanels: z
    .array(z.enum([...PANELS, 'apm']))
    .transform((panels) => panels.filter((panel) => panel !== 'apm'))
    .default([]),
  collapsedPanels: panelListSchema.default(['decks']),
  replayEnabled: z.boolean().default(false),
  replayDisplayId: z.string().max(256).default(''),
  replayQuality: z.literal(RECORDING_QUALITIES).default(RECORDING_QUALITIES[0]),
  replayFps: z
    .number()
    .int()
    .min(RECORDING_FPS.min)
    .max(RECORDING_FPS.max)
    .multipleOf(RECORDING_FPS.step)
    .default(RECORDING_FPS.default),
  replayQualityScore: z
    .number()
    .int()
    .min(RECORDING_QUALITY_SCORE.min)
    .max(RECORDING_QUALITY_SCORE.max)
    .default(RECORDING_QUALITY_SCORE.default),
  replayAudio: z.enum(['default', 'off']).default('default'),
  replayMicrophone: z.boolean().default(true),
  replaySaveDir: z.string().max(4096).default(''),
});

export type Panel = (typeof PANELS)[number];
export type Theme = (typeof THEMES)[number];
export type ThemeMode = (typeof THEME_MODES)[number];
export type ColorScheme = (typeof COLOR_SCHEMES)[number];
export interface PublicConfig extends z.infer<typeof configSchema> {}
