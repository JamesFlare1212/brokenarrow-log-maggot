import { Area, AreaChart, CartesianGrid, ReferenceLine, XAxis, YAxis } from 'recharts';
import { formatDelta, formatMetric, formatTime } from '@ba/shared';
import { ChartContainer, ChartTooltip, ChartTooltipContent } from '@/components/ui/chart';
import { eloChangeClass } from '@/lib/elo';
import { useI18n } from '@/hooks/useI18n';
import type { buildRatingTrend } from './rating-trend';

export default function RatingTrendPlot({
  data,
  baseline,
  change,
  domain,
}: ReturnType<typeof buildRatingTrend>) {
  const { t, locale } = useI18n();
  const hasGaps = data.some((point) => point.ratingAfter === null);
  const color =
    change === null || change === 0
      ? 'var(--chart-1)'
      : change > 0
        ? 'var(--elo-increase)'
        : 'var(--elo-decrease)';
  return (
    <ChartContainer
      config={{ ratingAfter: { label: 'ELO', color } }}
      className="rating-trend-plot tabular-nums aspect-auto h-[200px] w-full"
    >
      <AreaChart
        accessibilityLayer={false}
        role="img"
        aria-label={t('ratingTrend')}
        data={data}
        margin={{ top: 12, right: 12, bottom: 0, left: 0 }}
      >
        <CartesianGrid vertical={false} strokeDasharray="3 5" />
        <XAxis
          dataKey="matchNumber"
          tickLine={false}
          axisLine={false}
          tickMargin={8}
          minTickGap={16}
          interval="preserveStartEnd"
        />
        <YAxis
          width={52}
          domain={domain}
          tickCount={5}
          tickLine={false}
          axisLine={false}
          tickMargin={8}
          allowDecimals={false}
          tickFormatter={(value: number) => formatMetric(value, 0)}
        />
        {baseline !== null && (
          <ReferenceLine
            y={baseline}
            stroke="var(--muted-foreground)"
            strokeOpacity={0.5}
            strokeDasharray="4 4"
          />
        )}
        <ChartTooltip
          isAnimationActive={false}
          filterNull={false}
          content={
            <ChartTooltipContent
              labelFormatter={(_, payload) => {
                const point = data[Number(payload[0]?.payload?.matchNumber) - 1];
                return point
                  ? `${t('ratingTrendMatch', { number: point.matchNumber })} · #${point.matchId}`
                  : null;
              }}
              formatter={(_, _name, item) => {
                const point = data[Number(item.payload?.matchNumber) - 1];
                if (!point) return null;
                return (
                  <div className="rating-trend-tooltip grid gap-1.5 [&_dl]:grid [&_dl]:gap-1.5 [&_dl>div]:flex [&_dl>div]:items-center [&_dl>div]:justify-between [&_dl>div]:gap-6 [&_dt]:text-muted-foreground [&_dd]:font-medium [&_dd]:tabular-nums">
                    <span className="text-muted-foreground">
                      {formatTime(point.endTime, locale)}
                    </span>
                    <dl>
                      <div>
                        <dt>ELO</dt>
                        <dd>{formatMetric(point.ratingAfter, 2)}</dd>
                      </div>
                      <div>
                        <dt>{t('eloDelta')}</dt>
                        <dd className={eloChangeClass(point.change)}>
                          {formatDelta(point.change)}
                        </dd>
                      </div>
                    </dl>
                  </div>
                );
              }}
            />
          }
        />
        <Area
          type="monotone"
          dataKey="ratingAfter"
          name="ELO"
          stroke="var(--color-ratingAfter)"
          strokeWidth={2}
          fill="var(--color-ratingAfter)"
          fillOpacity={0.08}
          connectNulls={false}
          isAnimationActive={false}
          dot={
            hasGaps || data.length === 1
              ? { r: 3, fill: 'var(--color-ratingAfter)', strokeWidth: 0 }
              : false
          }
          activeDot={{
            r: 4,
            fill: 'var(--color-ratingAfter)',
            stroke: 'var(--card)',
            strokeWidth: 2,
          }}
        />
      </AreaChart>
    </ChartContainer>
  );
}
