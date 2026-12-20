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
const sha256 = source.digest('hex');
if (sha256 !== '8c5ecec215e895a4f53a4f0e40842aff317903c023a5cc3d2a81b75fd63f05be')
  throw Error('Unexpected BA-Units export. Check the pinned revision ' + revision);
const { names } = JSON.parse(
  readFileSync(new URL(import.meta.resolve('@ba/unit-icons/icons.json')), 'utf8'),
);
function icon(key) {
  const name = names[key?.replaceAll('\\', '/')];
  if (!name) throw Error('Missing unit SVG for ' + key);
  return name;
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
const catalog = {
  revision,
  sha256,
  version: manifest.game_version,
  countries: table(countries, (x) => x.Name),
  units: table(units, (x) => ({
    name: x.HUDName.trim(),
    icon: icon(x.ThumbnailFileName),
    type: x.Type,
    role: x.Role,
    category: x.CategoryType,
    country: x.CountryId,
    baseCost: x.Cost,
  })),
  slots: table(slots, (x) => ({
    unit: x.UnitId,
    order: x.Order,
    zh: label(zh, x),
    en: label(en, x),
  })),
  options: table(options, (x) => ({
    slot: x.ModificationId,
    cost: x.Cost,
    zh: label(zh, x),
    en: label(en, x),
    name: x.ReplaceUnitName || undefined,
    variant: x.ReplaceUnitId || undefined,
    suffix: x.ConcatenateWithUnitName || undefined,
    icon: x.ThumbnailOverride ? icon(x.ThumbnailOverride) : undefined,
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
