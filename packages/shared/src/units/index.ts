import type { TimelineUnitClass, TimelineOption } from '@ba/contracts';
import catalog from './catalog.json';
import history from './history.json';

type Definition = {
  name: string;
  icon?: string;
  type: number;
  role: number;
  category: number;
  country: number;
  baseCost: number;
};
type Slot = { unit: number; order: number; zh: string; en: string };
type Option = {
  slot: number;
  cost: number;
  zh: string;
  en: string;
  name?: string;
  variant?: number;
  suffix?: string;
  icon?: string;
  optionIcon?: string;
};
type Catalog = { units: Definition; slots: Slot; options: Option };
type Tables = { [K in keyof Catalog]: Record<string, Catalog[K] | null> };
const baseTables: Tables = catalog;
const changes: Record<string, Tables> = history;
export const unitCatalogVersion = catalog.version;

function lookup<K extends keyof Catalog>(
  table: K,
  id: string,
  version?: string,
): Catalog[K] | undefined {
  const delta = version && Object.hasOwn(changes, version) ? changes[version]?.[table] : undefined;
  const rows = delta && Object.hasOwn(delta, id) ? delta : baseTables[table];
  return Object.hasOwn(rows, id) ? (rows[id] ?? undefined) : undefined;
}

export function catalogUnit(id: string, dataVersion?: string) {
  return lookup('units', id, dataVersion);
}

export function unitClass(type: unknown, role: unknown): TimelineUnitClass | undefined {
  if (type === 2) return 'infantry';
  if (type === 8) return role === 73 ? 'gunship' : 'helicopter';
  if (type === 16)
    return role === 100 ? 'uav' : role === 162 ? 'bomber' : role === 163 ? 'transport' : 'fighter';
  if (type === 32) return 'ship';
  if (type !== 4) return;
  switch (role) {
    case 10:
      return 'ifv';
    case 11:
      return 'tank';
    case 12:
      return 'apc';
    case 13:
      return 'recon';
    case 14:
      return 'truck';
    case 15:
    case 130:
    case 132:
      return 'launcher';
    case 16:
      return 'air-defense';
    case 131:
    case 133:
      return 'artillery';
  }
}

function category(unit: Definition) {
  if (unit.category === 0) return 'recon';
  if (unit.type === 2) return 'inf';
  if (unit.type === 8) return 'heli';
  if (unit.type === 16) return 'jet';
  if ([15, 16].includes(unit.role)) return 'aa';
  if ([130, 131, 132, 133].includes(unit.role)) return 'arty';
  return unit.type === 4 ? 'armor' : null;
}

export function resolveLoadout(
  id: string,
  ids: readonly string[],
  details?: Record<string, TimelineOption>,
  dataVersion?: string,
) {
  const base = catalogUnit(id, dataVersion);
  if (!base) return;
  const choices = ids
    .flatMap((key) => {
      const choice = lookup('options', key, dataVersion);
      const slot = choice && lookup('slots', String(choice.slot), dataVersion);
      if (!slot || String(slot.unit) !== id || !choice) return [];
      if (details && !details[key])
        details[key] = {
          unitId: id,
          icon: choice.optionIcon,
          slotZh: slot.zh,
          slotEn: slot.en,
          zh: choice.zh,
          en: choice.en,
          cost: dataVersion && Object.hasOwn(changes, dataVersion) ? choice.cost : null,
        };
      return [{ slot, choice }];
    })
    .sort((a, b) => a.slot.order - b.slot.order);
  let variant = base,
    name,
    icon,
    suffix = '';
  for (const { choice } of choices) {
    if (choice.variant) variant = catalogUnit(String(choice.variant), dataVersion) ?? variant;
    if (choice.name) name = choice.name;
    if (choice.suffix) suffix += choice.suffix;
    if (choice.icon) icon = choice.icon;
  }
  return {
    unit: ((name ?? variant.name) + suffix).trim(),
    baseName: base.name,
    icon: icon ?? variant.icon,
    role: category(variant),
    unitClass: unitClass(variant.type, variant.role),
  };
}
