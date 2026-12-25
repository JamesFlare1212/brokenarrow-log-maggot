import { Icon, isIconName } from '@ba/unit-icons/dynamic';
import { gameDataMatch } from '@ba/shared';
import { CircleMinus, CircleQuestionMark, Info, Layers } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverTitle,
  PopoverTrigger,
} from '@/components/ui/popover';
import { useI18n } from '@/hooks/useI18n';
import { controlShapeClasses } from '@/lib/surfaces';
import { cn } from '@/lib/utils';
import { signed, type Unit } from './model';
import { useTimeline } from './presentation';

export function UnitLoadout({ unit }: { unit: Unit }) {
  const { data } = useTimeline();
  const { locale, t } = useI18n();
  const options = unit.options.map((id) => {
    const entry = data.optionDetails?.[id];
    return { id, choice: entry?.unitId === unit.unitId ? entry : undefined };
  });
  const count = options.length;
  const total = options.reduce<number | null>(
    (sum, { choice }) => (choice?.cost != null && sum !== null ? sum + choice.cost : null),
    0,
  );
  return (
    <section className="grid gap-2 text-xs tabular-nums" data-testid="unit-loadout">
      <div className="flex flex-wrap items-center justify-between gap-x-1 gap-y-2">
        <div className="flex items-center gap-1.5 @max-[17rem]/record:gap-1">
          <Layers className="size-4" aria-hidden />
          <h4 className="text-sm font-semibold">{t('timeline.loadout')}</h4>
          <span className="text-muted-foreground">{t('timeline.optionCount', { count })}</span>
        </div>
        <Popover>
          <PopoverTrigger
            render={
              <Button
                variant="ghost"
                size="xs"
                className="-my-0.5 ml-auto gap-1.5 px-1 text-muted-foreground @max-[17rem]/record:gap-1"
              />
            }
          >
            {t('timeline.optionPrice')}
            {count > 1 && (
              <strong className={cn('text-sm font-semibold', !!total && 'text-unit-price')}>
                {total === null ? '—' : signed(total)}
              </strong>
            )}
            <Info className="size-3.5" aria-hidden />
          </PopoverTrigger>
          <PopoverContent side="top" align="end" className="max-w-[calc(100vw-2rem)] gap-1">
            <PopoverTitle>{t('timeline.optionPrice')}</PopoverTitle>
            <PopoverDescription>
              {total === null || !data.dataVersion
                ? t('timeline.optionUnknown')
                : t(
                    gameDataMatch(data.clientVersion)?.fallback === false
                      ? 'timeline.optionCost'
                      : 'timeline.optionFallback',
                    { version: data.dataVersion },
                  )}
            </PopoverDescription>
          </PopoverContent>
        </Popover>
      </div>
      <ul
        className={cn(controlShapeClasses, 'flex flex-wrap overflow-hidden bg-foreground/[.045]')}
      >
        {options.map(({ id, choice }, index) => (
          <li
            key={id + ':' + index}
            className={cn(
              '@container/option relative min-w-0 grow basis-full @[17rem]/record:basis-1/2',
              (count === 3 || count >= 5) && '@[33rem]/record:basis-1/3',
              'before:absolute before:inset-x-3 before:-top-(--frame-stroke) before:border-t before:border-border after:absolute after:inset-y-2.5 after:-left-(--frame-stroke) after:border-l after:border-border',
            )}
          >
            <div
              className={cn(
                "grid h-full grid-cols-[minmax(0,1fr)_auto] content-center items-center gap-x-1.5 gap-y-0.75 p-2.5 [grid-template-areas:'icon_price'_'name_name'_'slot_slot']",
                '@max-[10.5rem]/option:grid-rows-[auto_1fr_auto] @max-[10.5rem]/option:items-start',
                "@[10.5rem]/option:grid-cols-[auto_minmax(0,1fr)_auto] @[10.5rem]/option:[grid-template-areas:'icon_name_price'_'icon_slot_slot']",
                count < 4
                  ? '@[10.5rem]/option:gap-x-1.75 @[10.5rem]/option:px-3 @[21rem]/record:py-3'
                  : "@[31.25rem]/record:[grid-template-areas:'icon_name_name'_'icon_slot_price']",
                count < 4 &&
                  "@[25rem]/option:grid-cols-[auto_minmax(0,1fr)_auto_auto] @[25rem]/option:gap-x-3 @[25rem]/option:py-2.5 @[25rem]/option:[grid-template-areas:'icon_name_slot_price']",
              )}
            >
              <span
                className="flex h-4.75 w-8.5 items-center [grid-area:icon] @[10.5rem]/option:justify-center"
                aria-hidden
              >
                {isIconName(choice?.icon) ? (
                  <Icon name={choice.icon} gameVersion={data.dataVersion} width={34} height={19} />
                ) : choice ? (
                  <CircleMinus className="size-4 text-muted-foreground" />
                ) : (
                  <CircleQuestionMark className="size-4 text-muted-foreground" />
                )}
              </span>
              <strong className="min-w-0 text-[13px] leading-4.5 font-semibold wrap-anywhere [grid-area:name]">
                {choice?.[locale] ?? t('unknown')}
              </strong>
              <span className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 wrap-anywhere text-muted-foreground [grid-area:slot]">
                {choice?.[locale === 'zh' ? 'slotZh' : 'slotEn']}
                <span className="font-mono text-[11.5px]">#{id}</span>
              </span>
              <span
                className={cn(
                  'justify-self-end text-[13px] leading-4.5 whitespace-nowrap [grid-area:price]',
                  choice?.cost ? 'font-semibold text-unit-price' : 'text-muted-foreground',
                )}
              >
                {choice?.cost != null ? signed(choice.cost) : '—'}
              </span>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
