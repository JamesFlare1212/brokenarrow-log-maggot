import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import { renderToStaticMarkup } from 'react-dom/server';
import * as icons from '@ba/unit-icons';
import { iconNames } from '@ba/unit-icons/catalog';
import { isIconName, preloadIcon } from '@ba/unit-icons/dynamic';
import { isUnitIconName } from '@/lib/unit-icons';
import manifest from '@ba/unit-icons/icons.json';
import catalog from '../packages/shared/src/units/catalog.json';
import { catalogUnit, resolveLoadout, unitCatalogVersion, gameDataVersion } from '@ba/shared';
import type { TimelineOption } from '@ba/contracts';
import { recordedReplay } from './timeline-fixture';
import { matchesFilter, noFilter } from '../apps/web/src/features/timeline/model';

describe('BA-Units and React silhouettes', () => {
  it('resolves the historical name and price of option 1217 without borrowing future data', () => {
    const price = (version: string) => {
      const details: Record<string, TimelineOption> = {};
      resolveLoadout('307', ['1217'], details, gameDataVersion(version));
      return details['1217'];
    };
    expect(price('1.2.2.1')).toMatchObject({ cost: 60, en: expect.stringContaining('Kh-25M') });
    expect(price('1.2.2.10')?.cost).toBe(60);
    expect(price('1.3.0')).toMatchObject({ cost: 75, en: '4x Kh-38M' });
    expect(price('1.5.0')?.cost).toBe(75);
    expect(price('1.0.6.p')?.cost).toBeNull();
    expect(gameDataVersion('1.1.0.2.PTEStage3_12')).toBeUndefined();
    expect(gameDataVersion('1.0.12.2')).toBe('1.0.8.rc2');
    expect(gameDataVersion('1.4.0')).toBe('1.3.0.1');
    expect(gameDataVersion('1.5.0')).toBe('1.5.0');
    expect(gameDataVersion('1.2.2.1.3.PTEVLD3')).toBe('1.2.2.1.3.PTEVLD3');
    expect(gameDataVersion('1.5.0.3')).toBe('1.5.0.2');
    expect(catalogUnit('712', '1.3.0')).toBeUndefined();
    expect(catalogUnit('712', '1.5.0.1')?.baseCost).toBe(50);
  });
  it('pins the option, chassis and price triples verified against BAX 1.5.0.1', () => {
    const prices = Object.entries(catalog.options).map(([id, option]) => [
      id,
      catalog.slots[String(option.slot) as keyof typeof catalog.slots].unit,
      option.cost,
    ]);
    expect(createHash('sha256').update(JSON.stringify(prices)).digest('hex')).toBe(
      'e55680f8c4f3fb89e5cfa9724c8014aa179f5f6193783d982f2c5020c3ca3546',
    );
  });
  it('loads every published icon and keeps unit silhouettes separate from equipment', async () => {
    const names = [...Object.values(manifest.names), ...Object.keys(manifest.copies)];
    expect(iconNames.units).toHaveLength(678);
    expect(names).toHaveLength(1814);
    expect(Object.values(iconNames).flat().sort()).toEqual([...names].sort());
    expect(Object.keys(icons).filter(isIconName).sort()).toEqual([...names].sort());
    for (const name of names) {
      if (!isIconName(name)) throw Error('No icon for ' + name);
      const Icon = icons[name];
      expect(Icon.displayName).toBe(name);
      expect(await preloadIcon(name)).toBe(Icon);
      const svg = renderToStaticMarkup(<Icon className="unit" size={56} />);
      expect(svg).toContain('aria-hidden="true"');
      if (isUnitIconName(name)) expect(svg).toContain('width="56" height="28"');
      expect(svg).toContain('fill="currentColor"');
      expect(svg).toMatch(/<path d="M[0-9mMlLcCsSqQtTvVhHaAzZ .,+-]+[Zz]"/);
      expect(svg).not.toMatch(/<image|<script|base64|data:image|href=|foreignObject/i);
    }
    expect(isUnitIconName('WeaponKab500Icon')).toBe(false);
    expect(isIconName('__proto__')).toBe(false);
    expect(isIconName('constructor')).toBe(false);
  });
  it('labels informative glyphs, overrides SVG dimensions, and escapes text', () => {
    const svg = renderToStaticMarkup(
      <icons.RuSu57Icon title={'A < B'} width={70} height={40} color="blue" data-unit="44" />,
    );
    expect(svg).toContain('role="img"');
    expect(svg).toContain('aria-labelledby=');
    expect(svg).toContain('A &lt; B');
    expect(svg).toContain('width="70" height="40"');
    expect(svg).toContain('color="blue"');
    expect(svg).not.toContain('aria-hidden');
  });
  it('resolves the full published export and only applies options belonging to that chassis', () => {
    expect(unitCatalogVersion).toBe('1.5.0.2');
    expect(Object.keys(catalog.units)).toHaveLength(550);
    expect(Object.keys(catalog.slots)).toHaveLength(617);
    expect(Object.keys(catalog.options)).toHaveLength(2051);
    for (const [id, unit] of Object.entries(catalog.units)) {
      expect(catalogUnit(id)).toEqual(unit);
      expect(isUnitIconName(unit.icon)).toBe(true);
    }
    for (const [id, value] of Object.entries(catalog.options)) {
      const slot = catalog.slots[String(value.slot) as keyof typeof catalog.slots];
      const selected = resolveLoadout(String(slot.unit), [id]);
      expect(selected && isUnitIconName(selected.icon)).toBe(true);
      if ('optionIcon' in value) expect(isIconName(value.optionIcon)).toBe(true);
      expect(value.zh && value.en).toBeTruthy();
    }
    expect(resolveLoadout('22', ['15'])).toMatchObject({
      unit: 'M1296 Dragoon',
      baseName: 'Stryker ICV',
      icon: 'UsIcvDragonIcon',
    });
    expect(resolveLoadout('44', ['15'])).toMatchObject({
      unit: 'Su-57',
      icon: 'RuSu57Icon',
      unitClass: 'fighter',
    });
    expect(resolveLoadout('44', ['999999'])).toEqual(resolveLoadout('44', []));
    expect(resolveLoadout('99999', [])).toBeUndefined();
    expect(catalogUnit('__proto__')).toBeUndefined();
  });
  it('keeps historical chassis, overrides and option icons on the same build', () => {
    expect(catalogUnit('718', '1.3.0.1')?.icon).toBe('Dlc2EstsofIcon');
    expect(catalogUnit('718', '1.5.0.2')?.icon).toBe('UsOfficerEstIcon');
    expect(resolveLoadout('453', ['1949'], undefined, '1.0.8.rc2')?.icon).toBe('UsBookerIcon');
    expect(resolveLoadout('453', ['1949'], undefined, '1.1.0.2')?.icon).toBe('UsBooker50MmIcon');
    const details: Record<string, TimelineOption> = {};
    resolveLoadout('136', ['3038'], details, '1.5.0.2');
    expect(details['3038']?.icon).toBe('Dlc3SpecnazVympelRpoIcon');
    expect(catalog.options['530'].optionIcon).toBe('WeaponS400X4Icon');
  });
  it('retains the recorded paid price and provides both languages for the actual options', () => {
    const paratroopers = recordedReplay().data.sorties.find((unit) => unit.netId === '175349')!;
    expect(paratroopers).toMatchObject({
      unit: 'Airborne',
      baseName: 'Airborne NGWS',
      options: ['2069'],
      icon: 'UsParatroopersBasicIcon',
    });
    for (const search of ['Airborne', 'Airborne NGWS', '175349'])
      expect(matchesFilter(paratroopers, { ...noFilter, search })).toBe(true);
    const { data } = recordedReplay('10006426');
    const su = data.sorties.find((u) => u.netId === '163785')!;
    expect(su).toMatchObject({
      unitId: '44',
      unit: 'Su-57',
      cost: 395,
      icon: 'RuSu57Icon',
      options: ['1105', '1112'],
    });
    expect(catalogUnit('44')?.baseCost).toBe(225);
    expect(data.optionDetails?.['1607']?.icon).toBe('AmmoSmerchIcon');
    expect(data.optionDetails?.['2189']?.icon).toBe('UiAmmoTypeIcon');
    expect(data.optionDetails?.['309']?.icon).toBe('UiArmorIcon');
    expect(data.optionDetails?.['370']?.icon).toBeUndefined();
    expect(data.optionDetails?.['1105']).toMatchObject({
      icon: 'WeaponKab500Icon',
      slotEn: 'Forward bay',
      slotZh: '前弹舱',
      cost: 90,
    });
    expect(data.optionDetails?.['1112']).toMatchObject({
      icon: 'WeaponKh58UshkIcon',
      cost: 80,
      zh: expect.stringContaining('Kh-58UShK'),
    });
  });
});
