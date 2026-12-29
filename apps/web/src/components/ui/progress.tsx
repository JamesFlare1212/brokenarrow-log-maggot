'use client';

import * as React from 'react';
import {
  ProgressIndicator as ProgressIndicatorPrimitive,
  Progress as ProgressRoot,
  ProgressTrack as ProgressTrackPrimitive,
} from '@ui-sdk/react/progress';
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
      <ProgressTrack>
        <ProgressIndicator />
      </ProgressTrack>
    </ProgressRoot>
  );
}

function ProgressTrack({
  className,
  ...props
}: React.ComponentProps<typeof ProgressTrackPrimitive>) {
  return (
    <ProgressTrackPrimitive
      className={cn(
        'relative flex h-1 w-full items-center overflow-x-hidden rounded-full bg-muted',
        className,
      )}
      data-slot="progress-track"
      {...props}
    />
  );
}

function ProgressIndicator({
  className,
  ...props
}: React.ComponentProps<typeof ProgressIndicatorPrimitive>) {
  return (
    <ProgressIndicatorPrimitive
      className={cn('h-full bg-primary transition-all', className)}
      {...props}
    />
  );
}

export { Progress };
