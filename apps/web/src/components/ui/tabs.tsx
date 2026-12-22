'use client';

import { controlShapeClasses } from '@/lib/surfaces';
import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';
import * as TabsPrimitive from '@ui-sdk/react/tabs';

function Tabs({
  className,
  orientation = 'horizontal',
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Tabs>) {
  return (
    <TabsPrimitive.Tabs
      orientation={orientation}
      data-slot="tabs"
      data-orientation={orientation}
      className={cn('group/tabs flex gap-2 data-horizontal:flex-col', className)}
      {...props}
    />
  );
}

const tabsListVariants = cva(
  'group/tabs-list inline-flex w-fit items-center justify-center [--tabs-inset:3px] p-(--tabs-inset) text-muted-foreground group-data-vertical/tabs:h-fit group-data-vertical/tabs:flex-col',
  {
    variants: {
      size: {
        default: 'group-data-horizontal/tabs:h-(--control-standard)',
        lg: 'max-w-full min-h-(--control-large)',
      },
      variant: {
        default: [
          'items-stretch [--tabs-row-height:calc(var(--control-standard)-var(--tabs-inset)*2)]',
          'group-data-vertical/tabs:[--tabs-item-radius:min(var(--radius-control),var(--tabs-row-height)/2)]',
          'rounded-[calc(var(--tabs-item-radius,var(--radius-control))+var(--tabs-inset))] [corner-shape:squircle] bg-muted',
        ],
        line: 'gap-1 bg-transparent',
        navigation:
          'w-full min-h-0 items-stretch justify-start gap-0.5 bg-transparent [--tabs-inset:var(--navigation-inset)]',
      },
    },
    defaultVariants: {
      size: 'default',
      variant: 'default',
    },
  },
);

function TabsList({
  className,
  variant = 'default',
  size = 'default',
  onPointerDownCapture,
  onKeyDownCapture,
  onBlurCapture,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.TabsList> & VariantProps<typeof tabsListVariants>) {
  const [pointerFocus, setPointerFocus] = React.useState(false);
  return (
    <TabsPrimitive.TabsList
      data-slot="tabs-list"
      data-variant={variant}
      data-size={size}
      data-pointer-focus={variant === 'line' && pointerFocus ? true : undefined}
      onPointerDownCapture={(event) => {
        if (variant === 'line' && (event.target as Element).closest('[role="tab"]'))
          setPointerFocus(true);
        onPointerDownCapture?.(event);
      }}
      onKeyDownCapture={(event) => {
        setPointerFocus(false);
        onKeyDownCapture?.(event);
      }}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setPointerFocus(false);
        onBlurCapture?.(event);
      }}
      className={cn(tabsListVariants({ variant, size }), className)}
      {...props}
    />
  );
}

function TabsTrigger({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.TabsTab>) {
  return (
    <TabsPrimitive.TabsTab
      data-slot="tabs-trigger"
      className={cn(
        controlShapeClasses,
        'group-data-[size=lg]/tabs-list:flex-auto group-data-[size=lg]/tabs-list:min-w-0 group-data-[size=lg]/tabs-list:px-2.5 group-data-[size=lg]/tabs-list:whitespace-normal group-data-[size=lg]/tabs-list:text-balance group-data-[size=lg]/tabs-list:leading-4 viewport-max-479:group-data-[size=lg]/tabs-list:px-1.5 viewport-max-479:group-data-[size=lg]/tabs-list:text-[0.8125rem]',
        'group-data-[size=lg]/tabs-list:before:absolute group-data-[size=lg]/tabs-list:before:inset-x-0 group-data-[size=lg]/tabs-list:before:-inset-y-1',
        "relative inline-flex h-[calc(100%-1px)] flex-1 items-center justify-center gap-1.5 border border-transparent px-1.5 py-0.5 text-sm font-medium whitespace-nowrap text-foreground/60 transition-all group-data-vertical/tabs:w-full group-data-vertical/tabs:justify-start hover:text-foreground focus-visible:outline-1 focus-visible:outline-ring group-not-data-[variant=line]/tabs-list:focus-visible:border-ring group-not-data-[variant=line]/tabs-list:focus-visible:ring-[3px] group-not-data-[variant=line]/tabs-list:focus-visible:ring-ring/50 aria-disabled:pointer-events-none aria-disabled:opacity-50 has-data-[icon=inline-end]:pr-1 has-data-[icon=inline-start]:pl-1 dark:text-muted-foreground dark:hover:text-foreground group-data-[variant=default]/tabs-list:h-auto group-data-vertical/tabs:group-data-[variant=default]/tabs-list:h-(--tabs-row-height) group-data-[variant=default]/tabs-list:data-[selected]:shadow-sm [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        'group-data-[variant=line]/tabs-list:rounded-none group-data-[variant=line]/tabs-list:text-muted-foreground group-data-[variant=line]/tabs-list:hover:text-muted-foreground group-data-[variant=line]/tabs-list:focus-visible:outline-offset-1 group-data-[pointer-focus=true]/tabs-list:focus-visible:outline-none',
        'group-data-[variant=default]/tabs-list:data-[selected]:bg-background group-data-[variant=default]/tabs-list:data-[selected]:text-foreground dark:group-data-[variant=default]/tabs-list:data-[selected]:border-input dark:group-data-[variant=default]/tabs-list:data-[selected]:bg-input/30',
        'group-data-[variant=navigation]/tabs-list:h-(--control-large) viewport-max-767:group-data-[variant=navigation]/tabs-list:h-(--control-touch) group-data-[variant=navigation]/tabs-list:flex-none group-data-[variant=navigation]/tabs-list:gap-2.5 group-data-[variant=navigation]/tabs-list:border-0 group-data-[variant=navigation]/tabs-list:px-2 group-data-[variant=navigation]/tabs-list:font-normal group-data-[variant=navigation]/tabs-list:text-sidebar-foreground/80 group-data-[variant=navigation]/tabs-list:data-[selected]:font-medium group-data-[variant=navigation]/tabs-list:not-data-[selected]:hover:bg-foreground/5 group-data-[variant=navigation]/tabs-list:hover:text-sidebar-accent-foreground group-data-[variant=navigation]/tabs-list:data-[selected]:bg-sidebar-accent group-data-[variant=navigation]/tabs-list:data-[selected]:text-sidebar-accent-foreground group-data-[variant=navigation]/tabs-list:data-[selected]:border-transparent group-data-[variant=navigation]/tabs-list:data-[selected]:shadow-none',
        'group-not-data-[variant=line]/tabs-list:after:hidden after:absolute after:bg-foreground after:opacity-0 after:transition-opacity group-data-horizontal/tabs:group-data-[variant=line]/tabs-list:flex-none group-data-horizontal/tabs:after:inset-x-1.5 group-data-horizontal/tabs:after:bottom-[-5px] group-data-horizontal/tabs:after:h-0.5 group-data-vertical/tabs:after:inset-y-0 group-data-vertical/tabs:after:-right-1 group-data-vertical/tabs:after:w-0.5 group-data-[variant=line]/tabs-list:data-[selected]:after:opacity-100',
        'group-data-[variant=navigation]/tabs-list:before:pointer-events-none group-data-[variant=navigation]/tabs-list:before:absolute group-data-[variant=navigation]/tabs-list:before:start-0 group-data-[variant=navigation]/tabs-list:before:top-1/2 group-data-[variant=navigation]/tabs-list:before:h-4 group-data-[variant=navigation]/tabs-list:before:w-0.5 group-data-[variant=navigation]/tabs-list:before:-translate-y-1/2 group-data-[variant=navigation]/tabs-list:before:rounded-full group-data-[variant=navigation]/tabs-list:before:bg-sidebar-primary group-data-[variant=navigation]/tabs-list:before:opacity-0 group-data-[variant=navigation]/tabs-list:data-[selected]:before:opacity-100',
        className,
      )}
      {...props}
    />
  );
}

function TabsContent({
  className,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.TabsPanel>) {
  return (
    <TabsPrimitive.TabsPanel
      data-slot="tabs-content"
      className={cn('flex-1 text-sm outline-none', className)}
      {...props}
    />
  );
}

export { Tabs, TabsList, TabsTrigger, TabsContent, tabsListVariants };
