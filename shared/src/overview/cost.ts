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
function written(usd: number, { estimate, isLeast, format = formatCost }: { estimate: boolean; isLeast: boolean; format?: (usd: number) => string }): string {
  if (!usd && isLeast) return '–';
  const text = isLeast ? `${format(usd)}+` : format(usd);
  return estimate ? `(${text})` : text;
}

const hasCost = ({ usd, unpriced }: CostPart): boolean => usd > 0 || unpriced.length > 0;
const hasUnpriced = ({ unpriced }: CostPart): boolean => unpriced.length > 0;
const sumOf = (parts: readonly CostPart[]): number => parts.reduce((sum, { usd }) => sum + usd, 0);

const listOf = (parts: readonly CostPart[]): string => [...new Set(parts.map(({ cli }) => cliLabel(cli)))].join(', ');

const COUNTED = 'counted from the tokens at the prices of the API, not from the bill';
const ESTIMATED = 'what the tokens would cost at the prices of the API, not what the plan costs';

/** Something to say of some of the parts, when there are any. */
const sayOf = (parts: readonly CostPart[], text: (names: string) => string): string => (parts.length ? text(listOf(parts)) : '');

/** “1 model without a price: qwen3-coder”; empty when all have one. */
function unpricedModels(parts: readonly CostPart[]): string {
  const models = [...new Set(parts.flatMap(({ unpriced }) => unpriced))];
  if (!models.length) return '';
  const count = models.length === 1 ? '1 model' : `${models.length} models`;
  return `${count} without a price: ${models.join(', ')}`;
}

const isCounted = ({ billing }: CostPart): boolean => billing !== 'own';

/** What the cost of some parts of one kind is, and what it leaves out. */
function saidOf(parts: readonly CostPart[], estimate: boolean): string[] {
  return [
    sayOf(parts.filter(isCounted), (names) => `${names}: ${estimate ? ESTIMATED : COUNTED}.`),
    sayOf(
      parts.filter(({ billing }) => billing === 'own'),
      (names) => `${names}: the cost it declares.`,
    ),
    sayOf(
      parts.filter(({ billing }) => billing === 'unknown'),
      (names) => `How ${names} is paid is not known.`,
    ),
    sayOf(parts.filter(hasUnpriced), () => `+ ${unpricedModels(parts)}.`),
  ];
}

/** How a CLI is paid is not in its transcripts: it is how it is paid now. */
const paidNow = (parts: readonly CostPart[]): string => sayOf(parts.filter(isCounted), () => 'All of it counts as paid the way it is now, and a key that is only in a file the shell reads is not seen.');

/** What the number is, and what it leaves out. */
function hintOf(parts: readonly CostPart[], estimate: boolean, isPartial: boolean): string {
  return [...saidOf(parts, estimate), isPartial ? 'The sessions of before are still being read: there may be more.' : '', paidNow(parts)].filter(Boolean).join(' ');
}

/** What was paid for by use, and what is an estimate; without what cost nothing. */
const byKind = (parts: readonly CostPart[]): { paid: CostPart[]; estimated: CostPart[] } => ({
  paid: parts.filter((part) => hasCost(part) && !isEstimate(part)),
  estimated: parts.filter((part) => hasCost(part) && isEstimate(part)),
});

/** What the costs of some parts, of either kind, are and leave out. */
function costHint(parts: readonly CostPart[]): string {
  const { paid, estimated } = byKind(parts);
  return [...saidOf(paid, false), ...saidOf(estimated, true), paidNow([...paid, ...estimated])].filter(Boolean).join(' ');
}

interface CostPeriod {
  /** “week”, after what the figure is. */
  when: string;
  /** Some of what was spent is not counted yet. */
  isPartial: boolean;
}

/** The figure of one kind of cost, or none when there is nothing of it. */
function figureOf(all: readonly CostPart[], estimate: boolean, { when, isPartial }: CostPeriod): Figure[] {
  const parts = byKind(all)[estimate ? 'estimated' : 'paid'];
  if (!parts.length) return [];
  const key = estimate ? 'estimated' : 'cost';
  const isLeast = isPartial || parts.some(hasUnpriced);
  return [{ key, value: written(sumOf(parts), { estimate, isLeast }), label: `${key} · ${when}`, hint: hintOf(parts, estimate, isPartial) }];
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
  const { usd } = part;
  const isLeast = hasUnpriced(part);
  if (!usd) return written(0, { estimate: false, isLeast });
  const estimate = isEstimate(part);
  return estimate ? `${written(usd, { estimate, isLeast })} estimated` : written(usd, { estimate, isLeast });
}

/** The same with a word for what has no price, where a plus is not enough. */
function costLine(part: CostPart): string {
  if (!hasUnpriced(part)) return costText(part);
  return part.usd ? `${costText(part)}, at least` : `${costText(part)} · no price`;
}

const PAID_BY: Readonly<Record<Billing, string>> = {
  api: 'paid by use, as it is now',
  plan: 'an estimate, as a plan pays for it now',
  own: 'the cost it declares',
  unknown: 'an estimate, as how it is paid is not known',
};

/** What a cost is, in a few words: the CLI, how it is paid, and the models without a price. */
const costDetail = (part: CostPart): string => [`${cliLabel(part.cli)}: ${PAID_BY[part.billing]}`, unpricedModels([part])].filter(Boolean).join(' · ');

/** From here on a column says whole dollars: there is no room for more. */
const WHOLE_FROM = 10;
const shortCost = (usd: number): string => (usd >= WHOLE_FROM ? `$${Math.round(usd).toLocaleString('en-US')}` : formatCost(usd));

/** `text` is in a few letters, for a column, and `all` in full: “$61.20 paid”. */
interface KindTotal {
  usd: number;
  text: string;
  all: string;
}

/** What some parts of one kind cost together. */
function kindTotal(parts: readonly CostPart[], estimate: boolean): KindTotal {
  const usd = sumOf(parts);
  const how = { estimate, isLeast: parts.some(hasUnpriced) };
  return { usd, text: written(usd, { ...how, format: shortCost }), all: `${written(usd, how)} ${estimate ? 'estimated' : 'paid'}` };
}

export type { Billing, CostPart, CostPeriod, KindTotal };
export { byKind, costDetail, costFigures, costHint, costLine, costText, kindTotal };
