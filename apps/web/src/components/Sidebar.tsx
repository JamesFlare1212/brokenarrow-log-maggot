import type { ComponentPropsWithoutRef, ReactNode } from 'react';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useI18n } from '../hooks/useI18n';
import { Tooltip } from './Tooltip';
import { Button } from './ui/button';
import { SidebarResizeHandle } from './SidebarResize';
export { SidebarProvider } from './SidebarResize';
import {
  Sidebar as PrimitiveSidebar,
  SidebarContent,
  SidebarFooter as PrimitiveFooter,
  SidebarHeader as PrimitiveHeader,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarTrigger,
  useSidebar,
} from './ui/sidebar';

export function Sidebar({
  hidden,
  className,
  label,
  children,
  ...props
}: ComponentPropsWithoutRef<'div'> & { label?: string }) {
  const { t } = useI18n();
  if (hidden) return null;
  return (
    <PrimitiveSidebar
      {...props}
      variant="inset"
      collapsible="offcanvas"
      className={className}
      label={label ?? t('workspaceNav')}
    >
      {children}
      <SidebarResizeHandle controls={props.id} />
    </PrimitiveSidebar>
  );
}

export function SidebarHeader({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const { isMobile, setOpenMobile } = useSidebar();
  return (
    <PrimitiveHeader className="min-h-[calc(var(--toolbar-height)+1px)] justify-center py-3">
      <div className="flex min-h-0 items-center gap-2">
        <div className="min-w-0 flex-1">{children}</div>
        {isMobile && (
          <Button
            variant="ghost"
            size="icon-sm"
            data-sidebar="close"
            aria-label={t('closeNavigation')}
            onClick={() => setOpenMobile(false)}
          >
            <X />
          </Button>
        )}
      </div>
    </PrimitiveHeader>
  );
}

export function SidebarToggle({ controls }: { controls: string }) {
  const { t } = useI18n();
  const { isMobile, openMobile, open } = useSidebar();
  const label = t(
    isMobile
      ? openMobile
        ? 'closeNavigation'
        : 'openNavigation'
      : open
        ? 'collapseSidebar'
        : 'expandSidebar',
  );
  return (
    <Tooltip content={label} side="bottom">
      <SidebarTrigger
        size="icon"
        className="-ml-1 shrink-0"
        aria-label={label}
        aria-expanded={isMobile ? openMobile : open}
        aria-controls={controls}
      />
    </Tooltip>
  );
}

export function SidebarHeading({
  icon,
  children,
  className,
}: {
  icon: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'flex min-w-0 items-center gap-3 px-2 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0',
        className,
      )}
    >
      <span className="flex size-8 shrink-0 items-center justify-center" aria-hidden="true">
        {icon}
      </span>
      <div className="flex min-w-0 flex-col gap-0.5 truncate group-data-[collapsible=icon]:hidden">
        {children}
      </div>
    </div>
  );
}

export function SidebarNavigation({
  as: Element = 'nav',
  className,
  heading,
  ...props
}: ComponentPropsWithoutRef<'nav'> & { as?: 'nav' | 'div'; heading?: string }) {
  return (
    <SidebarContent className="group-data-[collapsible=icon]:overflow-auto">
      <Element {...props} className={cn('pb-2', className)}>
        <SidebarGroup className="pt-0">
          {heading && <SidebarGroupLabel>{heading}</SidebarGroupLabel>}
          <SidebarGroupContent>
            <SidebarMenu className="gap-1 group-data-[collapsible=icon]:items-center">
              {props.children}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </Element>
    </SidebarContent>
  );
}

export function SidebarItem({
  icon,
  label,
  selected = false,
  className,
  title,
  ...props
}: ComponentPropsWithoutRef<'button'> & { icon: ReactNode; label: string; selected?: boolean }) {
  const { isMobile, setOpenMobile } = useSidebar();
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        {...props}
        size="workspace"
        onClick={(event) => {
          props.onClick?.(event);
          if (isMobile) setOpenMobile(false);
        }}
        className={className}
        isActive={selected}
        tooltip={title || label}
      >
        {icon}
        <span>{label}</span>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}

export function SidebarFooter({ className, ...props }: ComponentPropsWithoutRef<'div'>) {
  return (
    <PrimitiveFooter {...props} className={cn('pb-4', className)}>
      <SidebarMenu className="gap-1 group-data-[collapsible=icon]:items-center">
        {props.children}
      </SidebarMenu>
    </PrimitiveFooter>
  );
}
