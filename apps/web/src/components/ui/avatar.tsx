'use client';

import { detailShapeClasses, inheritedShapeClasses } from '@/lib/surfaces';
import * as React from 'react';
import { cn } from '@/lib/utils';
import * as Primitive from '@ui-sdk/react/avatar';

function Avatar({
  className,
  size = 'default',
  square = false,
  ...props
}: React.ComponentProps<typeof Primitive.Avatar> & {
  size?: 'default' | 'sm' | 'lg';
  square?: boolean;
}) {
  return (
    <Primitive.Avatar
      data-slot="avatar"
      data-size={size}
      data-square={square || undefined}
      className={cn(
        square ? detailShapeClasses : 'rounded-full',
        'group/avatar relative flex size-8 shrink-0 select-none after:absolute after:inset-0 after:rounded-[inherit] after:[corner-shape:inherit] after:border after:border-border after:mix-blend-darken data-[size=lg]:size-10 data-[size=sm]:size-6 dark:after:mix-blend-lighten',
        className,
      )}
      {...props}
    />
  );
}

function AvatarFallback({
  className,
  ...props
}: React.ComponentProps<typeof Primitive.AvatarFallback>) {
  return (
    <Primitive.AvatarFallback
      data-slot="avatar-fallback"
      className={cn(
        inheritedShapeClasses,
        'flex size-full items-center justify-center bg-muted text-sm text-muted-foreground group-data-[size=sm]/avatar:text-xs',
        className,
      )}
      {...props}
    />
  );
}

export { Avatar, AvatarFallback };
