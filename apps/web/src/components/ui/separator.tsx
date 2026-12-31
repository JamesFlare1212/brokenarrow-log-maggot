import * as React from 'react';
import { cn } from '@/lib/utils';
import { Separator as SeparatorPrimitive } from '@ui-sdk/react/separator';

function Separator({
  className,
  orientation = 'horizontal',
  decorative = true,
  ...props
}: React.ComponentProps<typeof SeparatorPrimitive>) {
  return (
    <SeparatorPrimitive
      data-slot="separator"
      decorative={decorative}
      orientation={orientation}
      className={cn(
        'shrink-0 border-border data-horizontal:h-0 data-horizontal:w-full data-horizontal:border-t data-vertical:w-0 data-vertical:self-stretch data-vertical:border-l',
        className,
      )}
      {...props}
    />
  );
}

export { Separator };
