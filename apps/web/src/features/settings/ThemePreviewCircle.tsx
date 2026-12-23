import type { ColorScheme } from '@ba/contracts';
import { cn } from '@/lib/utils';

export type ThemePreview = { scheme: ColorScheme; mode: 'light' | 'dark' };

export function ThemePreviewCircle({
  scheme,
  mode,
  className,
}: ThemePreview & { className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        'theme-palette relative isolate block size-14 shrink-0 contain-paint overflow-hidden rounded-full border-2 border-background',
        mode === 'dark'
          ? 'shadow-[inset_0_0_0_1px_rgb(255_255_255/0.14),0_1px_2px_rgb(0_0_0/0.18)] [--accent-center:28%_78%] [--action-center:82%_18%] [--accent-weight:62%]'
          : 'shadow-[inset_0_0_0_1px_rgb(0_0_0/0.10),0_1px_2px_rgb(0_0_0/0.08)] [--accent-center:72%_22%] [--action-center:18%_82%] [--accent-weight:72%]',
        className,
      )}
      data-theme={scheme}
      data-mode={mode}
    >
      <span className="absolute inset-0 scale-110 rounded-full blur-[3px] bg-[color:color-mix(in_oklab,var(--background)_80%,light-dark(#fff,#09090b))] bg-[image:radial-gradient(circle_at_var(--accent-center)_in_oklab,var(--primary),color-mix(in_oklab,var(--primary)_var(--accent-weight),transparent)_28%,transparent_58%),radial-gradient(circle_at_var(--action-center)_in_oklab,color-mix(in_oklab,var(--primary)_45%,transparent),transparent_55%)]" />
    </span>
  );
}
