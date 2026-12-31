import type { ComponentPropsWithoutRef } from 'react';
import { cn } from '@/lib/utils';

export function PageToolbar({ className = '', ...props }: ComponentPropsWithoutRef<'header'>) {
  return (
    <header
      {...props}
      className={cn(
        'page-toolbar native-window:h-(--window-toolbar-height) native-window:min-h-(--window-toolbar-height) native-window:pr-(--window-toolbar-padding) native-window:[-webkit-app-region:drag] native-window:select-none flex shrink-0 items-center justify-between gap-4 min-h-[calc(var(--toolbar-height)+1px)] py-2 px-6 border-b border-b-border viewport-max-767:px-5 viewport-max-479:gap-2',
        className,
      )}
    />
  );
}
