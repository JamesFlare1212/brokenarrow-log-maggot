import { cn } from '@/lib/utils';
import { contentShapeClasses, detailShapeClasses } from '@/lib/surfaces';
import type { Grid } from './density';
import { useI18n } from '@/hooks/useI18n';

const minimaps = import.meta.glob<string>('./maps/*.jpg', {
  eager: true,
  query: '?url',
  import: 'default',
});
export const mapFrameClass = cn(
  contentShapeClasses,
  'relative isolate overflow-hidden bg-battlefield',
);

export function ReplayMap({ grid }: { grid: Grid }) {
  const { scene, image } = grid;
  const { t } = useI18n();
  const src = scene && minimaps['./maps/' + scene.slug + '.jpg'];
  if (!image || !src) return null;
  return (
    <img
      src={src}
      alt={t('timeline.minimap')}
      data-testid="map-terrain"
      data-scene={scene.slug}
      draggable={false}
      className="pointer-events-none absolute max-w-none select-none"
      style={{
        left: image.left * 100 + '%',
        top: image.top * 100 + '%',
        width: image.width * 100 + '%',
        height: image.height * 100 + '%',
        filter: 'contrast(1.24) brightness(1.15)',
        opacity: 0.84,
        mixBlendMode: 'luminosity',
      }}
    />
  );
}
export function MapPreview({ grid }: { grid: Grid }) {
  if (!grid.scene) return null;
  return (
    <div className={mapFrameClass} style={{ aspectRatio: grid.columns + '/' + grid.rows }}>
      <ReplayMap grid={grid} />
      {grid.objectives.map((o) => {
        const p = grid.project(o);
        return (
          <span
            key={o.name}
            className={cn(
              detailShapeClasses,
              'absolute flex size-4 -translate-x-1/2 -translate-y-1/2 items-center justify-center border border-map-label/80 bg-map-badge/85 text-[10px] font-semibold text-map-label',
            )}
            style={{ left: (100 * p.x) / grid.columns + '%', top: (100 * p.y) / grid.rows + '%' }}
          >
            {o.name}
          </span>
        );
      })}
    </div>
  );
}
