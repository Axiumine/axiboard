// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// cost.ts — how a cost is written (design, section 5): what was paid for by use is a cost, what a plan covers is an
// estimate in brackets, and the two are never added together.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { formatCost } from '../activity-text';
import type { Figure } from './types';

/** How the CLI that spent it is paid for; `own` is a cost the CLI declares itself. */
type Billing = 'plan' | 'api' | 'own' | 'unknown';

/** `usd` leaves out the models without a price, which `unpriced` counts. */
interface CostPart {
  usd: number;
  billing: Billing;
  unpriced: number;
}

/** A number counted from the tokens, not paid: with a plan, or when how it is paid is not known. */
const isEstimate = (billing: Billing): boolean => billing === 'plan' || billing === 'unknown';

/** Zero with models left out means nothing could be priced: not known, never $0.00. */
const isUnknown = (usd: number, unpriced: number): boolean => !usd && unpriced > 0;

const written = (usd: number, estimate: boolean): string => (estimate ? `(${formatCost(usd)})` : formatCost(usd));

function unpricedHint(count: number): { hint?: string } {
  return count ? { hint: `+ ${count} ${count === 1 ? 'model' : 'models'} without a price` } : {};
}

/** The figure of one kind of cost, or none when there is nothing of it. */
function figureOf(parts: CostPart[], estimate: boolean, when: string): Figure[] {
  const own = parts.filter(part => isEstimate(part.billing) === estimate);
  const usd = own.reduce((sum, part) => sum + part.usd, 0);
  const unpriced = own.reduce((sum, part) => sum + part.unpriced, 0);
  if (!usd && !unpriced) return [];
  const key = estimate ? 'estimated' : 'cost';
  const value = isUnknown(usd, unpriced) ? '–' : written(usd, estimate);
  return [{ key, value, label: `${key} · ${when}`, ...unpricedHint(unpriced) }];
}

/** The figures of a period (`when`: "this week"): the cost, the estimate, or both. */
function costFigures(parts: CostPart[], when: string): Figure[] {
  const figures = [...figureOf(parts, false, when), ...figureOf(parts, true, when)];
  // Nothing spent: there is nothing to call paid or estimated.
  return figures.length ? figures : [{ key: 'cost', value: formatCost(0), label: when }];
}

/** One part on one line, for a row or a bar. */
function costText({ usd, billing, unpriced }: CostPart): string {
  if (isUnknown(usd, unpriced)) return '–';
  if (!usd) return formatCost(0);
  return isEstimate(billing) ? `${written(usd, true)} estimated` : written(usd, false);
}

export type { Billing, CostPart };
export { costFigures, costText };
