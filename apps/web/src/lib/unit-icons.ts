import { iconNames, type IconName } from '@ba/unit-icons/catalog';

const units = new Set<string>(iconNames.units);

export function isUnitIconName(name: unknown): name is IconName<'units'> {
  return typeof name === 'string' && units.has(name);
}
