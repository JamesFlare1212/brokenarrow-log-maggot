import * as React from 'react';
import { cn } from '@/lib/utils';
import { mergeProps, renderElement } from '@ui-sdk/react/primitive';

import { useIsMobile } from '@/hooks/use-mobile';
import { Button } from '@/components/ui/button';

import { Sheet, SheetContent } from '@/components/ui/sheet';

import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { PanelLeftIcon } from 'lucide-react';

const SIDEBAR_COOKIE_NAME = 'sidebar_state';
const SIDEBAR_COOKIE_MAX_AGE = 60 * 60 * 24 * 7;
const SIDEBAR_KEYBOARD_SHORTCUT = 'b';

type SidebarContextProps = {
  open: boolean;
  openMobile: boolean;
  setOpenMobile: (open: boolean) => void;
  isMobile: boolean;
  toggleSidebar: () => void;
};

const SidebarContext = React.createContext<SidebarContextProps | null>(null);

function useSidebar() {
  const context = React.useContext(SidebarContext);
  if (!context) {
    throw new Error('useSidebar must be used within a SidebarProvider.');
  }

  return context;
}

function SidebarProvider({
  open: openProp,
  onOpenChange,
  className,
  style,
  children,
  ...props
}: React.ComponentProps<'div'> & {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const isMobile = useIsMobile();
  const [openMobile, setOpenMobile] = React.useState(false);

  const [internalOpen, setInternalOpen] = React.useState(true);
  const open = openProp ?? internalOpen;
  const toggleSidebar = React.useCallback(() => {
    if (isMobile) return setOpenMobile((value) => !value);
    const next = !open;
    if (onOpenChange) onOpenChange(next);
    else setInternalOpen(next);
    document.cookie = `${SIDEBAR_COOKIE_NAME}=${next}; path=/; max-age=${SIDEBAR_COOKIE_MAX_AGE}`;
  }, [isMobile, open, onOpenChange]);

  React.useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === SIDEBAR_KEYBOARD_SHORTCUT && (event.metaKey || event.ctrlKey)) {
        if (event.target instanceof Element && event.target.closest('[role=dialog]')) return;
        event.preventDefault();
        toggleSidebar();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [toggleSidebar]);
  const contextValue = React.useMemo<SidebarContextProps>(
    () => ({ open, isMobile, openMobile, setOpenMobile, toggleSidebar }),
    [open, isMobile, openMobile, toggleSidebar],
  );

  return (
    <SidebarContext.Provider value={contextValue}>
      <div
        data-slot="sidebar-wrapper"
        style={style}
        className={cn(
          'group/sidebar-wrapper [--sidebar-width:16rem] flex min-h-svh w-full has-data-[variant=inset]:bg-sidebar',
          className,
        )}
        {...props}
      >
        {children}
      </div>
    </SidebarContext.Provider>
  );
}

function Sidebar({
  className,
  children,
  dir,
  id,
  label,
  ...props
}: React.ComponentProps<'div'> & {
  label: string;
}) {
  const { isMobile, open, openMobile, setOpenMobile } = useSidebar();

  if (isMobile) {
    return (
      <Sheet open={openMobile} onOpenChange={setOpenMobile} {...props}>
        <SheetContent
          id={id}
          dir={dir}
          data-sidebar="sidebar"
          data-slot="sidebar"
          initialFocus='[data-sidebar="close"]'
          data-mobile="true"
          className="[--sidebar-width:18rem] w-(--sidebar-width) max-w-[calc(100vw-2rem)] data-[side=left]:w-(--sidebar-width) p-0"
          label={label}
        >
          <div className="flex h-full w-full flex-col">{children}</div>
        </SheetContent>
      </Sheet>
    );
  }

  return (
    <div
      className="group peer hidden text-sidebar-foreground md:block"
      data-state={open ? 'expanded' : 'collapsed'}
      data-collapsible={open ? '' : 'offcanvas'}
      data-variant="inset"
      data-side="left"
      data-slot="sidebar"
    >
      <div
        data-slot="sidebar-gap"
        className="relative w-(--sidebar-width) bg-transparent transition-[width] duration-200 ease-linear group-data-[resizing=true]/sidebar-wrapper:transition-none group-data-[collapsible=offcanvas]:w-0"
      />
      <div
        id={id}
        data-slot="sidebar-container"
        data-side="left"
        inert={!open}
        aria-hidden={!open || undefined}
        className={cn(
          'fixed inset-y-0 z-10 hidden h-svh w-(--sidebar-width) transition-[left,right,width] duration-200 ease-linear group-data-[resizing=true]/sidebar-wrapper:transition-none data-[side=left]:left-0 data-[side=left]:group-data-[collapsible=offcanvas]:left-[calc(var(--sidebar-width)*-1)] md:flex p-2',
          className,
        )}
        {...props}
      >
        <div
          data-sidebar="sidebar"
          data-slot="sidebar-inner"
          className="flex size-full flex-col bg-sidebar"
        >
          {children}
        </div>
      </div>
    </div>
  );
}

function SidebarTrigger({ className, onClick, ...props }: React.ComponentProps<typeof Button>) {
  const { toggleSidebar } = useSidebar();

  return (
    <Button
      data-sidebar="trigger"
      render={<button data-slot="sidebar-trigger" />}
      variant="ghost"
      size="icon"
      className={cn(className)}
      onClick={(event, details) => {
        onClick?.(event, details);
        toggleSidebar();
      }}
      {...props}
    >
      <PanelLeftIcon />
      <span className="sr-only">Toggle Sidebar</span>
    </Button>
  );
}

function SidebarRail({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      {...props}
      data-sidebar="rail"
      data-slot="sidebar-rail"
      role="separator"
      className={cn(
        'absolute inset-y-0 z-20 hidden w-4 transition-all ease-linear group-data-[side=left]:-right-4 after:absolute after:inset-y-0 after:start-1/2 after:w-[2px] hover:after:bg-sidebar-border sm:flex ltr:-translate-x-1/2 rtl:-translate-x-1/2',
        'in-data-[side=left]:cursor-w-resize',
        className,
      )}
    />
  );
}

function SidebarInset({ className, ...props }: React.ComponentProps<'main'>) {
  return (
    <main
      data-slot="sidebar-inset"
      className={cn('relative flex w-full flex-1 flex-col bg-background', className)}
      {...props}
    />
  );
}

function SidebarHeader({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="sidebar-header"
      data-sidebar="header"
      className={cn(
        'native-window:min-h-[calc(var(--window-controls-height)+1px)] native-window:[-webkit-app-region:drag] native-window:select-none flex flex-col gap-2 p-2',
        className,
      )}
      {...props}
    />
  );
}

function SidebarFooter({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="sidebar-footer"
      data-sidebar="footer"
      className={cn('flex flex-col gap-2 p-2', className)}
      {...props}
    />
  );
}

function SidebarContent({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="sidebar-content"
      data-sidebar="content"
      className={cn('no-scrollbar flex min-h-0 flex-1 flex-col gap-0 overflow-auto', className)}
      {...props}
    />
  );
}

function SidebarGroup({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="sidebar-group"
      data-sidebar="group"
      className={cn('relative flex w-full min-w-0 flex-col p-2', className)}
      {...props}
    />
  );
}

function SidebarGroupLabel({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="sidebar-group-label"
      data-sidebar="group-label"
      className={cn(
        'flex h-8 shrink-0 items-center px-2 text-xs font-medium text-sidebar-foreground/70 ring-sidebar-ring outline-hidden transition-[margin,opacity] duration-200 ease-linear focus-visible:ring-2 [&>svg]:size-4 [&>svg]:shrink-0',
        className,
      )}
      {...props}
    />
  );
}

function SidebarGroupContent({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="sidebar-group-content"
      data-sidebar="group-content"
      className={cn('w-full text-sm', className)}
      {...props}
    />
  );
}

function SidebarMenu({ className, ...props }: React.ComponentProps<'ul'>) {
  return (
    <ul
      data-slot="sidebar-menu"
      data-sidebar="menu"
      className={cn('flex w-full min-w-0 flex-col gap-0', className)}
      {...props}
    />
  );
}

function SidebarMenuItem({ className, ...props }: React.ComponentProps<'li'>) {
  return (
    <li
      data-slot="sidebar-menu-item"
      data-sidebar="menu-item"
      className={cn('group/menu-item relative', className)}
      {...props}
    />
  );
}

function SidebarMenuButton({
  isActive = false,
  variant = 'default',
  tooltip,
  className,
  ...props
}: React.ComponentProps<'button'> & {
  isActive?: boolean;
  tooltip: string;
  variant?: 'default' | 'notification';
}) {
  const { isMobile, open } = useSidebar();
  const showTooltip = tooltip && !open && !isMobile;
  const descriptionId = React.useId();
  const description = !showTooltip && tooltip !== props['aria-label'] ? tooltip : null;

  const button = renderElement(
    'button',
    mergeProps(
      {
        'data-slot': 'sidebar-menu-button',
        'data-sidebar': 'menu-button',
        'data-size': 'workspace',
        'data-variant': variant,
        'data-active': isActive,
        'aria-describedby': description ? descriptionId : undefined,
        className: cn(
          'peer/menu-button group/menu-button flex w-full items-center gap-2 overflow-hidden rounded-(--radius-control) [corner-shape:squircle] p-2 text-left text-sm ring-sidebar-ring outline-hidden transition-[width,height,padding] hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 active:bg-sidebar-accent active:text-sidebar-accent-foreground disabled:pointer-events-none disabled:opacity-50 aria-disabled:opacity-50 data-open:hover:bg-sidebar-accent data-open:hover:text-sidebar-accent-foreground data-active:bg-sidebar-accent data-active:font-medium data-active:text-sidebar-accent-foreground [&_svg]:size-4 [&_svg]:shrink-0 [&>span:last-child]:truncate',
          variant === 'notification'
            ? 'bg-[color-mix(in_oklch,var(--sidebar-foreground)_6%,var(--sidebar))] pr-8 font-medium text-sidebar-foreground hover:bg-[color-mix(in_oklch,var(--sidebar-foreground)_10%,var(--sidebar))] hover:text-sidebar-foreground active:bg-[color-mix(in_oklch,var(--sidebar-foreground)_10%,var(--sidebar))] active:text-sidebar-foreground'
            : 'hover:bg-sidebar-accent hover:text-sidebar-accent-foreground',
          'relative h-10 gap-3 px-3 text-sm text-sidebar-foreground/80 before:pointer-events-none before:absolute before:start-0 before:top-1/2 before:h-4 before:w-0.5 before:-translate-y-1/2 before:rounded-full before:bg-sidebar-primary before:opacity-0 data-active:before:opacity-100 data-active:font-medium [&>svg]:size-[18px]',
          variant === 'notification' && 'pr-8 text-sidebar-foreground',
          className,
        ),
      },
      props,
    ),
    showTooltip ? (
      <TooltipTrigger render={<button data-slot="sidebar-menu-button" />} />
    ) : undefined,
  );

  if (!showTooltip) {
    return description ? (
      <>
        {button}
        <span id={descriptionId} hidden>
          {description}
        </span>
      </>
    ) : (
      button
    );
  }

  return (
    <Tooltip>
      {button}
      <TooltipContent side="right" align="center">
        {tooltip}
      </TooltipContent>
    </Tooltip>
  );
}

function SidebarMenuBadge({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="sidebar-menu-badge"
      data-sidebar="menu-badge"
      data-variant="dot"
      className={cn(
        'pointer-events-none absolute select-none top-1/2 right-3 size-1.5 -translate-y-1/2 rounded-full bg-sidebar-foreground',
        className,
      )}
      {...props}
    />
  );
}

export {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
  useSidebar,
};
