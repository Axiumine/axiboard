// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sessions of a project's history (history.ts), day by day: what each one
// was, what was asked first, the files it changed and the commands it ran, and
// all it did when the whole timeline is wanted.
import type { ActivityAction, ActivitySession, HistorySection } from '../../../shared/src/activity-types';
import { cliLabel, costText, formatDuration, formatTokens, times, tokenTotal, toolLabel } from '../../../shared/src/activity-text';
import { code, hourOf } from './history-markdown';
import { dayOf } from './store';
import { COMMANDS, WRITES } from './targets';

export interface HistorySession extends ActivitySession {
  /** Who started it, in words. */
  startedBy: string;
  firstPrompt: string | null;
}

export interface SessionParts {
  has: (section: HistorySection) => boolean;
  hasCost: boolean;
  short: (text: string) => string;
}

const MARKS: Record<ActivityAction['state'], string> = { ok: '✓', error: '✗', stopped: '⊘', open: '…' };

const ended = ({ state, durationMs }: ActivityAction): string => (durationMs === null ? MARKS[state] : `${MARKS[state]} ${formatDuration(durationMs)}`);

/** How many times each value comes, the most frequent first. */
function tally(values: readonly string[]): [string, number][] {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]);
}

function card(session: HistorySession, actions: readonly ActivityAction[], hasCost: boolean): string {
  const { usage, startedBy, errors, agents } = session;
  const tools = tally(actions.map(({ tool }) => toolLabel(tool)))
    .slice(0, 6)
    .map(([tool, count]) => `${tool} ${count}`)
    .join(', ');
  const cost = usage.length ? [`- ${usage.map(({ model }) => model).join(', ')} · ${formatTokens(usage.reduce((sum, used) => sum + tokenTotal(used), 0))} tokens · ${costText(usage)}`] : [];
  const toolList = tools ? [`(${tools})`] : [];
  return [`- Started by ${startedBy}`, ...(hasCost ? cost : []), `- ${[[times(session.actions, 'action'), ...toolList].join(' '), times(errors, 'error'), ...(agents ? [times(agents, 'subagent')] : [])].join(' · ')}`].join('\n');
}

/** What the user asked first, as a quotation. */
const promptText = (prompt: string): string =>
  [
    '**First prompt**',
    '',
    ...prompt
      .trim()
      .split('\n')
      .map((line) => `> ${line}`.trimEnd()),
  ].join('\n');

/** A list under a title, each line made of its words; nothing when it is empty. */
function listText(title: string, lines: readonly (readonly string[])[]): string[] {
  return lines.length ? [[`**${title}**`, '', ...lines.map((words) => ['-', ...words.filter(Boolean)].join(' '))].join('\n')] : [];
}

function changesText(actions: readonly ActivityAction[], short: SessionParts['short']): string[] {
  const files = tally(actions.filter(({ tool, state }) => WRITES.has(tool) && state === 'ok').map(({ target }) => short(target)));
  const commands = actions.filter(({ tool }) => COMMANDS.has(tool));
  return [
    ...listText(
      'Files changed',
      files.map(([file, count]) => [code(file), ...(count > 1 ? [`(${count})`] : [])]),
    ),
    ...listText(
      'Commands',
      commands.map((action) => [hourOf(action.at), code(short(action.target)), ended(action)]),
    ),
  ];
}

const timelineText = (actions: readonly ActivityAction[], short: SessionParts['short']): string[] =>
  listText(
    'Timeline',
    actions.map((action) => [hourOf(action.at), toolLabel(action.tool), code(short(action.target)), ended(action), ...(action.agent ? ['· subagent'] : [])]),
  );

/** From when to when, with the day of the end when it is another one. */
const spanOf = ({ startedAt, endedAt }: HistorySession): string => (dayOf(startedAt) === dayOf(endedAt) ? `${hourOf(startedAt)}–${hourOf(endedAt)}` : `${hourOf(startedAt)} – ${dayOf(endedAt)} ${hourOf(endedAt)}`);

/** One session, under the heading of its day. */
export function sessionText(session: HistorySession, actions: readonly ActivityAction[], { has, hasCost, short }: SessionParts): string {
  const { cli, title, firstPrompt } = session;
  return [
    `### ${spanOf(session)} · ${cliLabel(cli)} · ${title.replace(/\s+/g, ' ').trim()}`,
    ...(has('sessions') ? [card(session, actions, hasCost)] : []),
    ...(has('prompts') && firstPrompt ? [promptText(firstPrompt)] : []),
    ...(has('changes') ? changesText(actions, short) : []),
    ...(has('timeline') ? timelineText(actions, short) : []),
  ].join('\n\n');
}
