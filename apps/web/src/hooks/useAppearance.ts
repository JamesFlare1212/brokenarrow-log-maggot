import { useLayoutEffect } from 'react';
import { GLASS_OPACITY, type PublicConfig, type WindowThemeColors } from '@ba/contracts';

function readWindowThemeColors(): WindowThemeColors | undefined {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return;
  const styles = getComputedStyle(document.body);
  const toHex = (color: string) => {
    context.fillStyle = color;
    context.fillRect(0, 0, 1, 1);
    return (
      '#' +
      Array.from(context.getImageData(0, 0, 1, 1).data)
        .slice(0, 3)
        .map((channel) => channel.toString(16).padStart(2, '0'))
        .join('')
    );
  };
  return { background: toHex(styles.backgroundColor), foreground: toHex(styles.color) };
}

export type Appearance = Pick<
  PublicConfig,
  'theme' | 'themeMode' | 'lightTheme' | 'darkTheme' | 'glassOpacity' | 'eloColorScheme'
>;
export function colorSchemeFor(
  appearance: Pick<Appearance, 'theme' | 'lightTheme' | 'darkTheme'>,
  mode: 'light' | 'dark',
) {
  return (
    appearance[mode === 'light' ? 'lightTheme' : 'darkTheme'] ??
    (appearance.theme === 'light' ? 'dark' : appearance.theme)
  );
}
function watchFrameStroke() {
  const root = document.documentElement;
  let resolution: MediaQueryList | undefined;
  let ratio = 0;
  const update = () => {
    const next = window.devicePixelRatio || 1;
    if (ratio === next) return;
    resolution?.removeEventListener('change', update);
    ratio = next;
    const pixels = Math.max(1, Math.floor(ratio));
    root.style.setProperty('--frame-stroke', String(pixels / ratio) + 'px');
    resolution = window.matchMedia?.('(resolution: ' + ratio + 'dppx)');
    resolution?.addEventListener('change', update);
  };
  update();
  return () => {
    resolution?.removeEventListener('change', update);
    root.style.removeProperty('--frame-stroke');
  };
}

export function useAppearance(appearance: Appearance | undefined) {
  useLayoutEffect(watchFrameStroke, []);
  const theme = appearance?.theme,
    themeMode = appearance?.themeMode,
    lightTheme = appearance?.lightTheme,
    darkTheme = appearance?.darkTheme,
    eloColorScheme = appearance?.eloColorScheme ?? 'green-up',
    glassOpacity = appearance?.glassOpacity ?? GLASS_OPACITY.default;
  useLayoutEffect(() => {
    document.documentElement.dataset.eloColorScheme = eloColorScheme;
  }, [eloColorScheme]);
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.style.setProperty('--glass-opacity', `${glassOpacity}%`);
    if (glassOpacity === GLASS_OPACITY.max) root.style.setProperty('--glass-blur', '0px');
    else root.style.removeProperty('--glass-blur');
  }, [glassOpacity]);
  useLayoutEffect(() => {
    if (!theme || !themeMode) return;
    const root = document.documentElement;
    const media = window.matchMedia?.('(prefers-color-scheme: dark)');
    const apply = () => {
      const mode = themeMode === 'system' ? (media?.matches ? 'dark' : 'light') : themeMode;
      root.dataset.theme = colorSchemeFor({ theme, lightTheme, darkTheme }, mode);
      root.dataset.mode = mode;
      root.classList.toggle('dark', mode === 'dark');
      root.style.colorScheme = mode;
      root.dataset.windowControlsOverlay = String(Boolean(window.assistant?.setWindowTheme));
      const setWindowTheme = window.assistant?.setWindowTheme;
      if (setWindowTheme) {
        const colors = readWindowThemeColors();
        void (colors ? setWindowTheme(mode, colors) : setWindowTheme(mode)).catch(() => {});
      }
    };
    apply();
    if (themeMode === 'system') media?.addEventListener('change', apply);
    return () => media?.removeEventListener('change', apply);
  }, [theme, themeMode, lightTheme, darkTheme]);
}
