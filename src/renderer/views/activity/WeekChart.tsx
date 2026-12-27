// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Tokens by week as bars, drawn with CSS: a column for each week, as tall as its cost (or its tokens, while no price is known), the
// week and its numbers in the tooltip, and a label under some of them.
import type { ReactElement } from 'react';
import { formatTokens, times, tokenTotal, weekCost } from '../../../../shared/src/activity-text';
import type { ActivityWeek } from '../../../../shared/src/activity-types';
import { formatDay } from './format';

/** How many labels at most are written under the bars. */
const LABELS = 8;

export function WeekChart({ weeks }: Readonly<{ weeks: readonly ActivityWeek[] }>): ReactElement {
  const byCost = weeks.some((week) => week.costUsd > 0);
  const value = (week: ActivityWeek): number => (byCost ? week.costUsd : tokenTotal(week));
  const top = Math.max(...weeks.map(value), 0);
  const every = Math.ceil(weeks.length / LABELS);
  const isPartial = byCost && weeks.some((week) => week.unpriced > 0);
  const highest = byCost ? weekCost({ costUsd: top, unpriced: 0 }) : `${formatTokens(top)} tokens`;
  const summary = `${times(weeks.length, 'week')}, the highest ${highest}${isPartial ? ', without the models whose price is not known' : ''}`;
  return (
    <div className="ac-chart" role="img" aria-label={`Tokens by week: ${summary}`}>
      <div className="ac-chart-bars">
        {weeks.map((week) => (
          <div key={week.week} className="ac-chart-col" title={`Week of ${formatDay(week.week)}\n${formatTokens(tokenTotal(week))} tokens\n${weekCost(week)}`}>
            <div className="ac-chart-bar" style={{ height: `${Math.max((value(week) / (top || 1)) * 100, value(week) > 0 ? 2 : 0)}%` }}></div>
          </div>
        ))}
      </div>
      <div className="ac-chart-labels" aria-hidden="true">
        {weeks.map((week, index) => (
          <span key={week.week} className="ac-chart-label">
            {index % every === 0 ? formatDay(week.week) : ''}
          </span>
        ))}
      </div>
      <div className="ac-chart-caption">
        {byCost ? 'Cost by week, at the prices of the API' : 'Tokens by week'} · {summary}
      </div>
    </div>
  );
}
