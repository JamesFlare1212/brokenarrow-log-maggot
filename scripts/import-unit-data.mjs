import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { nearestVersion } from '../packages/shared/src/units/versions.ts';

const repo = resolve(process.argv[2] ?? '../BA-Units');
const revision = execFileSync('git', ['-C', repo, 'rev-parse', 'HEAD'], {
  encoding: 'utf8',
}).trim();
if (
  execFileSync('git', ['-C', repo, 'status', '--porcelain', '--', 'versions'], {
    encoding: 'utf8',
  }).trim()
)
  throw Error('Commit versioned data before importing it');
const out = fileURLToPath(new URL('../packages/shared/src/units/', import.meta.url));
const root = join(repo, 'versions');
const index = JSON.parse(readFileSync(join(root, 'index.json'), 'utf8'));
if (index.schemaVersion !== 1) throw Error('Unsupported BA-Units index');
function load(entry, file) {
  const bytes = readFileSync(join(root, entry.version, file), 'utf8').replaceAll('\r\n', '\n');
  if (createHash('sha256').update(bytes).digest('hex') !== entry.files[file])
    throw Error('Invalid data digest for ' + entry.version + ' ' + file);
  return JSON.parse(bytes);
}

function compile(entry) {
  const read = (file) => load(entry, file + '.json');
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

  if (manifest.game_version !== entry.version) throw Error('Unexpected game version');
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

  return catalog;
}

function partial(entry, base) {
  const data = load(entry, 'catalog.json');
  const meta = load(entry, 'replay-tables.json');
  if (
    data.version !== entry.version ||
    meta.version !== entry.version ||
    Object.keys(data.options).length !== Object.keys(base.options).length
  )
    throw Error('Incomplete versioned catalog');
  const types = new Map(meta.units.map(([id, type]) => [id, type]));
  const units = {};
  for (const [id, row] of Object.entries(data.units)) {
    const type = types.get(Number(id)) ?? base.units[id]?.type;
    if (!type) throw Error('Unknown unit type ' + id);
    units[id] = {
      ...base.units[id],
      name: row.name,
      type,
      role: row.role,
      category: row.category,
      country: data.unit_countries[id] ?? base.units[id]?.country ?? 0,
      baseCost: row.base_cost,
    };
  }
  const options = {};
  for (const [id, [unit, slot, order, cost, variant, name, suffix]] of Object.entries(
    data.options,
  )) {
    const option = base.options[id];
    if (
      option?.slot !== slot ||
      base.slots[slot].unit !== unit ||
      base.slots[slot].order !== order ||
      (option.variant ?? 0) !== variant ||
      (option.name ?? null) !== name ||
      (option.suffix ?? null) !== suffix
    )
      throw Error('Check changed equipment ' + id);
    options[id] = { ...option, cost };
  }
  return { units, options, slots: base.slots };
}

function difference(current, base) {
  const delta = {};
  for (const id of new Set([...Object.keys(current), ...Object.keys(base)])) {
    if (JSON.stringify(current[id]) !== JSON.stringify(base[id])) delta[id] = current[id] ?? null;
  }
  return delta;
}

const base = compile(index.versions.find((e) => e.version === '1.3.0'));
const history = {},
  catalogs = new Map();
for (const entry of index.versions) {
  if (!/^\d+(?:\.\d+){2,3}$/.test(entry.version) || Object.hasOwn(history, entry.version))
    throw Error('Invalid or duplicate version');
  const next =
    entry.kind === 'snapshot'
      ? compile(entry)
      : entry.files['catalog.json']
        ? partial(entry, base)
        : null;
  if (!next) continue;
  catalogs.set(entry.version, next);
  const delta = {};
  for (const key of ['units', 'slots', 'options']) delta[key] = difference(next[key], base[key]);
  history[entry.version] = delta;
  console.log(
    entry.version,
    Object.keys(next.units).length,
    'units',
    Object.keys(next.options).length,
    'options',
  );
}
if (!Object.hasOwn(history, base.version)) throw Error('Missing base version');
const sources = { repo: 'JamesFlare1212/BA-Units', revision, versions: Object.keys(history) };
for (const entry of index.versions) {
  if (!entry.observations) continue;
  const { version, loadouts } = load(entry, 'observed-loadouts.json');
  if (version !== entry.version || loadouts.length !== entry.observations)
    throw Error('Invalid observed loadout data');
  const resolved = nearestVersion(version, sources.versions);
  const data = catalogs.get(resolved);
  if (!data) continue;
  const mismatches = loadouts.filter(({ UnitId, Options, Cost }) => {
    const parts = Options.map((id) => data.options[id]);
    if (
      !data.units[UnitId] ||
      parts.some((option) => !option || data.slots[option.slot]?.unit !== UnitId)
    )
      return true;
    return Cost !== parts.reduce((s, part) => s + part.cost, data.units[UnitId].baseCost);
  });
  console.log(
    version,
    loadouts.length,
    'observed loadouts compared with',
    resolved,
    mismatches.length,
    'differences',
  );
  if (mismatches.length && resolved === version)
    throw Error('Recorded prices differ from catalog for ' + version);
}
for (const [name, data] of Object.entries({ catalog: base, history, sources }))
  writeFileSync(join(out, name + '.json'), JSON.stringify(data) + '\n');
