import { cn } from './utils';

export const chartMarkShapeClasses =
  'rounded-[calc(var(--radius-detail)/4)] [corner-shape:squircle]';
export const detailShapeClasses = 'rounded-(--radius-detail) [corner-shape:squircle]';
export const controlShapeClasses = 'rounded-(--radius-control) [corner-shape:squircle]';
export const contentShapeClasses = 'rounded-(--radius-content) [corner-shape:squircle]';
export const iconFrameShapeClasses =
  'rounded-[min(var(--radius-content),var(--icon-frame-size)/2)] [corner-shape:squircle]';
export const panelShapeClasses = 'rounded-(--radius-panel) [corner-shape:squircle]';
export const joinedSurfaceClasses =
  'data-[joined=top]:rounded-t-none data-[joined=start]:rounded-s-[calc(var(--radius-control)-var(--frame-stroke))] [corner-shape:squircle]';
export const inheritedShapeClasses = 'rounded-[inherit] [corner-shape:inherit]';

export const segmentedControlClasses =
  'items-center gap-0.5 border border-border [--segment-padding:--spacing(0.5)] p-(--segment-padding) rounded-[calc(var(--radius-control)+var(--segment-padding)+var(--frame-stroke))] [corner-shape:squircle]';

export const actionFrameClasses =
  '[--action-padding:--spacing(1)] p-(--action-padding) rounded-[calc(var(--control-standard-radius)+var(--action-padding)+var(--frame-stroke))] [corner-shape:squircle]';

export const glassMaterialClasses =
  'shadow-(--glass-shadow) backdrop-blur-(--glass-blur) backdrop-saturate-(--glass-saturation)';

export const overlayBackdropClasses =
  'z-50 bg-black/10 duration-100 supports-backdrop-filter:backdrop-blur-xs data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0 data-closed:fill-mode-forwards';

const overlayMaterialClasses = cn(
  glassMaterialClasses,
  'bg-popover text-popover-foreground ring-1 ring-(--glass-border)',
);

export const glassOverlaySurfaceClasses = cn(overlayMaterialClasses, contentShapeClasses);

export const glassMenuSurfaceClasses = cn(
  overlayMaterialClasses,
  '[--menu-padding:--spacing(1)]',
  'rounded-[calc(var(--control-compact-radius)+var(--menu-padding))] [corner-shape:squircle]',
);

export const glassTooltipSurfaceClasses = cn(
  overlayMaterialClasses,
  controlShapeClasses,
  'bg-(--glass-surface)',
);
