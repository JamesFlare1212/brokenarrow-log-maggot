import {
  createContext,
  useContext,
  useEffect,
  useId,
  useState,
  type ComponentProps,
  type ReactElement,
  type ReactNode,
  type RefObject,
} from 'react';
import { flushSync } from 'react-dom';
import { Button } from './ui/button';
import { Badge } from './ui/badge';
import { panelShapeClasses } from '@/lib/surfaces';
import { cn } from '@/lib/utils';
import { Tooltip as PrimitiveTooltip, TooltipContent, TooltipTrigger } from './ui/tooltip';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover';
import { renderElement } from '@ui-sdk/react/primitive';

export const TooltipAutoFocusContext = createContext<RefObject<boolean> | null>(null);

export function Tooltip({
  children,
  content,
  side = 'top',
  type,
}: {
  children: ReactElement;
  content: ReactNode;
  side?: 'top' | 'bottom' | 'left' | 'right';
  type?: ComponentProps<typeof PrimitiveTooltip>['type'];
}) {
  return (
    <PrimitiveTooltip delay={400} type={type}>
      <TooltipTrigger render={children} />
      <TooltipContent side={side}>{content}</TooltipContent>
    </PrimitiveTooltip>
  );
}

type TooltipButtonProps = ComponentProps<typeof Button> & {
  tooltip?: ReactNode;
  pinOnClick?: boolean;
};

export function TooltipButton({
  tooltip,
  title,
  pinOnClick = false,
  'aria-describedby': describedBy,
  ...props
}: TooltipButtonProps) {
  const defaultId = useId();
  const id = props.id ?? defaultId;
  const content = tooltip ?? title ?? props['aria-label'];
  if (!content) return <Button type="button" aria-describedby={describedBy} {...props} />;
  const button = (
    <Button
      type="button"
      id={id}
      aria-describedby={props.disabled !== undefined ? describedBy : undefined}
      {...props}
    />
  );
  return (
    <Explanation
      trigger={
        props.disabled !== undefined ? (
          <span
            className="inline-flex"
            role="group"
            tabIndex={props.disabled ? 0 : undefined}
            aria-labelledby={id}
          >
            {button}
          </span>
        ) : (
          button
        )
      }
      id={id}
      content={content}
      describedBy={describedBy}
      pinOnClick={pinOnClick}
    />
  );
}

export function TooltipBadge({
  variant = 'secondary',
  tooltip,
  'aria-describedby': describedBy,
  ...props
}: ComponentProps<'button'> & {
  variant?: ComponentProps<typeof Badge>['variant'];
  tooltip: ReactNode;
}) {
  const defaultId = useId();
  const id = props.id ?? defaultId;
  return (
    <Explanation
      trigger={
        <Badge
          variant={variant}
          render={<button type="button" id={id} {...props} data-slot="badge" />}
        />
      }
      id={id}
      content={tooltip}
      describedBy={describedBy}
      pinOnClick
      rich
    />
  );
}

function Explanation({
  trigger,
  id,
  content,
  describedBy,
  pinOnClick,
  rich = false,
}: {
  trigger: ReactElement;
  id: string;
  content: ReactNode;
  describedBy?: string;
  pinOnClick: boolean;
  rich?: boolean;
}) {
  const autoFocus = useContext(TooltipAutoFocusContext);
  const [hint, setHint] = useState<'focus' | 'hover' | null>(null);
  const [pinned, setPinned] = useState(false);
  useEffect(() => {
    if (hint !== 'hover') return;
    const dismiss = () => setHint(null);
    document.addEventListener('scroll', dismiss, true);
    return () => document.removeEventListener('scroll', dismiss, true);
  }, [hint]);
  const hintTrigger = pinOnClick ? (
    <PopoverTrigger
      render={trigger}
      onKeyDownCapture={(event) => {
        if (pinned && event.key === 'Tab') flushSync(() => setPinned(false));
      }}
    />
  ) : (
    trigger
  );
  const panelClassName = rich
    ? cn(panelShapeClasses, 'w-80 max-w-[calc(100vw-2rem)] max-h-[70svh] overflow-y-auto px-6 py-5')
    : undefined;
  const panelContent = (gap: string) => (
    <div className={cn('flex flex-col', rich ? 'gap-4' : gap)}>{content}</div>
  );
  const explanation = (
    <PrimitiveTooltip
      delay={400}
      open={hint !== null && !pinned}
      onOpenChange={(value, details) => {
        if (value && (autoFocus?.current || pinned)) details.cancel();
        else if (value && pinOnClick && details.reason === 'trigger-hover')
          flushSync(() => setHint('hover'));
        else setHint(value ? (details.reason === 'trigger-focus' ? 'focus' : 'hover') : null);
      }}
    >
      <TooltipTrigger
        render={
          describedBy
            ? (props) =>
                renderElement(
                  'button',
                  {
                    ...props,
                    'aria-describedby': [describedBy, props['aria-describedby']]
                      .filter(Boolean)
                      .join(' '),
                  },
                  hintTrigger,
                )
            : hintTrigger
        }
      />
      <TooltipContent
        variant={rich ? 'popover' : 'default'}
        className={panelClassName}
        sideOffset={rich ? 8 : undefined}
        collisionPadding={rich ? 12 : undefined}
      >
        {panelContent('gap-1')}
      </TooltipContent>
    </PrimitiveTooltip>
  );
  if (!pinOnClick) return explanation;
  return (
    <Popover
      open={pinned}
      onOpenChange={(value) => {
        setHint(null);
        setPinned(value);
      }}
    >
      {explanation}
      <PopoverContent
        variant="tooltip"
        aria-labelledby={id}
        className={cn('max-h-[70svh] overflow-y-auto', panelClassName)}
        side={rich ? 'top' : undefined}
        sideOffset={rich ? 8 : undefined}
        collisionPadding={rich ? 12 : undefined}
        initialFocus="none"
        finalFocus="none"
      >
        {panelContent('gap-2')}
      </PopoverContent>
    </Popover>
  );
}
