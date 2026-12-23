import { cn } from '@/lib/utils';
import { detailShapeClasses } from '@/lib/surfaces';
import type { ThemePreview } from './ThemePreviewCircle';

type Pane = ThemePreview & { clip?: 'left' | 'right' };

function ThemeWireframePane({ scheme, mode, clip }: Pane) {
  return (
    <span
      className={cn(
        'theme-palette absolute inset-0 bg-background',
        clip === 'left' && '[clip-path:inset(0_calc(50%+1px)_0_0)]',
        clip === 'right' && '[clip-path:inset(0_0_0_calc(50%+1px))]',
      )}
      data-theme={scheme}
      data-mode={mode}
    >
      <span className="absolute inset-y-0 left-0 w-[22%] bg-sidebar shadow-[inset_-1px_0_0_var(--border)]" />
      <span
        className={cn(
          detailShapeClasses,
          'absolute left-[3%] top-[8%] h-[8%] w-[16%] bg-card inset-ring inset-ring-border',
        )}
      />
      <span
        className={cn(
          detailShapeClasses,
          'absolute left-[3%] top-[22%] h-[7%] w-[16%] bg-sidebar-accent',
        )}
      />
      <span
        className={cn(
          detailShapeClasses,
          'absolute left-[3%] top-[32%] h-[7%] w-[16%] bg-secondary opacity-70',
        )}
      />
      <span
        className={cn(
          detailShapeClasses,
          'absolute left-[3%] top-[42%] h-[7%] w-[16%] bg-secondary opacity-50',
        )}
      />
      <span
        className={cn(
          detailShapeClasses,
          'absolute right-[28%] top-[11%] h-[9%] w-[24%] bg-secondary',
        )}
      />
      <span
        className={cn(detailShapeClasses, 'absolute left-[27%] top-[28%] h-[5%] w-[34%] bg-border')}
      />
      <span
        className={cn(detailShapeClasses, 'absolute left-[27%] top-[38%] h-[5%] w-[26%] bg-border')}
      />
      <span
        data-slot="preview-composer"
        className="absolute bottom-[8%] left-[26%] right-[6%] @container-size flex h-[15%] items-center justify-between rounded-full bg-card inset-ring inset-ring-border"
      >
        <span className="ml-[37cqh] block h-[26%] w-[34%] rounded-full bg-border opacity-70" />
        <span className="mr-[21cqh] block aspect-square h-[58%] rounded-full bg-primary" />
      </span>
      <span
        className={cn(
          detailShapeClasses,
          'absolute right-[5%] top-[8%] h-[46%] w-[20%] bg-card inset-ring inset-ring-border shadow-[0_2px_5px_rgb(0_0_0/0.14)]',
        )}
      >
        {['top-[10%] text-success', 'top-[40%] text-primary', 'top-[70%] text-warning'].map(
          (row) => (
            <span
              key={row}
              className={cn('absolute left-[11%] right-[11%] flex h-1/5 items-center gap-1', row)}
            >
              <span className="block aspect-square h-[26%] rounded-full bg-current opacity-55" />
              <span className={cn(detailShapeClasses, 'block h-[30%] w-[52%] bg-border')} />
            </span>
          ),
        )}
      </span>
    </span>
  );
}

export function ThemeWireframe({
  className,
  panes,
}: {
  className?: string;
  panes: ReadonlyArray<Pane>;
}) {
  return (
    <span
      aria-hidden
      data-slot="card-preview"
      className={cn(
        'relative block w-full overflow-hidden rounded-[calc(var(--radius-panel)-var(--preview-inset)-var(--frame-stroke))] [corner-shape:squircle] border border-border/60',
        className,
      )}
    >
      {panes.map((pane) => (
        <ThemeWireframePane {...pane} key={pane.clip ?? 'pane'} />
      ))}
    </span>
  );
}
