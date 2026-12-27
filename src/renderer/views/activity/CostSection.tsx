// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Tokens and cost: by model (a table) and by week (bars). The cost is what the tokens would cost on the API, a measure to compare
// with, not what the plan costs; a model whose price is not known says so and is left out of the totals.
import type { ReactElement } from 'react';
import { costText, formatCost, formatTokens, times, tokenTotal } from '../../../../shared/src/activity-text';
import type { ActivityUsage, ActivityWeek } from '../../../../shared/src/activity-types';
import { WeekChart } from './WeekChart';

function ModelTable({ usage }: Readonly<{ usage: readonly ActivityUsage[] }>): ReactElement {
  return (
    <table className="ac-table ac-models">
      <thead>
        <tr>
          <th>Model</th>
          <th>Answers</th>
          <th>Input</th>
          <th>Output</th>
          <th>Cache read</th>
          <th>Cache write</th>
          <th>Cost</th>
        </tr>
      </thead>
      <tbody>
        {usage.map((one) => (
          <tr key={one.model}>
            <td className="ac-cell-name" title={one.model}>
              {one.model}
            </td>
            <td>{one.responses.toLocaleString('en-US')}</td>
            <td>{formatTokens(one.input)}</td>
            <td>{formatTokens(one.output)}</td>
            <td>{formatTokens(one.cacheRead)}</td>
            <td>{formatTokens(one.cacheWrite)}</td>
            <td className={one.costUsd === null ? 'ac-unknown' : ''}>{formatCost(one.costUsd)}</td>
          </tr>
        ))}
      </tbody>
      {usage.length > 1 ? (
        <tfoot>
          <tr>
            <td>All</td>
            <td colSpan={4}>
              {formatTokens(usage.reduce((sum, one) => sum + tokenTotal(one), 0))} tokens in{' '}
              {times(
                usage.reduce((sum, one) => sum + one.responses, 0),
                'answer',
              )}
            </td>
            <td></td>
            <td>{costText(usage)}</td>
          </tr>
        </tfoot>
      ) : null}
    </table>
  );
}

export function CostSection({ usage, weeks }: Readonly<{ usage: readonly ActivityUsage[]; weeks: readonly ActivityWeek[] }>): ReactElement {
  return (
    <section className="ac-section" id="ac-cost">
      <h3 className="ac-h">Tokens and cost</h3>
      <p className="ac-hint">What the tokens would cost at the prices of the API: a measure to compare sessions with, not what your plan costs.{usage.some((one) => one.costUsd === null) ? ' A model whose price is not known is not counted in the totals.' : ''}</p>
      <div className="ac-card ac-cost">
        <div className="ac-table-wrap">
          <ModelTable usage={usage} />
        </div>
        {weeks.length > 0 ? <WeekChart weeks={weeks} /> : null}
      </div>
    </section>
  );
}
