// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { ACTIVITY_USES, REVIEW_QUESTION, UNTYPED_NAME, cliLabel, costText, formatCost, formatDuration, formatTokens, shortTarget, times, tokenTotal, toolLabel, weekCost } from './activity-text';
import type { ActionState, ActivityAction, ActivityOverview, ActivityProgress, ActivitySearch, ActivitySession, ActivitySettings, ActivityUsage, ActivityUse, ActivityWeek } from './activity-types';

// What the Activity tab shows of a project and how it words it. The labels, the units and the signals' sentences are the desktop's
// (shared/activity-text.ts), so the phone says what the desktop says; this is what only the phone decides: the periods, the views, the
// order of the rows, the glyph of each ending, and what a tap asks of the computer.

type ActivityPeriod = '7' | '30' | 'all';
type ActivityView = 'overview' | 'sessions' | 'search';

const PERIODS: readonly { key: ActivityPeriod; label: string }[] = [
  { key: '7', label: '7 days' },
  { key: '30', label: '30 days' },
  { key: 'all', label: 'All' },
];

const ACTIVITY_VIEWS: readonly { key: ActivityView; label: string }[] = [
  { key: 'overview', label: 'Overview' },
  { key: 'sessions', label: 'Sessions' },
  { key: 'search', label: 'Search' },
];

const DEFAULT_PERIOD: ActivityPeriod = '30';

const DAY_MS = 86_400_000;

const parsePeriod = (value: unknown): ActivityPeriod => PERIODS.find(({ key }) => key === value)?.key ?? DEFAULT_PERIOD;
const parseActivityView = (value: unknown): ActivityView => ACTIVITY_VIEWS.find(({ key }) => key === value)?.key ?? 'overview';

/** From when a period counts, as the ISO time the computer takes; nothing for All. */
function sinceOf(period: ActivityPeriod, now: number): string | undefined {
  return period === 'all' ? undefined : new Date(now - Number(period) * DAY_MS).toISOString();
}

/** The parameters of get-activity for a period. */
const activityParams = (projectId: string, period: ActivityPeriod, now: number): [string, { since?: string }] => {
  const since = sinceOf(period, now);
  return [projectId, since ? { since } : {}];
};

/** The tab is there unless the project is known to have turned off the index or the tab (what is not read yet is not known to be off). */
const activityShown = (settings: Pick<ActivitySettings, 'index' | 'view'> | undefined): boolean => !settings || (settings.index && settings.view);

/** Why the tab has nothing to show, when the project turned it off. */
function offText(settings: Pick<ActivitySettings, 'index' | 'view'>): string | null {
  if (!settings.index) return "The index of the actions is turned off for this project. Turn it on in the project's Settings to read what the agents did.";
  if (!settings.view) return "The Activity tab is turned off for this project. Turn it on in the project's Settings.";
  return null;
}

/** The line under the totals while the past is still being read. */
const progressText = ({ done, total }: ActivityProgress): string => `Reading past sessions: ${done.toLocaleString('en-US')} of ${total.toLocaleString('en-US')} transcripts`;

/** How far the reading is, 0 to 1, for the bar. */
const progressShare = ({ done, total }: ActivityProgress): number => (total > 0 ? Math.min(1, Math.max(0, done / total)) : 0);

const COST_NOTE = 'This is what the tokens would cost at the prices of the API, not what your plan costs: a measure to compare with.';

type Stat = { label: string; value: string };

/** The totals of the period: what the agents did, and, when the project shows costs, what it used. */
function totalsOf({ totals, usage, settings }: Pick<ActivityOverview, 'totals' | 'usage' | 'settings'>): Stat[] {
  const stats: Stat[] = [
    { label: 'Sessions', value: totals.sessions.toLocaleString('en-US') },
    { label: 'Actions', value: totals.actions.toLocaleString('en-US') },
    { label: 'Errors', value: totals.errors.toLocaleString('en-US') },
    { label: 'Subagents', value: totals.agents.toLocaleString('en-US') },
  ];
  if (settings.cost) {
    stats.push({ label: 'Tokens', value: formatTokens(usage.reduce((sum, row) => sum + tokenTotal(row), 0)) }, { label: 'API cost', value: costText(usage) });
  }
  return stats;
}

/** A model's row: its tokens (all kinds), what they would cost, and how many answers. */
function usageRow(row: ActivityUsage): { key: string; title: string; detail: string; cost: string } {
  const tokens = `${formatTokens(tokenTotal(row))} tokens: ${formatTokens(row.input)} in, ${formatTokens(row.output)} out, ${formatTokens(row.cacheRead)} cache read, ${formatTokens(row.cacheWrite)} cache write`;
  return { key: row.model, title: row.model || 'Unknown model', detail: `${tokens} · ${times(row.responses, 'answer')}`, cost: formatCost(row.costUsd) };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** `Week of 2 Mar` for the Monday the computer sends (YYYY-MM-DD); the text as it came when it is not one. */
function weekLabel(week: string): string {
  const parts = week.split('-').map(Number);
  const [year, , day] = parts;
  const name = MONTHS[(parts.at(1) ?? 0) - 1];
  return year && day && name ? `Week of ${day} ${name}` : week;
}

function weekRow(week: ActivityWeek): { key: string; title: string; detail: string; cost: string } {
  return { key: week.week, title: weekLabel(week.week), detail: `${formatTokens(tokenTotal(week))} tokens`, cost: weekCost(week) };
}

/** The share of the dearest week, 0 to 1, for a week's bar; of the busiest one, while no price is known. */
function weekShares(weeks: readonly ActivityWeek[]): number[] {
  const byCost = weeks.some(({ costUsd }) => costUsd > 0);
  const sizes = weeks.map((week) => (byCost ? week.costUsd : tokenTotal(week)));
  const top = Math.max(0, ...sizes);
  return sizes.map((size) => (top > 0 ? size / top : 0));
}

/** How an action ended, as the desktop's timeline marks it. */
const STATE_GLYPHS: Record<ActionState, string> = { ok: '✓', error: '✗', stopped: '⊘', open: '…' };
const STATE_WORDS: Record<ActionState, string> = { ok: 'done', error: 'failed', stopped: 'stopped', open: 'no result yet' };

const two = (value: number): string => String(value).padStart(2, '0');

/** The hour of an ISO time, as the phone's clock says it (HH:MM:SS: two calls of a second apart are told apart). */
function hourOf(iso: string): string {
  const at = new Date(iso);
  return Number.isNaN(at.getTime()) ? '' : `${two(at.getHours())}:${two(at.getMinutes())}:${two(at.getSeconds())}`;
}

/** The day of an ISO time: `Mon 2 Mar`. */
function dayOf(iso: string): string {
  const at = new Date(iso);
  return Number.isNaN(at.getTime()) ? '' : `${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][at.getDay()]} ${at.getDate()} ${MONTHS[at.getMonth()]}`;
}

/** The day and the hour (no seconds): when a session started. */
function whenOf(iso: string): string {
  const at = new Date(iso);
  return Number.isNaN(at.getTime()) ? '' : `${dayOf(iso)}, ${two(at.getHours())}:${two(at.getMinutes())}`;
}

type ActionRow = { key: string; hour: string; day: string; glyph: string; state: ActionState; tool: string; target: string; duration: string; agent: string | null; label: string };

/** All that a row of an action says, for a screen reader. */
function actionLabel({ at, target, state }: ActivityAction, { tool, duration, by }: { tool: string; duration: string; by: string }): string {
  const aimed = target ? ' ' + target : '';
  const took = duration ? ', ' + duration : '';
  return `${hourOf(at)} ${tool}${aimed}, ${STATE_WORDS[state]}${took}${by}`;
}

/**
 * An action as a row: when, what, aimed at what, how it ended and how long it took; the subagent that did it, marked by its type,
 * or by its id when the type is not known (as from a computer that does not send types).
 */
function actionRow(action: ActivityAction): ActionRow {
  const tool = toolLabel(action.tool);
  const duration = action.durationMs === null ? '' : formatDuration(action.durationMs);
  const type = action.subagent?.type;
  const by = action.agent ? `, by ${UNTYPED_NAME} ${type ?? action.agent}` : '';
  return {
    key: String(action.id),
    hour: hourOf(action.at),
    day: dayOf(action.at),
    glyph: STATE_GLYPHS[action.state],
    state: action.state,
    tool,
    target: shortTarget(action.target),
    duration,
    agent: action.agent ? (type ?? `${UNTYPED_NAME} ${action.agent}`) : null,
    label: actionLabel(action, { tool, duration, by }),
  };
}

/** What a list of pages holds, with an action that came in two pages kept once. */
function actionsOf(pages: readonly { actions: ActivityAction[] }[] | undefined): ActivityAction[] {
  const seen = new Set<number>();
  return (pages ?? []).flatMap(({ actions }) => actions).filter(({ id }) => !seen.has(id) && !!seen.add(id));
}

/** Where the page after this one starts: the last action of the page before (the computer's `after`), nothing when there is no more. */
function nextAfter(page: { actions: ActivityAction[]; more: boolean }): number | undefined {
  return page.more ? page.actions.at(-1)?.id : undefined;
}

const PAGE_SIZE = 50;

/** Nothing for everyone: a computer that cannot search by agent refuses the field, and offers no filter to pick one from. */
const agentAsked = (agent: string | undefined): Pick<ActivitySearch, 'agentType'> => (agent ? { agentType: agent } : {});

/** A session's timeline from its first action; only the ones that failed, or those of one agent, when asked. */
function timelineSearch(sessionId: string, errorsOnly: boolean, after?: number, agent?: string): ActivitySearch {
  return { sessionId, limit: PAGE_SIZE, ...(errorsOnly ? { state: 'error' as const } : {}), ...agentAsked(agent), ...(after === undefined ? {} : { after }) };
}

type PickedSignal = NonNullable<ActivitySearch['signal']>;

/** A search in the actions, the newest first: the words (blank ones are none), a tool, only the errors, those of an agent or of a signal, in the period. */
function actionSearch({ text, errorsOnly, agent, signal, since, after, tool }: { text: string; errorsOnly: boolean; agent?: string; signal?: PickedSignal | null; since?: string; after?: number; tool?: string }): ActivitySearch {
  const words = text.trim();
  return {
    limit: PAGE_SIZE,
    ...(words ? { text: words.slice(0, 200) } : {}),
    ...(tool ? { tool } : {}),
    ...(errorsOnly ? { state: 'error' as const } : {}),
    ...agentAsked(agent),
    ...(signal ? { signal } : {}),
    ...(since ? { since } : {}),
    ...(after === undefined ? {} : { after }),
  };
}

/** A session's row: its title, and under it the day, the CLI, what it did and, when the project shows it, what it cost. */
function sessionRow(session: ActivitySession, hasCost: boolean): { key: string; title: string; detail: string; cost: string | null } {
  const facts = [whenOf(session.startedAt), cliLabel(session.cli), times(session.actions, 'action')];
  if (session.errors) facts.push(times(session.errors, 'error'));
  if (session.agents) facts.push(times(session.agents, 'subagent'));
  return { key: session.sessionId, title: session.title || 'Session', detail: facts.filter(Boolean).join(' · '), cost: hasCost ? costText(session.usage) : null };
}

/** The switches the computer has, as the desktop lists them; the one for the memory updates only when its buttons can be had here (`memory`). All but the index are off while the index is off. */
function settingRows(settings: ActivitySettings, memory = false): { use: ActivityUse; label: string; hint: string; on: boolean; disabled: boolean }[] {
  return ACTIVITY_USES.filter(({ use }) => (use !== 'memory' || memory) && use in settings).map(({ use, label, hint }) => ({ use, label, hint, on: settings[use] === true, disabled: use !== 'index' && !settings.index }));
}

/** Turning the index off deletes what is kept: it asks first. */
const needsConfirm = (use: ActivityUse, on: boolean): boolean => use === 'index' && !on;

const INDEX_OFF_CONFIRM = {
  title: 'Turn off the index?',
  message: 'What is kept of the actions, tokens and costs of this project is deleted from the computer. Turning it on again reads the transcripts again.',
  confirm: 'Turn off and delete',
};

const REVIEW_CONFIRM = { ...REVIEW_QUESTION, confirm: 'Start the review' };

/** One more line for a review: when it was done and what it proposed. */
function reviewRow(review: { at: string; sessions: number; todos: { done: boolean }[] }): { title: string; detail: string } {
  const open = review.todos.filter(({ done }) => !done).length;
  const openPart = open === review.todos.length ? '' : ', ' + String(open) + ' open';
  const proposed = review.todos.length ? `${times(review.todos.length, 'todo')} proposed${openPart}` : 'no todo proposed';
  return { title: whenOf(review.at), detail: `${times(review.sessions, 'session')} read · ${proposed}` };
}

export type { ActivityPeriod, ActivityView, Stat, ActionRow, PickedSignal };
export {
  PERIODS,
  ACTIVITY_VIEWS,
  DEFAULT_PERIOD,
  parsePeriod,
  parseActivityView,
  sinceOf,
  activityParams,
  activityShown,
  offText,
  progressText,
  progressShare,
  COST_NOTE,
  totalsOf,
  usageRow,
  weekLabel,
  weekRow,
  weekShares,
  STATE_GLYPHS,
  STATE_WORDS,
  hourOf,
  dayOf,
  whenOf,
  actionRow,
  actionsOf,
  nextAfter,
  PAGE_SIZE,
  timelineSearch,
  actionSearch,
  sessionRow,
  settingRows,
  needsConfirm,
  INDEX_OFF_CONFIRM,
  REVIEW_CONFIRM,
  reviewRow,
};
