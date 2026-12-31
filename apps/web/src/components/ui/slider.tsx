import * as React from 'react';
import {
  SliderControl,
  SliderIndicator,
  Slider as SliderRoot,
  SliderThumb,
  SliderTrack,
} from '@ui-sdk/react/slider';
import { cn } from '@/lib/utils';

function Slider<Value extends number | number[]>({
  className,
  defaultValue,
  value,
  min = 0,
  max = 100,
  'aria-label': label,
  'aria-labelledby': labelledBy,
  'aria-describedby': describedBy,
  ...props
}: React.ComponentProps<typeof SliderRoot<Value>>) {
  const shape = value ?? defaultValue;
  const thumbCount = Array.isArray(shape) ? shape.length : 1;

  return (
    <SliderRoot
      className={cn('flex items-center data-horizontal:w-full data-vertical:h-full', className)}
      thumbAlignment="edge"
      defaultValue={defaultValue}
      value={value}
      min={min}
      max={max}
      {...props}
    >
      <SliderControl className="relative flex min-h-6 w-full touch-none items-center select-none data-disabled:opacity-50 data-vertical:h-full data-vertical:min-h-40 data-vertical:w-auto data-vertical:flex-col">
        <SliderTrack className="relative grow overflow-hidden rounded-full bg-muted select-none data-horizontal:h-1 data-horizontal:w-full data-vertical:h-full data-vertical:w-1">
          <SliderIndicator className="bg-primary select-none data-horizontal:h-full data-vertical:w-full" />
        </SliderTrack>
        {Array.from({ length: thumbCount }, (_, index) => (
          <SliderThumb
            key={index}
            index={index}
            aria-label={label}
            aria-labelledby={labelledBy}
            aria-describedby={describedBy}
            className="relative block size-3 shrink-0 rounded-full border border-ring bg-background ring-ring/50 transition-[color,box-shadow] select-none after:absolute after:-inset-2 hover:ring-3 has-[:focus-visible]:ring-3 active:ring-3 disabled:pointer-events-none disabled:opacity-50"
          />
        ))}
      </SliderControl>
    </SliderRoot>
  );
}

export { Slider };
