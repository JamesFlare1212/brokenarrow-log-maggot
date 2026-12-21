import { createHash } from 'node:crypto';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const revision = '97c654cff94f037fe6a13f0dc807b5fe4e86bcf9';
const root = fileURLToPath(new URL('../', import.meta.url));
if (!process.argv[2]) throw Error('Pass the BA-Units repository at ' + revision);
const directory = resolve(process.argv[2], 'output');
const source = createHash('sha256');
function read(file) {
  const bytes = readFileSync(join(directory, file + '.json'), 'utf8').replaceAll('\r\n', '\n');
  source.update(bytes);
  return JSON.parse(bytes);
}
const manifest = read('manifest');
const units = read('tables/Units'),
  slots = read('tables/Modifications'),
  options = read('tables/Options');
const countries = read('tables/Countries'),
  zh = read('localization/chi'),
  en = read('localization/eng');
const turretWeapons = Map.groupBy(read('tables/TurretWeapons'), (x) => x.TurretId);
const weaponAmmo = Map.groupBy(read('tables/WeaponAmmunitions'), (x) => x.WeaponId);
const ammo = table(read('tables/Ammunitions'), (x) => x.HUDIcon);
const weaponPictures = table(read('tables/Weapons'), (x) => x.HUDIcon);
const sha256 = source.digest('hex');
if (sha256 !== '64007222bea11665fe89e60166f35876fd53bbd3233847c231ae181cc54db4cc')
  throw Error('Unexpected BA-Units export. Check the pinned revision ' + revision);
const { names } = JSON.parse(
  readFileSync(new URL(import.meta.resolve('@ba/unit-icons/icons.json')), 'utf8'),
);
function icon(key) {
  const name = names[key?.replaceAll('\\', '/')];
  if (!name) throw Error('Missing SVG for ' + key);
  return name;
}
const weapons = new Map(
  Object.entries(names)
    .filter(([key]) => key.startsWith('weapons/'))
    .map(([key, name]) => [key.slice('weapons/'.length).toUpperCase(), name]),
);
function turretIcon(option, unitId) {
  const ids = Object.entries(option)
    .filter(([key, id]) => id && /^Turret\d+Id$/.test(key))
    .flatMap(([, id]) => turretWeapons.get(id) ?? [])
    .map((row) => row.WeaponId);
  if (/^(MLRS|ARTY|MORTAR|TOCHKA)_|^(STINGER|AIM9|HELFIRE_AA)_MOD$/.test(option.OptionPicture)) {
    const rounds = ids
      .flatMap((id) => weaponAmmo.get(id) ?? [])
      .filter((row) => row.UnitId === unitId);
    const pictures = new Set(rounds.map((row) => ammo[row.AmmunitionId]));
    const [picture] = pictures;
    return picture && pictures.size === 1 ? icon('ammo/' + picture) : icon('icons/ammo type');
  }
  const pictures = new Set(ids.map((id) => weaponPictures[id]));
  const [picture] = pictures;
  if (picture && pictures.size === 1) return weapons.get(picture.toUpperCase());
}
function optionIcon(option, unitId) {
  const key = option.OptionPicture;
  if (!key || key === 'EMPTY') return;
  const weapon = weapons.get(key.replace(/-OptIcon$/, '').toUpperCase());
  if (weapon) return weapon;
  if (names['ammo/AMMO_' + key]) return names['ammo/AMMO_' + key];
  if (/^ARMOR[123]$/.test(key)) return icon('icons/Armor');
  if (/^FUEL[123]$/.test(key)) return icon('icons/Fuel');
  if (/^OPTIC[12]$/.test(key)) return icon('icons/Optics');
  if (key === 'APS' || key.endsWith('_APS')) return icon('icons/APS');
  if (key === 'ECM' || key.endsWith('_ECM')) return icon('icons/ECM');
  if (key === 'SMOKE' || key === 'SMOKE_ARMOR') return icon('icons/Smoke screen');
  if (key === 'LASER') return icon('icons/Laser designation');
  if (key === 'ENGINE2') return icon('icons/Mobility Icon');
  if (key === 'AZP23_RADAR') return icon('icons/Ability_Radar');
  if (key === 'MOD_INF_SEATS') return icon('icons/Seats');
  if (key === 'MOD_CARGO') return icon('icons/Load capacity');
  if (option.ThumbnailOverride) return icon(option.ThumbnailOverride);
  if (option.ReplaceUnitId) return unitInfo[option.ReplaceUnitId]?.icon;
  return turretIcon(option, unitId) ?? icon('icons/Modification Icon');
}
function label(dict, entry) {
  const key = entry.UIName?.trim();
  const text =
    dict[key?.toLowerCase()] || (!/custom_(option|slot)_/i.test(key) && key) || entry.Name;
  return text?.replace(/<[^>]+>/g, '').trim();
}
function table(rows, entry) {
  const values = Object.fromEntries(rows.map((x) => [x.Id, entry(x)]));
  if (Object.keys(values).length !== rows.length) throw Error('Repeated numeric ID');
  return values;
}
const slotInfo = table(slots, (x) => ({
  unit: x.UnitId,
  order: x.Order,
  zh: label(zh, x),
  en: label(en, x),
}));
const unitInfo = table(units, (x) => ({
  name: x.HUDName.trim(),
  icon: icon(x.ThumbnailFileName),
  type: x.Type,
  role: x.Role,
  category: x.CategoryType,
  country: x.CountryId,
  baseCost: x.Cost,
}));
const catalog = {
  revision,
  sha256,
  version: manifest.game_version,
  countries: table(countries, (x) => x.Name),
  units: unitInfo,
  slots: slotInfo,
  options: table(options, (x) => ({
    slot: x.ModificationId,
    cost: x.Cost,
    zh: label(zh, x),
    en: label(en, x),
    name: x.ReplaceUnitName || undefined,
    variant: x.ReplaceUnitId || undefined,
    suffix: x.ConcatenateWithUnitName || undefined,
    icon: x.ThumbnailOverride ? icon(x.ThumbnailOverride) : undefined,
    optionIcon: optionIcon(x, slotInfo[x.ModificationId].unit),
  })),
};
for (const slot of slots)
  if (!catalog.units[slot.UnitId]) throw Error('Unknown parent unit ' + slot.UnitId);
for (const option of options)
  if (!catalog.slots[option.ModificationId]) throw Error('Unknown slot ' + option.ModificationId);
const out = join(root, 'packages/shared/src/units');
mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'catalog.json'), JSON.stringify(catalog) + '\n');
console.log(
  manifest.game_version,
  units.length,
  'units',
  slots.length,
  'slots',
  options.length,
  'options',
  sha256,
);
