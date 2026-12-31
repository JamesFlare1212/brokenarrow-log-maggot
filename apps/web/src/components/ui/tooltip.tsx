'use client';

import type * as React from 'react';
import {
  Tooltip as TooltipPrimitive,
  TooltipContent as TooltipContentPrimitive,
  TooltipTrigger,
} from '@ui-sdk/react/tooltip';
import { cn } from '@/lib/utils';
import { glassTooltipSurfaceClasses } from '@/lib/surfaces';
import { popoverSurfaceClasses } from './popover';

function Tooltip({ delay = 0, ...props }: React.ComponentProps<typeof TooltipPrimitive>) {
  return <TooltipPrimitive delay={delay} {...props} />;
}

function TooltipContent({
  className,
  container = typeof document === 'undefined' ? undefined : document.body,
  side = 'top',
  align = 'center',
  alignOffset = 0,
  sideOffset,
  variant = 'default',
  ...props
}: Omit<React.ComponentProps<typeof TooltipContentPrimitive>, 'children' | 'className'> & {
  children?: React.ReactNode;
  className?: string;
  variant?: 'default' | 'popover';
}) {
  return (
    <TooltipContentPrimitive
      container={container}
      side={side}
      align={align}
      alignOffset={alignOffset}
      sideOffset={sideOffset ?? (variant === 'default' ? 10 : 0)}
      className={cn(
        variant === 'popover'
          ? popoverSurfaceClasses
          : 'z-50 inline-flex w-fit max-w-xs items-center gap-1.5 px-3 py-1.5 text-xs has-data-[slot=kbd]:pr-1.5 **:data-[slot=kbd]:relative **:data-[slot=kbd]:isolate **:data-[slot=kbd]:z-50 **:data-[slot=kbd]:rounded-(--radius-detail) **:data-[slot=kbd]:[corner-shape:squircle]',
        glassTooltipSurfaceClasses,
        className,
      )}
      {...props}
    />
  );
}

export { Tooltip, TooltipContent, TooltipTrigger };
