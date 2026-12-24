// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// cost.ts — how a cost is written (design, section 5): what was paid for by use is a cost, what a plan covers is an
// estimate in brackets, and the two are never added together. A total that leaves something out ends with a plus.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { cliLabel, formatCost } from '../activity-text';
import type { Figure } from './types';

/** How the CLI that spent it is paid for; `own` is a cost the CLI declares itself. */
type Billing = 'plan' | 'api' | 'own' | 'unknown';

/** What one CLI spent. `usd` leaves out the models without a price, which `unpriced` names. */
interface CostPart {
  cli: string;
  usd: number;
  billing: Billing;
  unpriced: string[];
}

/** A number counted from the tokens, not paid: with a plan, or when how it is paid is not known. */
const isEstimate = ({ billing }: CostPart): boolean => billing === 'plan' || billing === 'unknown';

/** What to write for some dollars: zero with something left out is not known, never $0.00. */
function written(usd: number, { estimate, isLeast }: { estimate: boolean; isLeast: boolean }): string {
  if (!usd && isLeast) return '–';
  const text = isLeast ? `${formatCost(usd)}+` : formatCost(usd);
  return estimate ? `(${text})` : text;
}

const listOf = (parts: readonly CostPart[]): string => [...new Set(parts.map(({ cli }) => cliLabel(cli)))].join(', ');

const COUNTED = 'counted from the tokens at the prices of the API, not from the bill';
const ESTIMATED = 'what the tokens would cost at the prices of the API, not what the plan costs';

/** Something to say of some of the parts, when there are any. */
const sayOf = (parts: readonly CostPart[], text: (names: string) => string): string => (parts.length ? text(listOf(parts)) : '');

function unpricedText(parts: readonly CostPart[]): string {
  const models = [...new Set(parts.flatMap(({ unpriced }) => unpriced))];
  if (!models.length) return '';
  return `+ ${models.length} ${models.length === 1 ? 'model' : 'models'} without a price: ${models.join(', ')}.`;
}

/** What the number is, and what it leaves out. How a CLI is paid is not in its transcripts: it is how it is paid now. */
function hintOf(parts: readonly CostPart[], estimate: boolean, isPartial: boolean): string {
  const counted = parts.filter(({ billing }) => billing !== 'own');
  return [
    sayOf(counted, (names) => `${names}: ${estimate ? ESTIMATED : COUNTED}.`),
    sayOf(parts.filter(({ billing }) => billing === 'own'), (names) => `${names}: the cost it declares.`),
    sayOf(parts.filter(({ billing }) => billing === 'unknown'), (names) => `How ${names} is paid is not known.`),
    unpricedText(parts),
    isPartial ? 'The sessions of before are still being read: there may be more.' : '',
    sayOf(counted, () => 'All of it counts as paid the way it is now, and a key that is only in a file the shell reads is not seen.'),
  ].filter(Boolean).join(' ');
}

interface CostPeriod {
  /** “week”, after what the figure is. */
  when: string;
  /** Some of what was spent is not counted yet. */
  isPartial: boolean;
}

/** The figure of one kind of cost, or none when there is nothing of it. */
function figureOf(all: readonly CostPart[], estimate: boolean, { when, isPartial }: CostPeriod): Figure[] {
  const parts = all.filter((part) => isEstimate(part) === estimate && (part.usd > 0 || part.unpriced.length > 0));
  if (!parts.length) return [];
  const key = estimate ? 'estimated' : 'cost';
  const usd = parts.reduce((sum, part) => sum + part.usd, 0);
  const isLeast = isPartial || parts.some(({ unpriced }) => unpriced.length > 0);
  return [{ key, value: written(usd, { estimate, isLeast }), label: `${key} · ${when}`, hint: hintOf(parts, estimate, isPartial) }];
}

/** The figures of a period: the cost, the estimate, or both. */
function costFigures(parts: readonly CostPart[], period: CostPeriod): Figure[] {
  const figures = [...figureOf(parts, false, period), ...figureOf(parts, true, period)];
  if (figures.length) return figures;
  // Nothing spent: there is nothing to call paid or estimated.
  const label = `cost · ${period.when}`;
  if (period.isPartial) return [{ key: 'cost', value: '–', label, hint: 'The sessions are still being read.' }];
  return [{ key: 'cost', value: formatCost(0), label, hint: 'No session of this project used a model yet.' }];
}

/** One part on one line, for a row or a bar. */
function costText(part: CostPart): string {
  const { usd, unpriced } = part;
  const isLeast = unpriced.length > 0;
  if (!usd) return written(0, { estimate: false, isLeast });
  const estimate = isEstimate(part);
  return estimate ? `${written(usd, { estimate, isLeast })} estimated` : written(usd, { estimate, isLeast });
}

export type { Billing, CostPart, CostPeriod };
export { costFigures, costText };
