// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The product requirements of a project, put together from what Axiboard knows of
// it, with no model: the part of the brief the user wrote, the phases of the plan
// as groups of requirements with their items, the specs the factory wrote, and
// the open todos. It is the project as it is now, whatever days the history
// covers. What is written nowhere (goals, users, what is out of scope) is said
// to be missing, never made up.
import { percent, times } from '../../../shared/src/activity-text';
import { demote } from './history-markdown';

export interface PrdPhase {
  title: string;
  done: boolean;
  items: readonly { text: string; done: boolean }[];
}

/** A job of the factory that was not turned down, with the spec it was built from. */
export interface PrdSpec {
  title: string;
  stage: string;
  pullRequest?: string;
  text: string;
}

export interface PrdSources {
  project: string;
  /** The brief without the block Axiboard keeps in it. */
  brief: string;
  phases: readonly PrdPhase[];
  todos: readonly { text: string; done: boolean }[];
  specs: readonly PrdSpec[];
}

const MANAGED = /<!-- axiboard:managed -->[\s\S]*?<!-- \/axiboard:managed -->\n?/g;

/** What the user wrote of a brief: the block Axiboard keeps up to date is about the tools, not about the product. */
export const ownBrief = (brief: string): string => brief.replace(MANAGED, '').trim();

/** `Phase 12: Name` is numbered here again: the number of the plan is said by the requirement's own. */
const nameOf = (title: string): string => title.replace(/^(?:phase|fase)\s+\d+\s*[:.–-]\s*/i, '');

const isDone = (phase: PrdPhase): boolean => phase.done || (phase.items.length > 0 && phase.items.every(item => item.done));
const box = (value: boolean): string => (value ? '[x]' : '[ ]');

function requirement(phase: PrdPhase, index: number): string {
  const number = `R${index + 1}`;
  const items = phase.items.map((item, i) => `- ${box(item.done || phase.done)} **${number}.${i + 1}** ${item.text}`);
  return [`#### ${number}. ${nameOf(phase.title)} — ${isDone(phase) ? 'done' : 'open'}`, ...(items.length ? ['', ...items] : [])].join('\n');
}

function statusOf(phases: readonly PrdPhase[], open: number): string {
  const items = phases.flatMap(phase => phase.items.map(item => item.done || phase.done));
  const done = items.filter(Boolean).length;
  const groups = phases.filter(isDone).length;
  return [
    `- Requirements: ${done} of ${items.length} done (${percent(done, items.length)})`,
    `- Groups: ${groups} of ${phases.length} done`,
    `- Backlog: ${times(open, 'open todo')}`,
  ].join('\n');
}

const specText = ({ title, stage, pullRequest, text }: PrdSpec): string => (
  [`#### ${title} — ${[stage, ...(pullRequest ? [pullRequest] : [])].join(' · ')}`, '', demote(text, 4)].join('\n'));

/** The PRD as a section of the history, its headings from level 2 down. */
export function prdText({ project, brief, phases, todos, specs }: PrdSources): string {
  const open = todos.filter(todo => !todo.done);
  const part = (title: string, text: string): string[] => (text ? [`### ${title}\n\n${text}`] : []);
  return [
    `## PRD: ${project}`,
    'Product requirements as they are now, put together from the brief, the plan, the specs of the factory and the todos.',
    ...part('Status', statusOf(phases, open.length)),
    ...part('Context', demote(ownBrief(brief), 3)),
    ...part('Requirements', phases.map(requirement).join('\n\n')),
    ...part('Specs of the factory', specs.map(specText).join('\n\n')),
    ...part('Backlog', open.map(todo => `- ${todo.text}`).join('\n')),
    '> Not written anywhere in Axiboard, and so not here: the goals of the product, who uses it, and what is out of scope.',
  ].join('\n\n');
}
