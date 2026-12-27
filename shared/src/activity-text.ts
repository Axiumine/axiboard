// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The words and the numbers of the activity: how the Activity tab, the settings,
// the phone and the history that can be downloaded name things and write times,
// tokens and costs, so that they say the same everywhere.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import type { ActivitySettings, ActivityAgentCount, ActivityOverview, ActivitySignal, ActivityTokens, ActivityUsage, ActivityUse, ActivityWeek, HistorySection } from './activity-types';

/** What a project can switch, in the order the settings show it. */
const ACTIVITY_USES: readonly { use: ActivityUse; label: string; hint: string }[] = [
  { use: 'index', label: 'Index of the actions', hint: 'What the agents did, read from their transcripts: the tool, its target, how it ended. Never what it answered. Turning it off deletes what is kept of this project.' },
  { use: 'cost', label: 'Tokens and cost', hint: 'For each session and model, at the prices of the API: a measure to compare with, not what your plan costs.' },
  { use: 'output', label: 'Tool output size', hint: 'How many characters each tool gave back, never the text: the output of each tool, the largest ones and their signal. Turning it off deletes the sizes kept.' },
  { use: 'view', label: 'Activity tab', hint: 'The tab with the actions, the timeline of each session and the totals.' },
  { use: 'review', label: 'Review of the harness', hint: 'The signals, counted without a model, and the button that starts a session to propose improvements as todos.' },
  { use: 'memory', label: 'Project memory updates', hint: 'Buttons in the Activity tab: one starts a session that updates and tidies memory.md, on your plan, and one restores the copy made before.' },
];

/** What the history can hold, in the order it is written; `use` is what must be on for it, beside the index. */
const HISTORY_SECTIONS: readonly { id: HistorySection; label: string; hint: string; use: ActivityUse | null }[] = [
  { id: 'prd', label: 'PRD', hint: 'Product requirements: the brief, the plan, the specs of the factory and the open todos, as they are now', use: null },
  { id: 'summary', label: 'Summary', hint: 'Sessions, actions, errors, tokens and cost by CLI and model, the tools used most', use: null },
  { id: 'signals', label: 'Signals', hint: 'Commands that come back, tools that fail, scripts thrown away', use: 'review' },
  { id: 'reviews', label: 'Reviews of the harness', hint: 'When they were done, the todos they proposed and where those are', use: 'review' },
  { id: 'sessions', label: 'Sessions, day by day', hint: 'When, which CLI, who started it, models, tokens, actions, errors', use: null },
  { id: 'prompts', label: 'First prompt of each session', hint: 'What you asked, in your words', use: null },
  { id: 'changes', label: 'Files changed and commands', hint: 'For each session, with how they ended and how long they took', use: null },
  { id: 'timeline', label: 'Whole timeline', hint: 'Every action of each session: a long file in a big project', use: null },
  { id: 'legend', label: 'Legend', hint: 'How times and costs are counted, and what is not there', use: null },
];

/** The sections that need nothing read from the transcripts: the brief and the legend. */
const WITHOUT_INDEX: readonly HistorySection[] = ['prd', 'legend'];

/** Why a section of the history cannot be had, or null when it can. Without the settings read yet, everything is on. */
function historyUnavailable(id: HistorySection, settings: ActivitySettings | null): string | null {
  const section = HISTORY_SECTIONS.find((one) => one.id === id);
  if (!settings || WITHOUT_INDEX.includes(id)) return null;
  if (!settings.index) return 'Needs the index of the actions, which is off.';
  if (section?.use && !settings[section.use]) return `Needs "${ACTIVITY_USES.find((one) => one.use === section.use)?.label}", which is off.`;
  return null;
}

/** The prompt of a scheduled task that is a review of the harness: what the session is told to do is written when it starts. */
const REVIEW_PROMPT = '/review-sessions';

/** What is asked before a review starts from a place that does not say what it does. */
const REVIEW_QUESTION = {
  title: 'Review the sessions?',
  message: 'This starts a session in the project that reads what the last sessions did and proposes, as todos, what would make the next ones work better. It changes no file.',
};

const CLI_LABELS: Partial<Record<string, string>> = { claude: 'Claude Code', codex: 'Codex', opencode: 'OpenCode' };
const cliLabel = (cli: string): string => CLI_LABELS[cli] ?? cli;

/** A tool of an MCP server as `server: tool`, without the plugin the server came with; any other by its name. */
function toolLabel(tool: string): string {
  const [prefix, server, ...name] = tool.split('__');
  return prefix === 'mcp' && server && name.length ? `${server.replace(/^plugin_[^_]+_/, '')}: ${name.join('__')}` : tool;
}

/** Two units at most, the second left out when it is nothing: `1 min 12 s`, `2 h`. */
function twoUnits(value: number, each: number, names: [string, string]): string {
  const rest = value % each;
  const whole = `${Math.floor(value / each)} ${names[0]}`;
  return rest ? `${whole} ${rest} ${names[1]}` : whole;
}

function formatDuration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)} ms`;
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds} s`;
  return seconds < 3600 ? twoUnits(seconds, 60, ['min', 's']) : twoUnits(Math.round(seconds / 60), 60, ['h', 'min']);
}

const UNITS: readonly [number, string][] = [
  [1e9, 'G'],
  [1e6, 'M'],
  [1e3, 'k'],
];

function formatTokens(count: number): string {
  const unit = UNITS.find(([size]) => count >= size);
  if (!unit) return String(count);
  const value = count / unit[0];
  return `${value >= 100 ? Math.round(value) : Math.round(value * 10) / 10} ${unit[1]}`;
}

function formatCost(usd: number | null): string {
  if (usd === null) return 'not known';
  if (usd > 0 && usd < 0.01) return '< $0.01';
  return `$${usd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

const tokenTotal = ({ input, output, cacheRead, cacheWrite }: ActivityTokens): number => input + output + cacheRead + cacheWrite;

/** What several models cost together; `isPartial` when the price of one of them is not known. */
function costTotal(usage: readonly ActivityUsage[]): { usd: number | null; isPartial: boolean } {
  const known = usage.flatMap(({ costUsd }) => (costUsd === null ? [] : [costUsd]));
  return { usd: known.length ? known.reduce((sum, cost) => sum + cost, 0) : null, isPartial: known.length > 0 && known.length < usage.length };
}

function costText(usage: readonly ActivityUsage[]): string {
  const { usd, isPartial } = costTotal(usage);
  return isPartial ? `${formatCost(usd)} and more` : formatCost(usd);
}

/** What a week cost; more than what is written when a model of it has no known price. */
function weekCost({ costUsd, unpriced }: Pick<ActivityWeek, 'costUsd' | 'unpriced'>): string {
  if (!unpriced) return formatCost(costUsd);
  return costUsd > 0 ? `${formatCost(costUsd)} and more` : formatCost(null);
}

const times = (count: number, one: string): string => `${count.toLocaleString('en-US')} ${one}${count === 1 ? '' : 's'}`;

/** The size of answers, in characters. */
const formatSize = (chars: number): string => `${formatTokens(chars)} chars`;

/** The signals of an overview, those of large answers last; a computer of before sends none of these. */
const allSignals = ({ signals, outputSignals = [] }: Pick<ActivityOverview, 'signals' | 'outputSignals'>): ActivitySignal[] => [...signals, ...outputSignals];

/** A share in a hundred; one that is there and rounds to nothing is less than 1%. */
function percent(part: number, whole: number): string {
  if (!whole) return '0%';
  const share = Math.round((part / whole) * 100);
  return share === 0 && part > 0 ? '<1%' : `${share}%`;
}

/** What an action was aimed at, for a line that has no room: a command without the folder it goes into first. */
const shortTarget = (target: string): string => target.replace(/^cd [^;&|]+(?:&&|;)\s*(?=\S)/, '');

/** What a signal is about. */
function signalName({ kind, subject }: Pick<ActivitySignal, 'kind' | 'subject'>): string {
  if (kind === 'throwaway-script') return `Scripts in ${subject}, written in the command`;
  return kind === 'retried' || kind === 'failing-tool' || kind === 'large-output' ? toolLabel(subject) : subject;
}

/** A search's `agentType` for what the session did itself, and for the subagents whose type is not known. No type starts with `:`. */
const MAIN_AGENT = ':main';
const UNTYPED_AGENT = ':other';
/** What a subagent with no known type is called. */
const UNTYPED_NAME = 'subagent';

/** The subagents of one type as a choice of the filter: their name, their actions and how many of them failed. */
function agentLabel({ type, count, errors }: ActivityAgentCount): string {
  const counted = [count, ...(errors > 0 ? [times(errors, 'error')] : [])].join(', ');
  return `${type ?? UNTYPED_NAME} (${counted})`;
}

/**
 * Whose actions a list can show, as `agentType` asks for them ('' for everyone): there is nothing to choose while no subagent did
 * anything. The choice that is on stays to be taken off, also when the period has no action of it left.
 */
function agentChoices(agents: readonly ActivityAgentCount[], value: string): { id: string; label: string }[] {
  if (agents.length === 0 && value === '') return [];
  const choices = [{ id: '', label: 'All' }, { id: MAIN_AGENT, label: 'Main agent' }, ...agents.map((one) => ({ id: one.type ?? UNTYPED_AGENT, label: agentLabel(one) }))];
  if (!choices.some(({ id }) => id === value)) choices.push({ id: value, label: `${value === UNTYPED_AGENT ? UNTYPED_NAME : value} (0)` });
  return choices;
}

/** A signal in a line: what it is about, and what was seen. */
function signalText(signal: ActivitySignal): { subject: string; detail: string } {
  const { kind, count, sessions, errors } = signal;
  const subject = signalName(signal);
  const seen = `${times(count, 'time')} in ${times(sessions, 'session')}`;
  switch (kind) {
    case 'repeated-command':
      return { subject, detail: `run ${seen}: a script or a tool could do it` };
    case 'throwaway-script':
      return { subject, detail: `${seen}: what comes back could be kept as a tool` };
    case 'retried':
      return { subject, detail: `failed and was tried again ${seen}` };
    case 'failing-tool':
      return { subject, detail: `fails ${percent(errors, count)} of the time: ${errors} of ${times(count, 'call')} in ${times(sessions, 'session')}` };
    case 'large-output':
      return { subject, detail: `gave back a very long output ${seen}: ask for less, or cut it` };
    case 'reread-file':
      return { subject, detail: `read ${seen}: what is looked for there could be in the brief` };
  }
}

/** Why "Restore memory.md" has nothing to do. */
const SAME_AS_COPIES = 'memory.md is the same as its copies: there is nothing to restore.';

/** What the user is asked before a copy (of `copied` lines, made at `when`) takes the place of memory.md (of `lines` lines, null when it is not there). */
function restoreMemoryText(lines: number | null, copied: number, when: string): string {
  const which = `the copy of ${when} (${times(copied, 'line')})`;
  if (lines === null) return `memory.md is not there. Bring back ${which}?`;
  return `Replace memory.md (${times(lines, 'line')}) with ${which}? Everything written since then, by the update session, other sessions or you, is taken out. The current file is kept in .axiboard-backup. Stop the update session first if it is still working.`;
}

export {
  ACTIVITY_USES,
  HISTORY_SECTIONS,
  MAIN_AGENT,
  REVIEW_PROMPT,
  REVIEW_QUESTION,
  SAME_AS_COPIES,
  UNTYPED_AGENT,
  UNTYPED_NAME,
  agentChoices,
  allSignals,
  cliLabel,
  costText,
  costTotal,
  formatCost,
  formatDuration,
  formatSize,
  formatTokens,
  historyUnavailable,
  percent,
  restoreMemoryText,
  shortTarget,
  signalName,
  signalText,
  times,
  tokenTotal,
  toolLabel,
  weekCost,
};
