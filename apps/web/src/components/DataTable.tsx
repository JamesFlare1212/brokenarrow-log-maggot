import type { MouseEvent, ReactNode, Ref } from 'react';
import {
  flexRender,
  type Column,
  type ReactTable,
  type RowData,
  type ColumnDef,
  tableFeatures,
  columnSizingFeature,
  columnVisibilityFeature,
  rowSortingFeature,
  rowPaginationFeature,
  createSortedRowModel,
  createPaginatedRowModel,
  sortFn_alphanumeric,
  sortFn_text,
  sortFn_basic,
} from '@tanstack/react-table';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from './ui/button';
import {
  dataTableScrollClasses,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from './ui/table';
import { LoadingStatus, TableSkeletonRows } from './LoadingState';

export const dataTableFeatures = tableFeatures({
  columnSizingFeature,
  columnVisibilityFeature,
  rowSortingFeature,
  rowPaginationFeature,
  sortedRowModel: createSortedRowModel(),
  paginatedRowModel: createPaginatedRowModel(),
  sortFns: { alphanumeric: sortFn_alphanumeric, text: sortFn_text, basic: sortFn_basic },
  columnMeta: {} as { align?: 'right' },
});
type DataTableFeatures = typeof dataTableFeatures;
export type DataTableColumn<T extends RowData> = ColumnDef<DataTableFeatures, T>;

function isRightAligned<T extends RowData>(column: Column<DataTableFeatures, T>) {
  return column.columnDef.meta?.align === 'right';
}

export function shouldOpenRow(event: MouseEvent) {
  return (
    event.button === 0 &&
    event.target instanceof Element &&
    !event.target.closest('button, a, input, select, textarea, [role="menu"], [role="menuitem"]') &&
    !window.getSelection()?.toString()
  );
}

export function DataTable<T extends RowData>({
  table,
  label,
  pending,
  loading = false,
  loadingRows,
  empty,
  scrollRef,
  className,
  onRowOpen,
  fillColumn,
}: {
  table: ReactTable<DataTableFeatures, T>;
  label: string;
  pending: boolean;
  loading?: boolean;
  loadingRows?: number;
  empty: ReactNode;
  scrollRef?: Ref<HTMLDivElement>;
  className?: string;
  onRowOpen?: (value: T) => void;
  fillColumn?: string;
}) {
  return (
    <div
      className={cn(dataTableScrollClasses, className)}
      ref={scrollRef}
      tabIndex={0}
      aria-busy={pending}
    >
      {pending && <LoadingStatus />}
      <Table
        stickyHeader
        aria-label={label}
        aria-busy={pending}
        style={fillColumn ? { minWidth: table.getTotalSize() } : undefined}
      >
        <colgroup>
          {table.getAllLeafColumns().map((column) => (
            <col
              key={column.id}
              style={{ width: column.id === fillColumn ? undefined : column.columnDef.size }}
            />
          ))}
        </colgroup>
        <TableHeader>
          {table.getHeaderGroups().map((group) => (
            <TableRow key={group.id}>
              {group.headers.map((header) => {
                const direction = header.column.getIsSorted();
                const Icon =
                  direction === 'asc' ? ArrowUp : direction === 'desc' ? ArrowDown : ArrowUpDown;
                const right = isRightAligned(header.column);
                return (
                  <TableHead
                    key={header.id}
                    className={cn(right && 'text-right')}
                    aria-sort={
                      header.column.getCanSort()
                        ? direction === 'asc'
                          ? 'ascending'
                          : direction === 'desc'
                            ? 'descending'
                            : 'none'
                        : undefined
                    }
                  >
                    {header.isPlaceholder ? null : header.column.getCanSort() ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        className={cn('-mx-2', right && 'ml-auto flex')}
                        onClick={header.column.getToggleSortingHandler()}
                      >
                        {flexRender(header.column.columnDef.header, header.getContext())}
                        <Icon data-icon="inline-end" aria-hidden="true" />
                      </Button>
                    ) : (
                      flexRender(header.column.columnDef.header, header.getContext())
                    )}
                  </TableHead>
                );
              })}
            </TableRow>
          ))}
        </TableHeader>
        <TableBody>
          {!loading && table.getRowModel().rows.length ? (
            table.getRowModel().rows.map((row) => (
              <TableRow
                key={row.id}
                data-row-action={onRowOpen ? true : undefined}
                className={onRowOpen ? 'cursor-pointer focus-within:bg-muted' : undefined}
                onClick={
                  onRowOpen
                    ? (event) => {
                        if (shouldOpenRow(event)) onRowOpen(row.original);
                      }
                    : undefined
                }
              >
                {row.getVisibleCells().map((cell) => (
                  <TableCell
                    key={cell.id}
                    className={cn(isRightAligned(cell.column) && 'text-right tabular-nums')}
                  >
                    {flexRender(cell.column.columnDef.cell, cell.getContext())}
                  </TableCell>
                ))}
              </TableRow>
            ))
          ) : loading ? (
            <TableSkeletonRows
              rows={loadingRows}
              columns={table.getVisibleLeafColumns().map((column) => column.id)}
              alignRight={table
                .getVisibleLeafColumns()
                .filter(isRightAligned)
                .map((column) => column.id)}
            />
          ) : (
            <TableRow>
              <TableCell colSpan={table.getAllLeafColumns().length}>{empty}</TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
    </div>
  );
}
