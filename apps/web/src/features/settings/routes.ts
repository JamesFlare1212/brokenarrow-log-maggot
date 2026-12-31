export const SETTINGS_TABS = [
  'general',
  'appearance',
  'navigation',
  'connection',
  'accounts',
  'recording',
  'cache',
  'about',
] as const;
export type SettingsTab = (typeof SETTINGS_TABS)[number];
export function settingsTabFromHash(hash: string): SettingsTab | null {
  if (hash === '#about' || hash === '#settings/updates') return 'about';
  if (hash === '#settings' || hash === '#settings/automation') return 'general';
  return SETTINGS_TABS.find((tab) => hash === `#settings/${tab}`) ?? null;
}
