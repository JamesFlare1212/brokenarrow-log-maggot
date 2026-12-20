'use client';

import { controlShapeClasses } from '@/lib/surfaces';
import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';
import { Toggle as TogglePrimitive } from '@ui-sdk/react/toggle';
import { cardSurfaceClasses } from '@/components/ui/card';

const toggleVariants = cva(
  "group/toggle inline-flex items-center justify-center gap-1 text-sm font-medium whitespace-nowrap transition-all outline-none hover:bg-muted hover:text-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 data-disabled:pointer-events-none data-disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-destructive/20 data-pressed:bg-muted dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: 'bg-transparent',
        outline: 'border border-input bg-transparent hover:bg-muted',
        filter:
          'border border-transparent bg-transparent hover:bg-muted/40 data-pressed:border-ring data-pressed:bg-accent data-pressed:text-accent-foreground',
        card: cn(
          cardSurfaceClasses,
          'has-[>[data-slot=card-preview]]:[--preview-inset:--spacing(2)] has-[>[data-slot=card-preview]]:p-(--preview-inset)',
          'hover:border-foreground/20 hover:bg-(--glass-surface) data-pressed:border-(--appearance-selection) data-pressed:bg-(--glass-surface)',
        ),
        sphere: 'rounded-full bg-transparent hover:bg-transparent data-pressed:bg-transparent',
      },
      size: {
        default:
          'h-(--control-standard) min-w-(--control-standard) px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2',
        sm: "h-(--control-compact) min-w-(--control-compact) px-2.5 text-[0.8rem] has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3.5",
        lg: 'h-(--control-large) min-w-(--control-large) px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2',
      },
    },
    compoundVariants: [
      {
        variant: ['default', 'outline', 'filter'],
        className: controlShapeClasses,
      },
    ],
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

function Toggle({
  className,
  variant = 'default',
  size = 'default',
  ...props
}: React.ComponentProps<typeof TogglePrimitive> & VariantProps<typeof toggleVariants>) {
  return (
    <TogglePrimitive
      data-slot="toggle"
      className={cn(toggleVariants({ variant, size, className }))}
      {...props}
    />
  );
}

export { Toggle, toggleVariants };
