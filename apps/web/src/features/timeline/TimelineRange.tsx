import { TimerReset, Clock3 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { clock } from './model';
import { Menu, useTimeline } from './presentation';

export function TimelineRange() {
  const { data, range, setRange, full, t } = useTimeline();
  const choices = Array.from({ length: Math.ceil(data.duration / 900) }, (_, i) => ({
    start: i * 900,
    end: Math.min((i + 1) * 900, data.duration),
    openStart: i > 0,
  }));
  const selected = choices.findIndex((r) => r.start === range.start && r.end === range.end);
  const label = clock(range.start) + '–' + clock(range.end);
  return (
    <div className="flex min-w-0 items-center gap-1" data-testid="timeline-range">
      {!full && (
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t('timeline.resetTime')}
          title={t('timeline.resetTime')}
          onClick={() => setRange({ start: 0, end: data.duration })}
        >
          <TimerReset />
        </Button>
      )}
      <Menu
        label={t('timeline.timeWindow')}
        value={full ? 'all' : selected >= 0 ? String(selected) : 'selection'}
        icon={<Clock3 data-icon="inline-start" />}
        items={[
          ['all', t('timeline.wholeMatch')],
          ...(!full && selected < 0 ? [['selection', label] as const] : []),
          ...(choices.length > 1
            ? choices.map((r, i) => [String(i), clock(r.start) + '–' + clock(r.end)] as const)
            : []),
        ]}
        onChange={(key) => {
          if (key === 'all') setRange({ start: 0, end: data.duration });
          else if (key !== 'selection') setRange(choices[Number(key)]!);
        }}
      />
    </div>
  );
}
