import { Icon } from '@ba/unit-icons/dynamic';
import { useContext } from 'react';
import { ReplayContext } from './replay-context';
import { isUnitIconName } from '@/lib/unit-icons';
import type { Unit } from './model';

export const silhouetteClass = 'h-auto w-9 shrink-0 @[40rem]/ledger:w-11 @[55rem]/ledger:w-14';
export function UnitSilhouette({
  unit,
  className = silhouetteClass,
}: {
  unit: Unit;
  className?: string;
}) {
  const key = unit.icon;
  const gameVersion = useContext(ReplayContext)?.data.dataVersion;
  return key && isUnitIconName(key) ? (
    <Icon
      name={key}
      gameVersion={gameVersion}
      data-unit-class={unit.unitClass ?? 'unknown'}
      className={className}
    />
  ) : (
    <svg
      data-unit-class="unknown"
      viewBox="0 0 68 34"
      aria-hidden="true"
      fill="currentColor"
      className={className}
    >
      <path fillRule="evenodd" d="M33 3l16 14-16 13-16-13zm0 5L23 17l10 8 10-8z" />
    </svg>
  );
}
