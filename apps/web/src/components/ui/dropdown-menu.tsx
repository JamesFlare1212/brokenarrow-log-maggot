import * as React from 'react';
import { cn } from '@/lib/utils';
import { glassMenuSurfaceClasses, controlShapeClasses } from '@/lib/surfaces';
import * as MenuPrimitive from '@ui-sdk/react/menu';
import { CheckIcon, ChevronRightIcon } from 'lucide-react';

function DropdownMenu({ ...props }: React.ComponentProps<typeof MenuPrimitive.Menu>) {
  return <MenuPrimitive.Menu {...props} />;
}

function DropdownMenuTrigger({ ...props }: React.ComponentProps<typeof MenuPrimitive.MenuTrigger>) {
  return (
    <MenuPrimitive.MenuTrigger render={<button data-slot="dropdown-menu-trigger" />} {...props} />
  );
}

function DropdownMenuContent({
  className,
  align = 'start',
  side = 'bottom',
  sideOffset = 4,
  width = 'trigger',
  ...props
}: React.ComponentProps<typeof MenuPrimitive.MenuContent> & { width?: 'trigger' | 'content' }) {
  return (
    <MenuPrimitive.MenuContent
      render={<div data-slot="dropdown-menu-content" />}
      side={side}
      sideOffset={sideOffset}
      align={align}
      className={cn(
        glassMenuSurfaceClasses,
        'z-50 max-h-(--available-height) origin-(--transform-origin) overflow-x-hidden overflow-y-auto p-(--menu-padding) duration-100 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 data-closed:overflow-hidden data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95',
        width === 'content' ? 'w-max max-w-(--available-width)' : 'w-(--anchor-width) min-w-32',
        className,
      )}
      {...props}
    />
  );
}

function DropdownMenuGroup({ ...props }: React.ComponentProps<typeof MenuPrimitive.MenuGroup>) {
  return <MenuPrimitive.MenuGroup render={<div data-slot="dropdown-menu-group" />} {...props} />;
}

function DropdownMenuItem({
  className,
  inset,
  variant = 'default',
  ...props
}: React.ComponentProps<typeof MenuPrimitive.MenuItem> & {
  inset?: boolean;
  variant?: 'default' | 'destructive';
}) {
  return (
    <MenuPrimitive.MenuItem
      render={<div data-slot="dropdown-menu-item" />}
      data-inset={inset}
      data-variant={variant}
      className={cn(
        controlShapeClasses,
        "group/dropdown-menu-item relative flex cursor-default items-center gap-1.5 px-1.5 py-1 text-sm outline-hidden select-none focus:bg-accent focus:text-accent-foreground not-data-[variant=destructive]:focus:**:text-accent-foreground data-inset:pl-7 data-[variant=destructive]:text-destructive data-[variant=destructive]:focus:bg-destructive/10 data-[variant=destructive]:focus:text-destructive dark:data-[variant=destructive]:focus:bg-destructive/20 data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 data-[variant=destructive]:*:[svg]:text-destructive",
        className,
      )}
      {...props}
    />
  );
}

function DropdownMenuCheckboxItem({
  className,
  children,
  checked,
  value,
  inset,
  ...props
}: Omit<React.ComponentProps<typeof MenuPrimitive.MenuCheckboxItem>, 'children' | 'value'> & {
  children?: React.ReactNode;
  value?: string;
  inset?: boolean;
}) {
  const id = React.useId();
  return (
    <MenuPrimitive.MenuCheckboxItem
      value={value ?? id}
      closeOnSelect
      render={<div data-slot="dropdown-menu-checkbox-item" />}
      data-inset={inset}
      className={cn(
        controlShapeClasses,
        "relative flex cursor-default items-center gap-1.5 py-1 pr-8 pl-1.5 text-sm outline-hidden select-none focus:bg-accent focus:text-accent-foreground focus:**:text-accent-foreground data-inset:pl-7 data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        className,
      )}
      checked={checked}
      {...props}
    >
      <span
        className="pointer-events-none absolute right-2 flex items-center justify-center"
        data-slot="dropdown-menu-checkbox-item-indicator"
      >
        <MenuPrimitive.MenuItemIndicator>
          <CheckIcon />
        </MenuPrimitive.MenuItemIndicator>
      </span>
      {children}
    </MenuPrimitive.MenuCheckboxItem>
  );
}

function DropdownMenuRadioGroup({
  ...props
}: React.ComponentProps<typeof MenuPrimitive.MenuRadioGroup>) {
  return (
    <MenuPrimitive.MenuRadioGroup
      render={<div data-slot="dropdown-menu-radio-group" />}
      {...props}
    />
  );
}

function DropdownMenuRadioItem({
  className,
  children,
  inset,
  ...props
}: Omit<React.ComponentProps<typeof MenuPrimitive.MenuRadioItem>, 'children'> & {
  children?: React.ReactNode;
  inset?: boolean;
}) {
  return (
    <MenuPrimitive.MenuRadioItem
      closeOnSelect
      render={<div data-slot="dropdown-menu-radio-item" />}
      data-inset={inset}
      className={cn(
        controlShapeClasses,
        "relative flex cursor-default items-center gap-1.5 py-1 pr-8 pl-1.5 text-sm outline-hidden select-none focus:bg-accent focus:text-accent-foreground focus:**:not-data-preserve-color:text-accent-foreground data-inset:pl-7 data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        className,
      )}
      {...props}
    >
      <span
        className="pointer-events-none absolute right-2 flex items-center justify-center"
        data-slot="dropdown-menu-radio-item-indicator"
      >
        <MenuPrimitive.MenuItemIndicator>
          <CheckIcon />
        </MenuPrimitive.MenuItemIndicator>
      </span>
      {children}
    </MenuPrimitive.MenuRadioItem>
  );
}

function DropdownMenuLabel({
  className,
  inset,
  ...props
}: React.ComponentProps<typeof MenuPrimitive.MenuGroupLabel> & {
  inset?: boolean;
}) {
  return (
    <MenuPrimitive.MenuGroupLabel
      render={<div data-slot="dropdown-menu-label" />}
      data-inset={inset}
      className={cn(
        'px-1.5 py-1 text-xs font-medium text-muted-foreground data-inset:pl-7',
        className,
      )}
      {...props}
    />
  );
}

function DropdownMenuSeparator({
  className,
  ...props
}: React.ComponentProps<typeof MenuPrimitive.MenuSeparator>) {
  return (
    <MenuPrimitive.MenuSeparator
      render={<div data-slot="dropdown-menu-separator" />}
      className={cn('-mx-1 my-1 h-px bg-border', className)}
      {...props}
    />
  );
}

function DropdownMenuShortcut({ className, ...props }: React.ComponentProps<'span'>) {
  return (
    <span
      data-slot="dropdown-menu-shortcut"
      className={cn(
        'ml-auto text-xs tracking-widest text-muted-foreground group-focus/dropdown-menu-item:text-accent-foreground',
        className,
      )}
      {...props}
    />
  );
}

function DropdownMenuSub({ ...props }: React.ComponentProps<typeof MenuPrimitive.MenuSub>) {
  return <MenuPrimitive.MenuSub {...props} />;
}

function DropdownMenuSubTrigger({
  className,
  inset,
  children,
  ...props
}: Omit<React.ComponentProps<typeof MenuPrimitive.MenuSubTrigger>, 'children'> & {
  children?: React.ReactNode;
  inset?: boolean;
}) {
  return (
    <MenuPrimitive.MenuSubTrigger
      render={<div data-slot="dropdown-menu-sub-trigger" />}
      data-inset={inset}
      className={cn(
        controlShapeClasses,
        "flex cursor-default items-center gap-1.5 px-1.5 py-1 text-sm outline-hidden select-none focus:bg-accent focus:text-accent-foreground not-data-[variant=destructive]:focus:**:text-accent-foreground data-inset:pl-7 data-open:bg-accent data-open:text-accent-foreground [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        className,
      )}
      {...props}
    >
      {children}
      <ChevronRightIcon className="ml-auto" />
    </MenuPrimitive.MenuSubTrigger>
  );
}

function DropdownMenuSubContent({
  className,
  ...props
}: React.ComponentProps<typeof MenuPrimitive.MenuSubContent>) {
  return (
    <MenuPrimitive.MenuSubContent
      side="end"
      align="start"
      alignOffset={-3}
      sideOffset={0}
      render={<div data-slot="dropdown-menu-sub-content" />}
      className={cn(
        glassMenuSurfaceClasses,
        'z-50 min-w-[96px] origin-(--transform-origin) overflow-hidden p-(--menu-padding) duration-100 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95',
        className,
      )}
      {...props}
    />
  );
}

export {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuItem,
  DropdownMenuCheckboxItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent,
};
