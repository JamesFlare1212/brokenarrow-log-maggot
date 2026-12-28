import { useI18n } from '@/hooks/useI18n';
import { clock, fmt } from '../timeline/model';
import type { NetCapture } from '@ba/contracts';

export function SupplyCaptures({ events }: { events: NetCapture[] }) {
  const { locale } = useI18n();
  const zh = locale === 'zh';
  const outcomes: Record<string, string> = zh
    ? {
        held: '终场剩余',
        destroyed: '被毁',
        retaken: '部分夺回',
        depleted: '耗尽',
        transferred: '转运',
        mixed: '混堆',
        removed: '移除',
      }
    : {
        held: 'At end',
        destroyed: 'Destroyed',
        retaken: 'Partly recovered',
        depleted: 'Depleted',
        transferred: 'Moved',
        mixed: 'Merged',
        removed: 'Removed',
      };

  return (
    <span className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
      {events.map((c) => (
        <span
          key={c.id + '-' + c.time}
          className="inline-flex items-center gap-1.5"
          data-testid="supply-capture-event"
        >
          {clock(c.time / 1000)}
          {events.length > 1 && <b className="text-foreground">{fmt(c.score)}</b>}
          <span aria-hidden>·</span>
          {c.until != null && <span>{clock(c.until / 1000)}</span>}
          <span>{outcomes[c.fate]}</span>
          {['held', 'destroyed'].includes(c.fate) && <span>{fmt(c.remaining)}</span>}
        </span>
      ))}
    </span>
  );
}
