import * as React from 'react';
import { cn } from '@/lib/utils';
import { glassOverlaySurfaceClasses } from '@/lib/surfaces';
import * as DialogPrimitive from '@ui-sdk/react/dialog';

import { Button } from '@/components/ui/button';
import { XIcon } from 'lucide-react';

function Dialog({ ...props }: React.ComponentProps<typeof DialogPrimitive.Dialog>) {
  return <DialogPrimitive.Dialog persistentElements={['[data-development-layer]']} {...props} />;
}

function DialogTrigger({ ...props }: React.ComponentProps<typeof DialogPrimitive.DialogTrigger>) {
  return <DialogPrimitive.DialogTrigger data-slot="dialog-trigger" {...props} />;
}

function DialogClose({ ...props }: React.ComponentProps<typeof DialogPrimitive.DialogClose>) {
  return <DialogPrimitive.DialogClose data-slot="dialog-close" {...props} />;
}

function DialogCornerClose({ label }: { label: string }) {
  return (
    <DialogClose
      render={
        <Button
          data-corner-close=""
          variant="ghost"
          className="absolute [--close-inset:calc(var(--panel-dialog-radius)-var(--control-compact)/2)] top-(--close-inset) right-(--close-inset)"
          size="icon-sm"
          aria-label={label}
        />
      }
    >
      <XIcon />
    </DialogClose>
  );
}

function DialogOverlay({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.DialogBackdrop>) {
  return (
    <DialogPrimitive.DialogBackdrop
      render={<div data-slot="dialog-overlay" />}
      className={cn(
        'fixed inset-0 isolate z-50 bg-black/10 duration-100 supports-backdrop-filter:backdrop-blur-xs data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0 data-closed:fill-mode-forwards',
        className,
      )}
      {...props}
    />
  );
}

function DialogContent({
  className,
  children,
  showCloseButton = true,
  variant = 'default',
  ...props
}: Omit<React.ComponentProps<typeof DialogPrimitive.DialogContent>, 'children'> & {
  children?: React.ReactNode;
  showCloseButton?: boolean;
  variant?: 'default' | 'workspace';
}) {
  return (
    <>
      <DialogOverlay
        className={variant === 'workspace' ? 'bg-black/30 dark:bg-black/55' : undefined}
      />
      <DialogPrimitive.DialogContent
        data-slot="dialog-content"
        className={cn(
          glassOverlaySurfaceClasses,
          '[--panel-dialog-inset:--spacing(4)] [&.app-dialog]:[--panel-dialog-inset:--spacing(5)] viewport-max-767:[&.app-dialog]:[--panel-dialog-inset:--spacing(4)]',
          '[--panel-dialog-radius:var(--radius-panel)] rounded-(--panel-dialog-radius)',
          '[&:where(.app-dialog)]:[--panel-dialog-radius:calc(var(--radius-panel)+var(--panel-dialog-inset))]',
          '[--toolbar-inset:calc(min(var(--radius-panel),var(--panel-dialog-radius))-var(--control-standard-radius))] [&.panel-dialog]:[--toolbar-inset:--spacing(3.5)]',
          'has-data-[slot=dialog-actions]:[--panel-dialog-radius:calc(var(--control-standard-radius)+var(--panel-dialog-inset))] has-data-[slot=dialog-footer]:[--panel-dialog-radius:calc(var(--control-standard-radius)+var(--panel-dialog-inset))]',
          'top-[calc(50%+var(--window-controls-height)/2)] max-h-[calc(100svh-var(--window-controls-height)-3rem)]',
          'data-[compact]:top-1/2 data-[compact]:max-h-[calc(100svh-max(3rem,var(--window-controls-height)*2+1rem))]',
          'fixed left-1/2 z-50 grid w-full max-w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 gap-4 p-(--panel-dialog-inset) text-sm transition-opacity duration-100 outline-none sm:max-w-sm data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:fill-mode-forwards data-closed:zoom-out-95',
          variant === 'workspace' &&
            'app-dialog panel-dialog bg-background shadow-2xl [--navigation-gutter:--spacing(2)]',
          className,
        )}
        {...props}
      >
        {children}
        {showCloseButton && <DialogCornerClose label="Close" />}
      </DialogPrimitive.DialogContent>
    </>
  );
}

function DialogHeader({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="dialog-header"
      className={cn(
        'flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1 px-(--toolbar-inset) pt-(--toolbar-inset) pb-[min(var(--toolbar-inset),var(--panel-dialog-inset))] has-[[data-slot=dialog-title]:first-child]:pl-(--panel-dialog-inset)',
        className,
      )}
      {...props}
    />
  );
}

function DialogFooter({
  className,
  showCloseButton = false,
  children,
  ...props
}: React.ComponentProps<'div'> & {
  showCloseButton?: boolean;
}) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn(
        '-mx-(--panel-dialog-inset) -mb-(--panel-dialog-inset) flex flex-col-reverse gap-2 rounded-b-[inherit] [corner-shape:inherit] border-t bg-muted/50 p-(--panel-dialog-inset) sm:flex-row sm:justify-end',
        className,
      )}
      {...props}
    >
      {children}
      {showCloseButton && (
        <DialogPrimitive.DialogClose render={<Button variant="outline" />}>
          Close
        </DialogPrimitive.DialogClose>
      )}
    </div>
  );
}

function DialogTitle({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.DialogTitle>) {
  return (
    <DialogPrimitive.DialogTitle
      data-slot="dialog-title"
      className={cn(
        'min-w-0 font-heading text-base leading-snug font-medium [overflow-wrap:anywhere]',
        className,
      )}
      {...props}
    />
  );
}

function DialogDescription({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.DialogDescription>) {
  return (
    <DialogPrimitive.DialogDescription
      data-slot="dialog-description"
      className={cn(
        'min-w-0 text-sm text-muted-foreground [overflow-wrap:anywhere] *:[a]:underline *:[a]:underline-offset-3 *:[a]:hover:text-foreground',
        className,
      )}
      {...props}
    />
  );
}

export {
  Dialog,
  DialogClose,
  DialogContent,
  DialogCornerClose,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogTitle,
  DialogTrigger,
};
