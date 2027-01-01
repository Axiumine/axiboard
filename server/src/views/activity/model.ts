// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Activity view says of a period, of a session and of one action, in the words of the desktop and the phone.
import { STATE_WORDS, actionRow, progressText, progressShare, totalsOf, usageRow, weekRow, weekShares, whenOf, reviewRow, COST_NOTE, type ActivityPeriod } from '@axiboard/shared/activity-rows';
import { allSignals, formatSize, percent, shortTarget, signalText, times, toolLabel } from '@axiboard/shared/activity-text';
import type { ActivityAction, ActivityLargeOutput, ActivityOverview, ActivitySignal } from '@axiboard/shared/activity-types';
import { barText } from '../../ui/bar';
import { plainLines, plainText } from '../../ui/plain-text';
import type { Line } from '../../ui/styled-lines';

const SHOWN = 12;

const head = (text: string): Line[] => [{ text: '' }, { text, tone: 'accent', strong: true }];
const note = (text: string): Line => ({ text: `  ${text}`, tone: 'muted' });

/** The first of a list, and how many more there are. */
function shorter<T>(items: readonly T[], write: (item: T) => Line[]): Line[] {
  const lines = items.slice(0, SHOWN).flatMap(write);
  return items.length > SHOWN ? [...lines, note(`and ${items.length - SHOWN} more`)] : lines;
}

function progressLines(overview: ActivityOverview, width: number): Line[] {
  if (!overview.progress) return [];
  return [
    { text: progressText(overview.progress), tone: 'info' },
    { text: barText(progressShare(overview.progress), Math.min(40, width - 2)), tone: 'info' },
  ];
}

const totalLine = (overview: ActivityOverview): Line => ({
  text: `  ${totalsOf(overview)
    .map(({ label, value }) => `${label}: ${value}`)
    .join(' · ')}`,
});

function signalLines(overview: ActivityOverview): Line[] {
  if (!overview.settings.review) return [];
  const signals = allSignals(overview);
  const rows = shorter(signals, (signal: ActivitySignal) => {
    const { subject, detail } = signalText(signal);
    return [{ text: `  ${plainText(subject)}` }, note(`  ${detail}`)];
  });
  const reviews = overview.reviews.flatMap((review) => {
    const { title, detail } = reviewRow(review);
    return [{ text: `  ${title}: ${detail}` }, ...review.todos.map(({ done, text }) => note(`  ${done ? '✓' : '○'} ${text}`))];
  });
  return [...head('Signals'), ...(signals.length ? rows : [note('Nothing stands out yet.')]), note('Counted from the actions, with no model: what they show, not a verdict.'), ...(reviews.length ? [...head('Reviews of the harness'), ...reviews] : [])];
}

function costLines(overview: ActivityOverview, width: number): Line[] {
  if (!overview.settings.cost) return [];
  const models = shorter(overview.usage, (row) => {
    const { title, detail, cost } = usageRow(row);
    return [{ text: `  ${title}  ${cost}` }, note(`  ${detail}`)];
  });
  const shares = weekShares(overview.weeks);
  const size = Math.max(10, Math.min(40, width - 40));
  const weeks = overview.weeks.map((week, at): Line => {
    const { title, detail, cost } = weekRow(week);
    return { text: `  ${title.padEnd(16)} ${barText(shares[at], size)} ${cost} · ${detail}` };
  });
  return [...head('Tokens and cost'), ...(overview.usage.length ? models : [note('No tokens were read in this period.')]), ...weeks, note(COST_NOTE)];
}

function toolLine({ tool, count, errors, outputChars }: ActivityOverview['tools'][number]): Line {
  const facts = [errors ? `${times(errors, 'error')} (${percent(errors, count)})` : '', outputChars === undefined ? '' : `${formatSize(outputChars)} of output`].filter(Boolean).join(' · ');
  const named = [toolLabel(tool), facts && `(${facts})`].filter(Boolean).join('  ');
  const failing = errors > 0 && errors * 2 >= count;
  return { text: `  ${count.toLocaleString('en-US').padStart(7)}  ${named}`, tone: failing ? 'danger' : undefined };
}

function toolLines(overview: ActivityOverview): Line[] {
  const rows = shorter(overview.tools, (tool) => [toolLine(tool)]);
  return [...head('Tools used most'), ...(overview.tools.length ? rows : [note('No tool was used in this period.')])];
}

function commandLines(overview: ActivityOverview): Line[] {
  if (!overview.commands.length) return [];
  const rows = shorter(overview.commands, ({ target, count, errors, sessions }) => {
    const seen = [`${times(count, 'time')} in ${times(sessions, 'session')}`, errors ? `${errors} failed` : ''].filter(Boolean).join(', ');
    return [{ text: `  ${plainText(target)}` }, note(`  ${seen}`)];
  });
  return [...head('Commands that come back'), ...rows];
}

function largeLine({ outputChars, tool, target }: ActivityLargeOutput): Line {
  const size = outputChars === undefined ? '' : formatSize(outputChars);
  return { text: `  ${size.padStart(12)}  ${toolLabel(tool)}  ${plainText(shortTarget(target))}` };
}

function largestLines({ largest }: ActivityOverview): Line[] {
  if (!largest?.length) return [];
  return [...head('Largest outputs'), ...shorter(largest, (action) => [largeLine(action)]), note('Press l to list them, and to show one in its conversation.')];
}

/** The page of a period, from the totals to the largest outputs. */
export function overviewLines(overview: ActivityOverview, width: number): Line[] {
  // Titles, commands, tasks and names of tools are what sessions wrote: drawn as text.
  return plainLines([...progressLines(overview, width), ...head('Totals'), totalLine(overview), ...signalLines(overview), ...costLines(overview, width), ...toolLines(overview), ...commandLines(overview), ...largestLines(overview)]);
}

/** All that is kept of one action: never what the tool answered. */
export function detailLines(action: ActivityAction, session: string | undefined): Line[] {
  const row = actionRow(action);
  const agent = action.subagent;
  const facts: [string, string | undefined | null][] = [
    ['Tool', row.tool],
    ['Ended', `${row.glyph} ${STATE_WORDS[row.state]}`],
    ['When', whenOf(action.at) ? `${whenOf(action.at)} (${row.hour})` : action.at],
    ['Took', row.duration],
    ['Output', action.outputChars === undefined ? '' : formatSize(action.outputChars)],
    ['Session', session],
    ['Subagent', row.agent],
    ['Its task', agent?.task],
    ['Its model', agent?.model],
  ];
  const lines = facts.filter(([, value]) => value).map(([label, value]): Line => ({ text: `${label.padEnd(10)} ${value}`, tone: label === 'Ended' && row.state === 'error' ? 'danger' : undefined }));
  return plainLines([...lines, ...(action.target ? [...head('Aimed at'), { text: action.target }] : []), { text: '' }, note('What it was aimed at and how it ended: never what it answered.')]);
}

export const PERIOD_TEXT: Record<ActivityPeriod, string> = { '7': 'last 7 days', '30': 'last 30 days', all: 'all time' };
