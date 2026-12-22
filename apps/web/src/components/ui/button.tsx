import { controlShapeClasses } from '@/lib/surfaces';
import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';
import { Button as ButtonPrimitive } from '@ui-sdk/react/button';

const buttonVariants = cva(
  [
    controlShapeClasses,
    'in-data-[slot=card]:data-[joined=flush]:rounded-none in-[table]:data-[joined=flush]:rounded-none',
    '[--badge-height:--spacing(5)] [--badge-inset:calc((var(--button-height)-var(--badge-height))/2)] has-[>[data-slot=badge]:last-child]:pe-[calc(var(--badge-inset)-var(--frame-stroke))] [&>[data-slot=badge]:last-child]:h-(--badge-height) [&>[data-slot=badge]:last-child]:rounded-[max(0px,min(var(--radius-control),var(--button-height)/2)-var(--badge-inset))]',
    '[--avatar-inset:--spacing(1.5)] has-[>[data-slot=avatar][data-square]:first-child]:rounded-[calc(var(--radius-detail)+var(--avatar-inset))] has-[>[data-slot=avatar][data-square]:first-child]:py-[calc(var(--avatar-inset)-var(--frame-stroke))] has-[>[data-slot=avatar][data-square]:first-child]:ps-[calc(var(--avatar-inset)-var(--frame-stroke))]',
    "group/button inline-flex shrink-0 items-center justify-center h-(--button-height) border border-transparent bg-clip-padding text-sm font-medium whitespace-nowrap transition-all outline-none select-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 active:not-aria-[haspopup]:translate-y-px disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  ],
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground hover:bg-primary/80',
        outline:
          'border-border bg-muted/50 text-foreground hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground',
        secondary:
          'bg-secondary text-secondary-foreground hover:bg-[color-mix(in_oklch,var(--secondary),var(--foreground)_5%)] aria-expanded:bg-secondary aria-expanded:text-secondary-foreground',
        overlay: 'bg-transparent',
        ghost:
          'text-foreground hover:bg-muted hover:text-foreground aria-[haspopup]:aria-expanded:bg-muted aria-[haspopup]:aria-expanded:text-foreground dark:hover:bg-muted/50',
        destructive:
          'bg-destructive/10 text-destructive hover:bg-destructive/20 focus-visible:border-destructive/40 focus-visible:ring-destructive/20 dark:bg-destructive/20 dark:hover:bg-destructive/30 dark:focus-visible:ring-destructive/40',
        link: 'text-primary underline-offset-4 hover:underline',
      },
      size: {
        default:
          '[--button-height:var(--control-standard)] gap-1.5 px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2',
        xs: "[--button-height:var(--control-inset)] gap-1 px-2 text-xs has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3",
        sm: "[--button-height:var(--control-compact)] gap-1 px-2.5 text-[0.8rem] has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3.5",
        lg: '[--badge-height:--spacing(6)] [&>[data-slot=badge]:last-child]:min-w-(--badge-height) [--button-height:var(--control-large)] gap-1.5 px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2',
        icon: '[--button-height:var(--control-standard)] w-(--button-height)',
        'icon-xs':
          "[--button-height:var(--control-inset)] w-(--button-height) [&_svg:not([class*='size-'])]:size-3",
        'icon-sm':
          "[--button-height:var(--control-compact)] w-(--button-height) [&_svg:not([class*='size-'])]:size-3.5",
        'icon-lg': '[--button-height:var(--control-large)] w-(--button-height)',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

function Button({
  className,
  variant = 'default',
  size = 'default',
  ...props
}: Omit<React.ComponentProps<typeof ButtonPrimitive>, 'children' | 'className'> & {
  children?: React.ReactNode;
  className?: string;
} & VariantProps<typeof buttonVariants>) {
  return (
    <ButtonPrimitive
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  );
}

function SplitButtonGroup({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      role="group"
      data-slot="split-button-group"
      className={cn(
        'inline-flex [&_button:not([data-menu-trigger])]:rounded-e-none [&_button[data-menu-trigger]]:rounded-s-none [&_button[data-menu-trigger]]:border-s-0',
        className,
      )}
      {...props}
    />
  );
}

export { Button, buttonVariants, SplitButtonGroup };
