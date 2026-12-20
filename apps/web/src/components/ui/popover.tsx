import type * as React from 'react';
import {
  Popover,
  PopoverContent as PopoverContentPrimitive,
  PopoverDescription as PopoverDescriptionPrimitive,
  PopoverTitle as PopoverTitlePrimitive,
  PopoverTrigger,
} from '@ui-sdk/react/popover';
import { cn } from '@/lib/utils';
import { glassOverlaySurfaceClasses, glassTooltipSurfaceClasses } from '@/lib/surfaces';

export const popoverSurfaceClasses = cn(
  glassOverlaySurfaceClasses,
  'z-50 flex w-72 flex-col gap-2.5 [--popover-inset:--spacing(2.5)] p-(--popover-inset) text-sm outline-hidden has-[>button:last-child]:rounded-[calc(var(--control-standard-radius)+var(--popover-inset))] has-[[data-slot=popover-header]:first-child>button:last-child]:rounded-[calc(var(--control-compact-radius)+var(--popover-inset))]',
);

export const popoverContentClasses = cn(
  popoverSurfaceClasses,
  'origin-(--transform-origin) duration-100 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95',
);

function PopoverContent({
  className,
  container = typeof document === 'undefined' ? undefined : document.body,
  align = 'center',
  alignOffset = 0,
  side = 'bottom',
  sideOffset = 4,
  variant = 'default',
  ...props
}: Omit<React.ComponentProps<typeof PopoverContentPrimitive>, 'className'> & {
  className?: string;
  variant?: 'default' | 'tooltip';
}) {
  return (
    <PopoverContentPrimitive
      container={container}
      align={align}
      alignOffset={alignOffset}
      side={side}
      sideOffset={sideOffset}
      className={cn(
        popoverContentClasses,
        variant === 'tooltip' && glassTooltipSurfaceClasses,
        className,
      )}
      {...props}
    />
  );
}

function PopoverHeader({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="popover-header"
      className={cn('flex flex-col gap-0.5 text-sm', className)}
      {...props}
    />
  );
}

function PopoverTitle({ className, ...props }: React.ComponentProps<typeof PopoverTitlePrimitive>) {
  return <PopoverTitlePrimitive className={cn('font-medium', className)} {...props} />;
}

function PopoverDescription({
  className,
  ...props
}: React.ComponentProps<typeof PopoverDescriptionPrimitive>) {
  return (
    <PopoverDescriptionPrimitive className={cn('text-muted-foreground', className)} {...props} />
  );
}

export { Popover, PopoverContent, PopoverDescription, PopoverHeader, PopoverTitle, PopoverTrigger };
