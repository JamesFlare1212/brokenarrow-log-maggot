import { detailShapeClasses } from '@/lib/surfaces';
import { cn } from '@/lib/utils';

function Skeleton({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="skeleton"
      className={cn(detailShapeClasses, 'animate-pulse bg-foreground/10', className)}
      {...props}
    />
  );
}

export { Skeleton };
