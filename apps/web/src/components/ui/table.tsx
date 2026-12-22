'use client';

import { joinedSurfaceClasses, panelShapeClasses } from '@/lib/surfaces';
import * as React from 'react';
import { cn } from '@/lib/utils';

export const tableFrameClasses = cn(
  panelShapeClasses,
  'min-w-0 overflow-hidden border border-border [--table-inset:var(--frame-stroke)]',
);

export const tableViewportClasses = cn(
  joinedSurfaceClasses,
  "rounded-[calc(var(--radius-panel)-var(--table-inset,0px))] [corner-shape:squircle] has-[+.table-overflow-hint]:rounded-b-none [&>[data-slot='table-container']]:overflow-visible focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-ring focus-visible:outline-offset-[-2px]",
);

export const dataTableFrameClasses = cn(
  tableFrameClasses,
  'data-table-surface flex min-h-0 flex-1 flex-col',
);

export const dataTableScrollClasses = cn(
  tableViewportClasses,
  "table-wrap data-table-scroll min-h-0 min-w-0 flex-1 overflow-auto [scrollbar-gutter:stable] [scroll-padding-block:3rem_1rem] [.report_&]:max-h-120 [&_[data-slot='table-head']]:px-4 [&_[data-slot='table-cell']]:px-4 [&_[data-slot='table-cell']]:py-2.5",
);

function Table({
  className,
  ref,
  stickyHeader = false,
  stickyFirstColumn = false,
  ...props
}: React.ComponentProps<'table'> & { stickyHeader?: boolean; stickyFirstColumn?: boolean }) {
  const table = React.useRef<HTMLTableElement>(null);
  React.useImperativeHandle(ref, () => table.current!, []);
  React.useLayoutEffect(() => {
    const element = table.current;
    if (!element || (!stickyHeader && !stickyFirstColumn)) return;
    let viewport = element.parentElement!;
    while (viewport.parentElement && !/(auto|scroll)/.test(getComputedStyle(viewport).overflow))
      viewport = viewport.parentElement;

    let previousLeft = NaN;
    let previousTop = NaN;
    const update = (layoutChanged: boolean) => {
      const { scrollLeft, scrollTop } = viewport;
      const columnsChanged = stickyFirstColumn && (layoutChanged || scrollLeft !== previousLeft);
      const headerChanged = stickyHeader && (layoutChanged || scrollTop !== previousTop);
      previousLeft = scrollLeft;
      previousTop = scrollTop;
      const cells = columnsChanged
        ? Array.from(element.rows).flatMap((row) => Array.from(row.cells))
        : [];
      const pinnedRight = columnsChanged
        ? (element.rows[0]?.cells[0]?.getBoundingClientRect().right ?? 0)
        : 0;
      const clips = cells.map((cell) => {
        const rect = cell.getBoundingClientRect();
        return cell.cellIndex > 0 ? Math.min(rect.width, Math.max(0, pinnedRight - rect.left)) : 0;
      });
      const body = element.tBodies[0];
      const bodyRect = headerChanged ? body?.getBoundingClientRect() : undefined;
      const bodyTop = bodyRect
        ? Math.min(
            bodyRect.height,
            Math.max(
              0,
              viewport.getBoundingClientRect().top +
                viewport.clientTop +
                (element.tHead?.getBoundingClientRect().height ?? 0) -
                bodyRect.top,
            ),
          )
        : 0;
      cells.forEach((cell, index) =>
        cell.style.setProperty('--table-clip-left', `${clips[index]}px`),
      );
      if (bodyRect) body!.style.setProperty('--table-clip-top', `${bodyTop}px`);
    };
    const layout = () => update(true);
    const scroll = () => update(false);
    layout();
    const resize = new ResizeObserver(layout);
    resize.observe(element);
    resize.observe(viewport);
    const mutation = new MutationObserver(layout);
    mutation.observe(element, { childList: true, subtree: true });
    viewport.addEventListener('scroll', scroll, { passive: true });
    return () => {
      resize.disconnect();
      mutation.disconnect();
      viewport.removeEventListener('scroll', scroll);
      element
        .querySelectorAll<HTMLElement>('th, td')
        .forEach((cell) => cell.style.removeProperty('--table-clip-left'));
      element.tBodies[0]?.style.removeProperty('--table-clip-top');
    };
  }, [stickyHeader, stickyFirstColumn]);
  return (
    <div
      data-slot="table-container"
      className={cn(panelShapeClasses, 'relative w-full overflow-x-auto')}
    >
      <table
        ref={table}
        data-slot="table"
        data-sticky-header={stickyHeader || undefined}
        data-sticky-first-column={stickyFirstColumn || undefined}
        className={cn(
          'group/table w-full caption-bottom text-sm',
          stickyHeader && 'border-separate border-spacing-0',
          className,
        )}
        {...props}
      />
    </div>
  );
}

function TableHeader({ className, ...props }: React.ComponentProps<'thead'>) {
  return (
    <thead
      data-slot="table-header"
      className={cn(
        'group-data-[sticky-header=true]/table:sticky group-data-[sticky-header=true]/table:top-0 group-data-[sticky-header=true]/table:z-2 [&_tr]:border-b',
        className,
      )}
      {...props}
    />
  );
}

function TableBody({ className, ...props }: React.ComponentProps<'tbody'>) {
  return (
    <tbody
      data-slot="table-body"
      className={cn(
        'group-data-[sticky-header=true]/table:[clip-path:inset(var(--table-clip-top,0px)_0_0)] [&_tr:last-child]:border-0',
        className,
      )}
      {...props}
    />
  );
}

function TableFooter({ className, ...props }: React.ComponentProps<'tfoot'>) {
  return (
    <tfoot
      data-slot="table-footer"
      className={cn('border-t font-medium [&>tr]:last:border-b-0', className)}
      {...props}
    />
  );
}

function TableRow({
  className,
  emphasis = 'default',
  ...props
}: React.ComponentProps<'tr'> & { emphasis?: 'default' | 'current' }) {
  return (
    <tr
      data-slot="table-row"
      className={cn(
        'border-b transition-colors hover:bg-muted/50 has-aria-expanded:bg-muted/50 data-[state=selected]:bg-muted/50',
        emphasis === 'current' &&
          '[&>td:first-child]:border-l-2 [&>td:first-child]:border-l-transparent data-[state=selected]:bg-accent data-[state=selected]:text-accent-foreground data-[state=selected]:[&>td]:text-accent-foreground data-[state=selected]:[&>td:first-child]:border-l-ring',
        className,
      )}
      {...props}
    />
  );
}

const tableHeadClasses =
  'h-10 px-2 text-left align-middle font-medium whitespace-nowrap text-foreground [&:has([role=checkbox])]:pr-0';

const pinnedCellClasses =
  'group-data-[sticky-header=true]/table:[border-bottom-width:inherit] group-data-[sticky-header=true]/table:[border-bottom-color:inherit] group-data-[sticky-first-column=true]/table:[clip-path:inset(0_0_0_var(--table-clip-left,0px))] group-data-[sticky-first-column=true]/table:first:sticky group-data-[sticky-first-column=true]/table:first:left-0 group-data-[sticky-first-column=true]/table:first:z-1';

function TableHead({ className, ...props }: React.ComponentProps<'th'>) {
  return (
    <th
      data-slot="table-head"
      className={cn(tableHeadClasses, pinnedCellClasses, className)}
      {...props}
    />
  );
}

function TableCell({ className, ...props }: React.ComponentProps<'td'>) {
  return (
    <td
      data-slot="table-cell"
      className={cn(
        'p-2 align-middle whitespace-nowrap [&:has([role=checkbox])]:pr-0',
        pinnedCellClasses,
        className,
      )}
      {...props}
    />
  );
}

function TableCaption({ className, ...props }: React.ComponentProps<'caption'>) {
  return (
    <caption
      data-slot="table-caption"
      className={cn('mt-4 text-sm text-muted-foreground', className)}
      {...props}
    />
  );
}

export {
  Table,
  TableHeader,
  TableBody,
  TableFooter,
  TableHead,
  TableRow,
  TableCell,
  TableCaption,
  tableHeadClasses,
};
