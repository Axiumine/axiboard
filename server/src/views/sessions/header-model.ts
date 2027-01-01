// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the line over a session says, in the desktop header's order: its agent, name, CLI and context, then its project and
// branch, and its state at the end. And what stays where there is no room for all.
import { contextShare, contextTokens } from '@axiboard/shared/context-usage-text';
import type { ContextUsage } from '@axiboard/shared/remote/dto';
import { barText } from '../../ui/bar';
import { fitParts, lineWidth, type Part } from '../../ui/fit-parts';
import { contextMark } from '../../ui/sidebar-marks';
import type { Tone } from '../../ui/tone';

export interface HeaderFacts {
  /** The state's mark, its colour and its words. */
  readonly mark: string;
  readonly tone: Tone;
  readonly words: string;
  readonly agent: string | undefined;
  readonly name: string;
  /** None for a plain terminal. */
  readonly cli: string | undefined;
  readonly project: string | undefined;
  readonly branch: string | undefined;
  readonly context: ContextUsage | undefined;
  /** What is offered at the limit of its CLI, once that is reached. */
  readonly limit?: string | undefined;
  /** What the branch has to look at, the last review and a two-agent try (views/agents/header-marks.ts). */
  readonly marks?: readonly Part[] | undefined;
}

/** The name is cut to this before anything else goes, then takes what room is left. */
const NAME_ROOM = 24;
/** The other long words are cut to this where the line is narrow. */
const SHORT_ROOM = 16;
const BAR = 6;

const cut = (text: string, most: number): string => {
  const letters = Array.from(text);
  return letters.length > most ? `${letters.slice(0, most - 1).join('')}…` : text;
};

function contextParts(usage: ContextUsage | undefined): Part[] {
  if (!usage) return [];
  const tokens = contextTokens(usage.tokens);
  const share = contextShare(usage);
  const { tone } = contextMark(usage);
  if (share === null) return [{ id: 'context', text: `${tokens} ctx`, keep: 90, tone }];
  const bar = `${share}% ${barText(share / 100, BAR)}`;
  return [{ id: 'context', text: `${tokens} ${bar}`, short: bar, keep: 90, tone }];
}

const optional = (id: string, text: string | undefined, keep: number): Part[] => (text ? [{ id, text, short: cut(text, SHORT_ROOM), keep, tone: 'muted' }] : []);

const limitParts = (limit: string | undefined): Part[] => (limit ? [{ id: 'limit', text: `! ${limit}`, short: '! limit', keep: 96, tone: 'warning' }] : []);

function partsOf(facts: HeaderFacts): Part[] {
  const { mark, tone, words, agent, name, cli, project, branch, context } = facts;
  return [
    ...optional('agent', agent ? `◇ ${agent}` : undefined, 45),
    { id: 'name', text: cut(name, NAME_ROOM), keep: 99, tone: 'text' },
    ...optional('cli', cli, 50),
    ...contextParts(context),
    ...optional('project', project, 40),
    ...optional('branch', branch ? `⎇ ${branch}` : undefined, 35),
    ...(facts.marks ?? []),
    ...limitParts(facts.limit),
    { id: 'state', text: `${mark} ${words}`, short: mark, keep: 95, tone },
  ];
}

/** The parts of the line in `room` columns, three columns apart. */
export function headerParts(facts: HeaderFacts, room: number): Part[] {
  const fitted = fitParts(partsOf(facts), room);
  const spare = room - lineWidth(fitted);
  return fitted.map((part) => (part.id === 'name' ? { ...part, text: cut(facts.name, Array.from(part.text).length + Math.max(0, spare)) } : part));
}
