// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// live-sessions.ts — the widgets of the sessions that have a terminal: the ones at work and the quiet ones among them, how
// full their context is, and what comes next for each. One that waits for the user is told by `waiting` alone.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { contextTokens } from '../../context-usage-text';
import type { ContextUsage } from '../../remote/dto';
import { NEXT_STEPS, nextStepOf, type NextStepKey } from '../../session-next-step';
import { spanShort } from '../../session-quiet-text';
import { CATALOG } from '../catalog';
import { SOURCE_LABELS, type SourceName } from '../sources';
import type { Doing, LaterSource, OpenSession, SessionPullsSource, SessionsSource, WaitingSource, WorkSign } from '../sources-sessions';
import type { Bar, Figure, Row, Tone, Trouble, WidgetView } from '../types';
import { fromSources, softSource } from '../view-state';
import { askersOf, isOfApp, openAsking } from '../what-waits';
import { agoText } from '../when';
import type { WidgetDef, WidgetInput } from '../widget';
import { countOf, nameOf } from './session-words';

const MINUTE_MS = 60_000;

/** Its CLI works, or a subagent of it, and it waits for nobody. */
const isAtWork = ({ asks, live: { busy, subagents, exited } }: OpenSession): boolean => !asks && !exited && (busy || !!subagents);

/** What the next step of one that does not wait for the user goes by. */
function doingNow(one: OpenSession): 'working' | 'awaiting' | 'idle' {
  if (isAtWork(one)) return 'working';
  return one.live.awaiting ? 'awaiting' : 'idle';
}

/** `npm test · 3m`: the time says how long a command has been running, or how long ago an action was. */
function doingText(doing: Doing, now: number): string {
  if (doing.kind === 'action') return [doing.text, agoText(doing.at, now)].filter(Boolean).join(' · ');
  const span = now - doing.since >= MINUTE_MS ? spanShort(now - doing.since) : '';
  return [doing.ofSubagent ? `subagent: ${doing.text}` : doing.text, span].filter(Boolean).join(' · ');
}

/** What it is doing, or what its CLI says of itself when that is not its name already. */
function signText(sign: WorkSign | undefined, name: string, now: number): string {
  if (sign?.doing) return doingText(sign.doing, now);
  const said = sign?.cliTitle ?? '';
  return said === name ? '' : said;
}

function workState({ live: { quiet, busy }, workingSince }: OpenSession, now: number): { state: string; tone: Tone } {
  if (quiet) return { state: `quiet for ${spanShort(now - quiet.since)}`, tone: 'warn' };
  const word = busy ? 'working' : 'subagent working';
  const isLong = workingSince !== undefined && now - workingSince >= MINUTE_MS;
  return { state: isLong ? `${word} ${spanShort(now - workingSince)}` : word, tone: 'busy' };
}

/** The one that began first comes first; one that does not say since when comes last. */
const byStart = (a: OpenSession, b: OpenSession): number => (a.workingSince ?? Infinity) - (b.workingSince ?? Infinity) || 0;

function workRow(one: OpenSession, sign: WorkSign | undefined, now: number): Row {
  const text = nameOf(one.title);
  const detail = signText(sign, text, now);
  const { sessionId } = one.session;
  return { key: sessionId, icon: one.live.quiet ? 'clock' : 'session', text, ...workState(one, now), ...(detail && { detail, lines: 1 }), open: { op: 'open-session', id: sessionId } };
}

/** That a source the widget can do without could not be read. */
function troubleIn({ sources }: WidgetInput, names: readonly SourceName[]): { trouble?: Trouble } {
  const failed = names.filter((name) => sources[name]?.state === 'error');
  const first = failed.at(0);
  if (!first) return {};
  return { trouble: { text: `Could not read ${SOURCE_LABELS[first]}`, act: { label: 'Retry', action: { op: 'read-again', sources: failed } } } };
}

/** The signs are read apart, and later: the rows do not wait for them, and are there without them when they cannot be read. */
function signsIn(input: WidgetInput): ReadonlyMap<string, WorkSign> {
  return new Map(softSource(input, 'signs')?.signs.map((sign) => [sign.sessionId, sign]));
}

function workingView({ sessions }: SessionsSource, input: WidgetInput): WidgetView {
  const atWork = sessions.filter(isAtWork).sort(byStart);
  if (!atWork.length) return { state: 'empty', text: 'Nothing is running' };
  const signs = signsIn(input);
  const rows = atWork.map((one) => workRow(one, signs.get(one.session.sessionId), input.now));
  return { state: 'ready', body: { kind: 'rows', rows }, count: countOf(rows.length, 'session'), ...troubleIn(input, ['signs']) };
}

const working: WidgetDef = {
  ...CATALOG.working,
  sources: ['sessions', 'signs'],
  shape: 'rows',
  view: (input) => fromSources(input, ['sessions'], ({ sessions }) => workingView(sessions, input)),
};

function quietView({ sessions }: SessionsSource, input: WidgetInput): WidgetView {
  const still = sessions.flatMap((one) => (isAtWork(one) && one.live.quiet ? { one, ...one.live.quiet } : [])).sort((a, b) => a.since - b.since);
  if (!still.length) return { state: 'empty', text: 'No quiet sessions' };
  const signs = signsIn(input);
  const rows = still.map(({ one, command }): Row => {
    const sign = signs.get(one.session.sessionId);
    const row = workRow(one, sign, input.now);
    // The app looks at the quiet ones once a minute: a command is not told once the Activity of the project is off.
    return command && sign?.doing !== null ? { ...row, detail: command, lines: 1 } : row;
  });
  return { state: 'ready', body: { kind: 'rows', rows }, count: countOf(rows.length, 'session'), ...troubleIn(input, ['signs']) };
}

const quiet: WidgetDef = {
  ...CATALOG.quiet,
  sources: ['sessions', 'signs'],
  shape: 'rows',
  view: (input) => fromSources(input, ['sessions'], ({ sessions }) => quietView(sessions, input)),
};

/** From these percents on a context is told in another colour. */
const LEVELS: readonly [from: number, tone: Tone][] = [
  [95, 'bad'],
  [80, 'warn'],
];

/** “72% · 144k”; only the tokens while the window of its model is not known, as no share is guessed. */
function contextBar({ session: { sessionId }, title }: OpenSession, { tokens, window }: ContextUsage): Bar {
  const bar = { key: sessionId, label: nameOf(title), open: { op: 'open-session', id: sessionId } as const };
  if (!window) return { ...bar, share: 0, text: contextTokens(tokens) };
  // As it is written: a colour never says more than the number.
  const percent = Math.min(100, Math.round((tokens / window) * 100));
  const tone = LEVELS.find(([from]) => percent >= from)?.[1];
  return { ...bar, share: percent / 100, text: `${percent}% · ${contextTokens(tokens)}`, ...(tone && { tone }) };
}

function contextView({ sessions }: SessionsSource): WidgetView {
  const open = sessions.filter(({ live, session: { type } }) => !live.exited && type !== 'terminal');
  if (!open.length) return { state: 'empty', text: 'No open sessions' };
  const bars = open
    .flatMap((one) => (one.live.context ? { bar: contextBar(one, one.live.context), tokens: one.live.context.tokens } : []))
    .sort((a, b) => b.bar.share - a.bar.share || b.tokens - a.tokens)
    .map(({ bar }) => bar);
  if (!bars.length) return { state: 'empty', text: 'No open session says how full its context is yet' };
  const left = open.length - bars.length;
  return {
    state: 'ready',
    body: { kind: 'bars', bars, as: 'list' },
    count: `${open.length} open`,
    ...(left && { note: `${countOf(left, 'session')} not read yet` }),
  };
}

const context: WidgetDef = {
  ...CATALOG.context,
  sources: ['sessions'],
  shape: 'bars',
  view: (input) => fromSources(input, ['sessions'], ({ sessions }) => contextView(sessions)),
};

const STEP_TONES: Partial<Record<NextStepKey, Tone>> = { attention: 'warn', working: 'busy', review: 'info', done: 'good' };

interface Counted {
  /** Every session of a step, and how many of them do not run. */
  all: number;
  closed: number;
}

/** The sessions that are counted apart: those that wait for the user, and those set aside until later. */
interface Apart {
  asking: ReadonlySet<string>;
  aside: ReadonlySet<string>;
}

/**
 * The open sessions, and the closed ones in review, by what comes next for them. The ones that wait for the user are those
 * of `waiting`. The ones set aside are left out, as the lists have them in a group of their own, unless they wait.
 */
function countSteps({ sessions }: SessionsSource, pulls: SessionPullsSource['bySession'], { asking, aside }: Apart): Record<NextStepKey, Counted> {
  const none = (): Counted => ({ all: 0, closed: 0 });
  const counts: Record<NextStepKey, Counted> = { attention: { ...none(), all: asking.size }, working: none(), awaiting: none(), review: none(), done: none(), idle: none() };
  const isApart = (id: string): boolean => asking.has(id) || aside.has(id);
  const open = sessions.filter(({ live, session }) => !live.exited && !isApart(session.sessionId));
  for (const one of open) counts[nextStepOf(doingNow(one), pulls[one.session.sessionId] ?? [])].all += 1;
  const running = new Set(open.map(({ session }) => session.sessionId));
  for (const [id, linked] of Object.entries(pulls)) {
    if (running.has(id) || isApart(id) || nextStepOf('stopped', linked) !== 'review') continue;
    counts.review.all += 1;
    counts.review.closed += 1;
  }
  return counts;
}

/** What the figures are made of besides the open sessions; null while it cannot be told. */
interface Beside {
  waiting: WaitingSource;
  pulls: SessionPullsSource | null;
  later: LaterSource | null;
  isOff: boolean;
}

/** The steps that only the pull requests of a session tell. */
const OF_PULLS: ReadonlySet<NextStepKey> = new Set(['review', 'done']);
/** Those that the sessions tell, whatever their pull requests. */
const TOLD_BY_ITSELF: ReadonlySet<NextStepKey> = new Set(['attention', 'working', 'awaiting']);

function stepFigure(key: NextStepKey, label: string, { all, closed }: Counted): Figure {
  const tone = all ? STEP_TONES[key] : undefined;
  return { key, label, value: String(all), ...(tone && { tone }), open: { op: 'open-sessions', step: key, ...(closed && { withClosed: true }) } };
}

function stepFigures(sessions: SessionsSource, { waiting, pulls, later, isOff }: Beside): Figure[] {
  // An app outside Axiboard is no session.
  const items = waiting.items.filter((item) => !isOfApp(item));
  const counts = countSteps(sessions, pulls?.bySession ?? {}, {
    asking: new Set(askersOf(items).map(({ sessionId }) => sessionId)),
    aside: new Set(later?.sessions.map(({ sessionId }) => sessionId)),
  });
  // Which sessions are idle is not known either without their pull requests.
  const isKnown = (key: NextStepKey): boolean => isOff || pulls !== null || TOLD_BY_ITSELF.has(key);
  return NEXT_STEPS.filter(([key]) => !isOff || !OF_PULLS.has(key)).map(([key, label]) => {
    if (!isKnown(key)) return { key, label, value: '–', hint: 'The pull requests of the sessions could not be read' };
    return { ...stepFigure(key, label, counts[key]), ...(key === 'attention' && openAsking(items)) };
  });
}

const isSettled = ({ sources }: WidgetInput, name: SourceName): boolean => sources[name] !== undefined;

const nextstep: WidgetDef = {
  ...CATALOG.nextstep,
  sources: ['sessions', 'waiting', 'sessionPulls', 'later'],
  shape: 'figures',
  view: (input) =>
    fromSources(input, ['sessions', 'waiting'], ({ sessions, waiting }) => {
      // A number that changes a moment later would have been a wrong one.
      if (!isSettled(input, 'sessionPulls') || !isSettled(input, 'later')) return { state: 'loading' };
      const beside = { waiting, pulls: softSource(input, 'sessionPulls'), later: softSource(input, 'later'), isOff: input.sources.sessionPulls?.state === 'off' };
      return { state: 'ready', body: { kind: 'figures', figures: stepFigures(sessions, beside) }, ...troubleIn(input, ['sessionPulls', 'later']) };
    }),
};

export { context, isAtWork, nextstep, quiet, working };
