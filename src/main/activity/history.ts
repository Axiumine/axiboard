// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Download the history" of a project: one Markdown file a person can read, with
// the sections and the days they chose. It is written from what the database
// keeps, never with what a tool answered, and a section whose use is turned off
// in the project is left out. The file comes a piece at a time (an async
// generator): a whole timeline is long, and the app goes on meanwhile.
import { setImmediate as nextTurn } from 'node:timers/promises';
import type { ActivityAction, ActivitySettings, HistoryRequest, HistorySection } from '../../../shared/src/activity-types';
import { HISTORY_SECTIONS, cliLabel, costText, formatCost, formatTokens, signalText, times, tokenTotal, toolLabel } from '../../../shared/src/activity-text';
import { code, shortener, table } from './history-markdown';
import { prdText, type PrdSources } from './history-prd';
import { sessionText, type HistorySession } from './history-sessions';
import { PRICES_READ } from './pricing';
import type { Range } from './queries';
import { rangeOf, type ActivityService } from './service';
import { dayOf } from './store';

export interface HistoryProject {
  id: string;
  name: string;
  /** Its own folder and the attached ones. */
  folders: readonly string[];
}

export interface HistoryDeps {
  service: ActivityService;
  prdOf: (project: HistoryProject) => Omit<PrdSources, 'project'>;
  /** Who started a session, in words, and what the user asked first. */
  originOf: (sessionId: string) => Pick<HistorySession, 'startedBy' | 'firstPrompt'>;
  appVersion: string;
  now: () => Date;
}

/** The parts that are told session by session. */
const BY_SESSION: readonly HistorySection[] = ['sessions', 'prompts', 'changes', 'timeline'];
const EVERY = 1_000_000;
const PAGE = 500;
const TOOLS = 12;

/** What of the request the project shows. */
export function allowedSections(sections: readonly HistorySection[], settings: ActivitySettings): Set<HistorySection> {
  const allowed = HISTORY_SECTIONS.filter(({ id, use }) => id === 'prd' || id === 'legend' || (settings.index && (use === null || settings[use])));
  return new Set(allowed.map(({ id }) => id).filter((id) => sections.includes(id)));
}

function headerText(project: HistoryProject, { since, until }: HistoryRequest, { appVersion, now }: HistoryDeps): string {
  const last = until ? dayOf(new Date(Date.parse(until) - 1).toISOString()) : dayOf(now().toISOString());
  const first = since ? `from ${dayOf(since)}` : 'from the start';
  return [
    `# History of ${project.name}`,
    `Written on ${dayOf(now().toISOString())} by Axiboard ${appVersion} · ${first} to ${last}`,
    ['Folders:', ...project.folders.map((folder) => `- ${code(folder)}`)].join('\n'),
    '> This file holds commands, paths and prompts of the project. The secrets Axiboard knows how to recognise are masked; read it before you share it.',
  ].join('\n\n');
}

/** For each CLI and each model, what was done and what it would cost. */
function summaryText({ service }: HistoryDeps, sessions: readonly HistorySession[], { range, hasCost }: { range: Range; hasCost: boolean }): string {
  const { sessions: count, actions, errors, agents } = service.queries.totals(range);
  const clis = [...new Set(sessions.map(({ cli }) => cli))].map((cli) => {
    const own = sessions.filter((session) => session.cli === cli);
    const sum = (of: (session: HistorySession) => number): number => own.reduce((total, session) => total + of(session), 0);
    const usage = own.flatMap((session) => session.usage);
    return [cliLabel(cli), String(own.length), String(sum((session) => session.actions)), String(sum((session) => session.errors)), ...(hasCost ? [formatTokens(usage.reduce((total, used) => total + tokenTotal(used), 0)), costText(usage)] : [])];
  });
  const models = hasCost ? service.queries.usage(range).map((used) => [used.model, String(used.responses), formatTokens(used.input + used.cacheWrite), formatTokens(used.cacheRead), formatTokens(used.output), formatCost(used.costUsd)]) : [];
  const tools = service.queries
    .tools(range)
    .slice(0, TOOLS)
    .map(({ tool, count: calls, errors: failed }) => [toolLabel(tool), String(calls), String(failed)]);
  return [
    '## Summary',
    `${times(count, 'session')}, ${times(actions, 'action')}, ${times(errors, 'error')}, ${times(agents, 'subagent')}.`,
    ...(clis.length ? [table(['CLI', 'Sessions', 'Actions', 'Errors', ...(hasCost ? ['Tokens', 'Cost on the API'] : [])], clis)] : []),
    ...(models.length ? [table(['Model', 'Answers', 'Input', 'From the cache', 'Output', 'Cost on the API'], models)] : []),
    ...(tools.length ? [table(['Tool', 'Calls', 'Errors'], tools)] : []),
  ].join('\n\n');
}

function signalsText({ service }: HistoryDeps, range: Range, short: (text: string) => string): string {
  const lines = service.signals(range).map((signal) => {
    const { subject, detail } = signalText(signal);
    return `- ${code(short(subject))}: ${detail}`;
  });
  return ['## Signals', lines.length ? lines.join('\n') : 'Nothing that comes back often enough to be told.'].join('\n\n');
}

function reviewsText({ service }: HistoryDeps, projectId: string): string {
  const reviews = service.reviews(projectId).map(({ at, sessions, todos }) => [`### ${dayOf(at)} · ${times(sessions, 'session')} read`, todos.length ? todos.map(({ text, done }) => `- [${done ? 'x' : ' '}] ${text}`).join('\n') : 'No proposal.'].join('\n\n'));
  return ['## Reviews of the harness', ...(reviews.length ? reviews : ['None yet.'])].join('\n\n');
}

const legendText = (): string =>
  [
    '## Legend',
    [
      '- ✓ ended well · ✗ failed · ⊘ refused or stopped by you · … no answer yet.',
      '- A duration goes from the call to its answer: the wait for your permission is in it.',
      `- Costs are what the tokens would cost on the API, at the prices read on ${PRICES_READ}; they are not what a plan costs. OpenCode's are the ones it gives. "And more" means that a model has no known price.`,
      '- Days and hours are those of this computer.',
      '- What the tools answered is not here: Axiboard does not keep it.',
      '- Sessions whose transcript was deleted before Axiboard could read it are missing.',
    ].join('\n'),
  ].join('\n\n');

/** Every action of a session, in its order. */
function actionsOf({ service }: HistoryDeps, sessionId: string, { since, until }: HistoryRequest): ActivityAction[] {
  const actions: ActivityAction[] = [];
  for (let more = true; more;) {
    const last = actions.at(-1);
    const page = service.queries.search([sessionId], {
      sessionId,
      limit: PAGE,
      ...(since && { since }),
      ...(until && { until }),
      ...(last && { after: last.id }),
    });
    actions.push(...page.actions);
    more = page.more;
  }
  return actions;
}

interface Telling {
  wanted: ReadonlySet<HistorySection>;
  hasCost: boolean;
  short: (text: string) => string;
}

/** The sessions, each under its day. */
async function* sessionsText(deps: HistoryDeps, sessions: readonly HistorySession[], { request, wanted, hasCost, short }: Telling & { request: HistoryRequest }): AsyncGenerator<string> {
  let day = '';
  for (const session of sessions) {
    await nextTurn();
    const its = dayOf(session.startedAt);
    if (its !== day) yield `## ${its}`;
    day = its;
    yield sessionText(session, actionsOf(deps, session.sessionId, request), { has: (section) => wanted.has(section), hasCost, short });
  }
}

/** The history of a project, a section or a session at a time. */
async function* partsOf(deps: HistoryDeps, project: HistoryProject, request: HistoryRequest): AsyncGenerator<string> {
  const { service } = deps;
  const settings = service.settings(project.id);
  const telling: Telling = { wanted: allowedSections(request.sections, settings), hasCost: settings.cost, short: shortener(project.folders) };
  const { wanted, hasCost, short } = telling;
  const known = service.sessionsOf(project.id);
  const range = rangeOf(
    known.map(({ sessionId }) => sessionId),
    request,
  );
  const sessions = service
    .sessionRows(known, range, { limit: EVERY, hasCost })
    .map((row): HistorySession => ({ ...row, ...deps.originOf(row.sessionId) }))
    .sort((a, b) => (a.startedAt < b.startedAt ? -1 : 1));

  yield headerText(project, request, deps);
  if (wanted.has('prd')) yield prdText({ project: project.name, ...deps.prdOf(project) });
  if (wanted.has('summary')) yield summaryText(deps, sessions, { range, hasCost });
  if (wanted.has('signals')) yield signalsText(deps, range, short);
  if (wanted.has('reviews')) yield reviewsText(deps, project.id);
  if (BY_SESSION.some((section) => wanted.has(section))) yield* sessionsText(deps, sessions, { ...telling, request });
  if (wanted.has('legend')) yield legendText();
}

/** The file, as it is written. */
export async function* historyText(deps: HistoryDeps, project: HistoryProject, request: HistoryRequest): AsyncGenerator<string> {
  for await (const part of partsOf(deps, project, request)) yield `${part}\n\n`;
}
