import type { ComponentProps } from 'react';
import * as Primitive from '@ui-sdk/react/menu';
import { cn } from '@/lib/utils';
import { glassMenuSurfaceClasses, controlShapeClasses } from '@/lib/surfaces';

export const ContextMenu = Primitive.Menu;
export const ContextMenuTrigger = Primitive.MenuContextTrigger;
export const ContextMenuGroup = Primitive.MenuGroup;

export function ContextMenuLabel({
  className,
  ...props
}: ComponentProps<typeof Primitive.MenuGroupLabel>) {
  return (
    <Primitive.MenuGroupLabel
      className={cn('px-1.5 py-1 text-xs text-muted-foreground', className)}
      {...props}
    />
  );
}
export function ContextMenuContent({
  className,
  ...props
}: ComponentProps<typeof Primitive.MenuContent>) {
  return (
    <Primitive.MenuContent
      render={<div data-slot="context-menu-content" />}
      side="end"
      align="start"
      alignOffset={4}
      sideOffset={0}
      className={cn(
        glassMenuSurfaceClasses,
        'z-50 max-h-(--available-height) min-w-36 overflow-y-auto p-(--menu-padding)',
        className,
      )}
      {...props}
    />
  );
}
export function ContextMenuItem({
  className,
  ...props
}: ComponentProps<typeof Primitive.MenuItem>) {
  return (
    <Primitive.MenuItem
      render={<div data-slot="context-menu-item" />}
      className={cn(
        controlShapeClasses,
        'relative flex cursor-default items-center gap-1.5 px-1.5 py-1 text-sm outline-hidden select-none focus:bg-accent focus:text-accent-foreground data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0',
        className,
      )}
      {...props}
    />
  );
}
