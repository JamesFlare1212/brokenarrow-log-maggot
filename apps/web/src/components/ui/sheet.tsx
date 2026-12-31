import * as React from 'react';
import { cn } from '@/lib/utils';
import { glassOverlaySurfaceClasses, overlayBackdropClasses } from '@/lib/surfaces';
import * as SheetPrimitive from '@ui-sdk/react/dialog';

function Sheet({ ...props }: React.ComponentProps<typeof SheetPrimitive.Dialog>) {
  return <SheetPrimitive.Dialog persistentElements={['[data-development-layer]']} {...props} />;
}

function SheetContent({
  className,
  children,
  label,
  'data-slot': slot = 'sheet-content',
  ...props
}: Omit<React.ComponentProps<typeof SheetPrimitive.DialogContent>, 'children'> & {
  children?: React.ReactNode;
  'data-slot'?: string;
  label: string;
}) {
  return (
    <>
      <SheetPrimitive.DialogBackdrop
        render={<div data-slot="sheet-overlay" />}
        className={cn('fixed inset-0', overlayBackdropClasses)}
      />
      <SheetPrimitive.DialogContent
        render={<div data-slot={slot} />}
        data-side="left"
        className={cn(
          glassOverlaySurfaceClasses,
          'fixed z-50 flex flex-col gap-4 rounded-none border-transparent bg-clip-padding text-sm transition duration-200 ease-in-out data-[side=left]:inset-y-0 data-[side=left]:left-0 data-[side=left]:h-full data-[side=left]:w-3/4 data-[side=left]:rounded-r-(--radius-panel) data-[side=left]:border-r data-[side=left]:sm:max-w-sm data-open:animate-in data-open:fade-in-0 data-[side=left]:data-open:slide-in-from-left-10 data-closed:animate-out data-closed:fade-out-0 data-closed:fill-mode-forwards data-[side=left]:data-closed:slide-out-to-left-10',
          className,
        )}
        {...props}
      >
        <div data-slot="sheet-header" className="flex flex-col gap-0.5 p-4 sr-only">
          <SheetPrimitive.DialogTitle
            render={<h2 data-slot="sheet-title" />}
            className="font-heading text-base font-medium text-foreground"
          >
            {label}
          </SheetPrimitive.DialogTitle>
          <SheetPrimitive.DialogDescription
            render={<p data-slot="sheet-description" />}
            className="text-sm text-muted-foreground"
          >
            {label}
          </SheetPrimitive.DialogDescription>
        </div>
        {children}
      </SheetPrimitive.DialogContent>
    </>
  );
}

export { Sheet, SheetContent };
