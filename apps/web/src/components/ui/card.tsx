import * as React from 'react';
import { cn } from '@/lib/utils';
import { glassMaterialClasses, panelShapeClasses } from '@/lib/surfaces';

export const cardControlInsets =
  '[--card-text-inset:var(--card-control-inset)] [--card-block-inset:var(--card-control-inset)]';

const cardSurfaceClasses = cn(
  panelShapeClasses,
  'border border-(--glass-border) bg-(--glass-surface) text-card-foreground',
  glassMaterialClasses,
  '[[data-slot=card]_&]:backdrop-filter-none [[data-slot=dialog-content]_&]:backdrop-filter-none',
);

function Card({
  className,
  size = 'default',
  variant = 'default',
  ...props
}: React.ComponentProps<'div'> & {
  size?: 'default' | 'sm';
  variant?: 'default' | 'appearance';
}) {
  return (
    <div
      data-slot="card"
      data-size={size}
      data-variant={variant}
      className={cn(
        cardSurfaceClasses,
        'group/card flex flex-col gap-(--card-spacing) overflow-hidden py-(--card-block-inset) text-sm [--card-spacing:--spacing(4)] [--card-text-inset:calc(var(--card-spacing)+var(--spacing)*2)] [--card-block-inset:calc(var(--card-spacing)+var(--spacing))] has-data-[slot=card-footer]:pb-0 has-[>img:first-child]:pt-0 data-[size=sm]:[--card-spacing:--spacing(3)] data-[size=sm]:has-data-[slot=card-footer]:pb-0 has-[>img:last-child]:pb-0',
        '[--card-inner-radius:calc(var(--radius-panel)-var(--frame-stroke))] [--card-control-inset:calc(var(--panel-control-inset)-var(--frame-stroke))]',
        '[--card-media-inset:calc(var(--spacing)*2.5-1px)] [--card-media-radius:calc(var(--card-inner-radius)-var(--card-media-inset))] has-[>[data-slot=card-media]:last-child]:pb-0',
        variant === 'appearance' && 'transition-colors hover:border-foreground/20',
        className,
      )}
      {...props}
    />
  );
}

function CardHeader({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="card-header"
      className={cn(
        'group/card-header @container/card-header grid auto-rows-min items-start gap-1 rounded-t-(--card-inner-radius) [corner-shape:squircle] px-(--card-text-inset) has-data-[slot=card-action]:grid-cols-[1fr_auto] has-data-[slot=card-description]:grid-rows-[auto_auto] [.border-b]:pb-(--card-spacing)',
        className,
      )}
      {...props}
    />
  );
}

function CardTitle({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="card-title"
      className={cn(
        "font-heading text-base leading-snug font-medium group-data-[size=sm]/card:text-sm [&>svg]:shrink-0 [&>svg:not([class*='size-'])]:size-[1em]",
        className,
      )}
      {...props}
    />
  );
}

function CardDescription({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="card-description"
      className={cn('text-sm text-muted-foreground', className)}
      {...props}
    />
  );
}

function CardAction({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="card-action"
      className={cn('col-start-2 row-span-2 row-start-1 self-start justify-self-end', className)}
      {...props}
    />
  );
}

function CardContent({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div data-slot="card-content" className={cn('px-(--card-text-inset)', className)} {...props} />
  );
}

function CardMedia({ className, ...props }: React.ComponentProps<'figure'>) {
  return (
    <figure
      data-slot="card-media"
      className={cn(
        'mx-(--card-media-inset) mt-auto mb-(--card-media-inset) overflow-hidden rounded-(--card-media-radius) [corner-shape:squircle] bg-muted',
        className,
      )}
      {...props}
    />
  );
}

function CardFooter({
  className,
  variant = 'default',
  ...props
}: React.ComponentProps<'div'> & { variant?: 'default' | 'plain' }) {
  return (
    <div
      data-slot="card-footer"
      className={cn(
        'flex items-center px-(--card-text-inset) py-(--card-block-inset)',
        variant === 'default' && 'border-t bg-muted/50',
        className,
      )}
      {...props}
    />
  );
}

export {
  Card,
  CardHeader,
  CardMedia,
  CardFooter,
  CardTitle,
  CardAction,
  CardDescription,
  CardContent,
  cardSurfaceClasses,
};
