import {
  Children,
  Fragment,
  isValidElement,
  useId,
  useLayoutEffect,
  useRef,
  type ComponentProps,
  type ReactElement,
  type ReactNode,
} from 'react';
import { ArrowLeft, Ellipsis, Info, LayoutGrid, List, TriangleAlert, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useI18n } from '../hooks/useI18n';
import { TooltipAutoFocusContext, TooltipButton } from './Tooltip';
import { Button as PrimitiveButton } from './ui/button';
import {
  Card as PrimitiveCard,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from './ui/card';
import { Separator } from './ui/separator';
import {
  Dialog as PrimitiveDialog,
  DialogClose,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';
import {
  Empty as PrimitiveEmpty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from './ui/empty';
import { Field as PrimitiveField, FieldContent, FieldGroup, FieldLabel } from './ui/field';
import { Badge as PrimitiveBadge } from './ui/badge';
import { Alert, AlertDescription } from './ui/alert';
import { Switch } from './ui/switch';
import { ToggleGroup, ToggleGroupItem } from './ui/toggle-group';
import { Spinner } from './ui/spinner';
import { Skeleton } from './ui/skeleton';
import { Collapsible, CollapsibleContent } from './ui/collapsible';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from './ui/dropdown-menu';

export function Button({ variant = 'outline', ...props }: ComponentProps<typeof TooltipButton>) {
  return <TooltipButton variant={variant} {...props} />;
}

export function Card({
  title,
  icon,
  actions,
  children,
  className,
  showHeader = true,
  description,
  contentClassName,
}: {
  title: string;
  icon?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  showHeader?: boolean;
  description?: ReactNode;
  contentClassName?: string;
}) {
  const contentId = useId();
  return (
    <PrimitiveCard
      className={cn("panel-card [&_[data-slot='collapsible-content']]:min-w-0", className)}
      aria-label={title}
    >
      <Collapsible open className="flex flex-col gap-4">
        {showHeader && (
          <CardHeader className="panel-card-header flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <CardTitle role="heading" aria-level={2} className="flex min-w-0 items-center gap-2">
                {icon}
                {title}
              </CardTitle>
              {description && <CardDescription className="mt-1">{description}</CardDescription>}
            </div>
            {actions && (
              <CardAction className="panel-card-actions flex flex-wrap items-center self-center gap-2 ml-auto viewport-max-479:ml-0">
                {actions}
              </CardAction>
            )}
          </CardHeader>
        )}
        <CollapsibleContent id={contentId}>
          <CardContent className={cn('flex min-w-0 flex-col gap-4', contentClassName)}>
            {children}
          </CardContent>
        </CollapsibleContent>
      </Collapsible>
    </PrimitiveCard>
  );
}

const dialogOpeners = new WeakMap<Document, HTMLElement>();
export function DialogActions({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      data-slot="dialog-actions"
      className={cn(
        'actions dialog-footer flex flex-wrap items-center justify-end gap-2',
        className,
      )}
    >
      {children}
    </div>
  );
}

export function Dialog({
  open,
  onClose,
  title,
  children,
  className,
  compact = false,
  onBack,
  headerActions,
  initialFocus,
  dismissible = true,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  className?: string;
  compact?: boolean;
  onBack?: () => void;
  headerActions?: ReactNode;
  initialFocus?: ComponentProps<typeof DialogContent>['initialFocus'];
  dismissible?: boolean;
}) {
  const { t } = useI18n();
  const autoFocus = useRef(false);
  useLayoutEffect(() => {
    if (!open) return;
    autoFocus.current = true;
    queueMicrotask(() => {
      autoFocus.current = false;
    });
    const active = document.activeElement;
    const parent = active?.closest('[role="dialog"]');
    if (active instanceof HTMLElement && active !== document.body && !parent) {
      const trigger = active.closest('[role="menu"]')?.getAttribute('aria-labelledby');
      dialogOpeners.set(document, (trigger ? document.getElementById(trigger) : null) ?? active);
    }
    return () =>
      queueMicrotask(() => {
        if (document.querySelector('[role="dialog"][data-open], [role="alertdialog"][data-open]')) {
          if (
            parent?.hasAttribute('data-open') &&
            active instanceof HTMLElement &&
            active.isConnected &&
            document.activeElement === document.body
          )
            active.focus({ preventScroll: true });
          return;
        }
        const opener = dialogOpeners.get(document);
        (opener?.isConnected ? opener : document.getElementById('main-content'))?.focus({
          preventScroll: true,
        });
        dialogOpeners.delete(document);
      });
  }, [open]);
  return (
    <TooltipAutoFocusContext value={autoFocus}>
      <PrimitiveDialog
        open={open}
        dismissible={dismissible}
        onOpenChange={(value) => {
          if (!value && dismissible) onClose();
        }}
      >
        <DialogContent
          data-compact={compact || undefined}
          className={cn(
            "app-dialog [&_[data-slot='dialog-title']]:wrap-anywhere flex flex-col gap-0 overflow-hidden p-0",
            className,
          )}
          aria-describedby={undefined}
          initialFocus={initialFocus}
          finalFocus="none"
        >
          <DialogHeader className={cn('@container/dialog-header', compact && 'p-2.5')}>
            {onBack && (
              <Button
                variant="ghost"
                size="icon"
                className="self-start"
                aria-label={t('dialogBack')}
                onClick={onBack}
              >
                <ArrowLeft />
              </Button>
            )}
            <DialogTitle className="min-w-0 flex-1">{title}</DialogTitle>
            {headerActions && (
              <div
                className={cn(
                  'flex min-h-(--control-standard) min-w-0 flex-wrap items-center justify-end gap-2 self-start',
                  '@max-[20rem]/dialog-header:has-[>:nth-child(2)]:order-last @max-[20rem]/dialog-header:has-[>:nth-child(2)]:basis-full',
                  '@max-[28rem]/dialog-header:has-[>:nth-child(4)]:order-last @max-[28rem]/dialog-header:has-[>:nth-child(4)]:basis-full',
                )}
              >
                {headerActions}
              </div>
            )}
            {dismissible && (
              <DialogClose
                render={
                  <PrimitiveButton
                    variant="ghost"
                    size="icon"
                    className="ml-auto self-start"
                    aria-label={t('close')}
                  />
                }
              >
                <X />
              </DialogClose>
            )}
          </DialogHeader>
          <Separator />
          <div className="dialog-body overscroll-contain [.profile-dialog>&]:gap-4 [.profile-dialog>&]:[scrollbar-gutter:stable] [.profile-dialog>&]:[padding-inline-end:max(0px,calc(var(--panel-dialog-inset)-var(--profile-scrollbar-gutter,0px)))] [.profile-dialog_&>*]:shrink-0 [.match-dialog>&]:[scrollbar-gutter:stable] flex min-h-0 min-w-0 flex-1 flex-col gap-5 overflow-y-auto p-(--panel-dialog-inset)">
            {children}
          </div>
        </DialogContent>
      </PrimitiveDialog>
    </TooltipAutoFocusContext>
  );
}

export function Empty({
  children,
  icon,
  iconSize = 'default',
  description,
  action,
}: {
  children: ReactNode;
  icon?: ReactNode;
  iconSize?: 'default' | 'lg';
  description?: string;
  action?: ReactNode;
}) {
  return (
    <PrimitiveEmpty>
      <EmptyHeader>
        {icon && (
          <EmptyMedia variant="icon" size={iconSize}>
            {icon}
          </EmptyMedia>
        )}
        <EmptyTitle>{children}</EmptyTitle>
        {description && <EmptyDescription>{description}</EmptyDescription>}
      </EmptyHeader>
      {action && <EmptyContent>{action}</EmptyContent>}
    </PrimitiveEmpty>
  );
}

export function Loading() {
  const { t } = useI18n();
  return (
    <div className="flex flex-col gap-4 py-4" role="status">
      <span className="flex items-center gap-2 text-sm text-muted-foreground">
        <Spinner aria-hidden="true" />
        {t('loading')}
      </span>
      <Skeleton className="h-12 w-full" />
      <Skeleton className="h-8 w-2/3" />
    </div>
  );
}

export function Notice({ error, children }: { error?: boolean; children: ReactNode }) {
  return (
    <Alert variant={error ? 'destructive' : 'default'} role={error ? 'alert' : 'status'}>
      {error ? <TriangleAlert /> : <Info />}
      <AlertDescription className="notice-content flex min-w-0 flex-wrap items-start gap-2 wrap-anywhere [&>*]:min-w-0 [&>*]:max-w-full">
        {children}
      </AlertDescription>
    </Alert>
  );
}

export function Badge({
  tone = 'muted',
  children,
}: {
  tone?: 'muted' | 'success' | 'danger' | 'info' | 'warning';
  children: ReactNode;
}) {
  const variants = {
    muted: 'secondary',
    success: 'success',
    danger: 'destructive',
    info: 'info',
    warning: 'warning',
  } as const;
  return <PrimitiveBadge variant={variants[tone]}>{children}</PrimitiveBadge>;
}

export function Stats({
  items,
}: {
  items: Array<{ label: string; value: ReactNode; pending?: boolean }>;
}) {
  const { t } = useI18n();
  return (
    <dl
      className="stats grid grid-cols-4 gap-(--content-gap) [&[data-count='1']]:grid-cols-1 [&[data-count='2']]:grid-cols-2 [&[data-count='3']]:grid-cols-3 [&[data-count='6']]:grid-cols-3 [&[data-count='5']]:grid-cols-5 [&_[data-slot='card-content']]:mt-auto viewport-max-1099:[&[data-count='5']]:grid-cols-3 viewport-max-767:grid-cols-2 viewport-max-767:[&[data-count='3']]:grid-cols-2 viewport-max-767:[&[data-count='5']]:grid-cols-2 viewport-max-767:[&[data-count='6']]:grid-cols-2 viewport-max-767:[&[data-count='1']]:grid-cols-1"
      data-count={items.length}
    >
      {items.map((item, index) => (
        <PrimitiveCard size="sm" key={index}>
          <CardHeader>
            <CardDescription>
              <dt>{item.label}</dt>
            </CardDescription>
          </CardHeader>
          <CardContent>
            <dd
              className="text-2xl font-semibold tracking-tight tabular-nums"
              aria-busy={item.pending || undefined}
            >
              {item.pending ? (
                <>
                  <span className="sr-only">{t('loading')}</span>
                  <span className="flex h-lh items-center" aria-hidden="true">
                    <Skeleton className="h-[.8em] w-[3.5ch] max-w-full" />
                  </span>
                </>
              ) : (
                item.value
              )}
            </dd>
          </CardContent>
        </PrimitiveCard>
      ))}
    </dl>
  );
}

export function Field({
  id,
  label,
  children,
  labelHidden = false,
}: {
  id: string;
  label: string;
  children: ReactNode;
  labelHidden?: boolean;
}) {
  return (
    <FieldGroup>
      <PrimitiveField>
        <FieldLabel htmlFor={id} className={cn(labelHidden && 'sr-only')}>
          {label}
        </FieldLabel>
        {children}
      </PrimitiveField>
    </FieldGroup>
  );
}

export function Toggle({
  id,
  label,
  'aria-describedby': describedBy,
  checked,
  disabled,
  labelClickable = true,
  onChange,
}: {
  id: string;
  label: string;
  'aria-describedby'?: string;
  checked: boolean;
  disabled?: boolean;
  labelClickable?: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <FieldGroup>
      <PrimitiveField orientation="horizontal" data-disabled={disabled || undefined}>
        <FieldContent className="min-w-0">
          {labelClickable ? (
            <FieldLabel id={`${id}-label`} htmlFor={id}>
              {label}
            </FieldLabel>
          ) : (
            <span id={`${id}-label`}>{label}</span>
          )}
        </FieldContent>
        <Switch
          id={id}
          checked={checked}
          disabled={disabled}
          onCheckedChange={onChange}
          aria-labelledby={`${id}-label`}
          aria-describedby={describedBy}
        />
      </PrimitiveField>
    </FieldGroup>
  );
}

export type ListView = 'grid' | 'list';

export function ViewToggle({
  label,
  value,
  onChange,
}: {
  label: string;
  value: ListView;
  onChange: (value: ListView) => void;
}) {
  const { t } = useI18n();
  return (
    <ToggleGroup
      size="lg"
      deselectable={false}
      variant="outline"
      aria-label={label}
      value={[value]}
      onValueChange={([next]) => {
        if (next === 'grid' || next === 'list') onChange(next);
      }}
    >
      <ToggleGroupItem value="grid" aria-label={t('gridView')}>
        <LayoutGrid aria-hidden="true" />
      </ToggleGroupItem>
      <ToggleGroupItem value="list" aria-label={t('listView')}>
        <List aria-hidden="true" />
      </ToggleGroupItem>
    </ToggleGroup>
  );
}

type MenuAction = Pick<ComponentProps<typeof Button>, 'disabled' | 'variant'> & {
  children?: ReactNode;
  onClick?: () => void;
};

function menuItems(children: ReactNode): ReactElement<MenuAction>[] {
  return Children.toArray(children).flatMap((child) => {
    if (!isValidElement<MenuAction>(child)) return [];
    return child.type === Fragment ? menuItems(child.props.children) : [child];
  });
}

export function Menu({
  children,
  label,
  size = 'icon',
}: {
  children: ReactNode;
  label?: string;
  size?: 'icon' | 'icon-lg';
}) {
  const { t } = useI18n();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            data-menu-trigger
            variant="ghost"
            size={size}
            aria-label={label || t('actions')}
          />
        }
      >
        <Ellipsis />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuGroup>
          {menuItems(children).map((child, index) => (
            <DropdownMenuItem
              key={index}
              disabled={child.props.disabled}
              variant={child.props.variant === 'destructive' ? 'destructive' : 'default'}
              onSelect={() => void child.props.onClick?.()}
            >
              {child.props.children}
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
