'use client';

import * as React from 'react';
import { ProgressIndicator, Progress as ProgressRoot, ProgressTrack } from '@ui-sdk/react/progress';
import { cn } from '@/lib/utils';

function Progress({
  className,
  children,
  value,
  ...props
}: Omit<React.ComponentProps<typeof ProgressRoot>, 'children'> & {
  children?: React.ReactNode;
}) {
  return (
    <ProgressRoot
      value={value}
      data-slot="progress"
      className={cn('flex flex-wrap gap-3', className)}
      {...props}
    >
      {children}
      <ProgressTrack
        className="relative flex h-1 w-full items-center overflow-x-hidden rounded-full bg-muted"
        data-slot="progress-track"
      >
        <ProgressIndicator className="h-full bg-primary transition-all" />
      </ProgressTrack>
    </ProgressRoot>
  );
}

export { Progress };
