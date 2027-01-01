// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// kpi.ts — the key numbers of a project in one row. Each comes from a source of its own: one that cannot be read is a dash
// with why, and the others stay.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { active } from '../../plan-entries';
import { CATALOG } from '../catalog';
import { costFigures } from '../cost';
import { listed, type Gaps } from '../gaps';
import { NEEDS_SOURCES, readNeeds, type Need } from '../needs';
import { itemsOf, totalOf, troubleOf } from '../repo-parts';
import { SOURCE_LABELS, type PullsSource, type SourceAnswer, type SourceData, type SourceName } from '../sources';
import type { Action, Figure, ReadyView, Trouble, WidgetView } from '../types';
import { clockText } from '../when';
import type { WidgetDef, WidgetInput } from '../widget';
import { checksSign } from './forge';
import { isAtWork } from './live-sessions';

/** What a figure says; which one it is and its word are given where it is asked for, and here its word for one alone. */
type Said = Pick<Figure, 'value' | 'tone' | 'hint' | 'open'> & { label?: string };

const UNKNOWN = '–';
/** Not asked for yet, or not answered yet. */
const READING: Said = { value: '…', hint: 'Still being read' };

const written = (count: number, isLeast = false): string => `${count.toLocaleString('en-US')}${isLeast ? '+' : ''}`;
/** What is known of a number that something is missing from: none of what was read is not none at all. */
const atLeast = (count: number): string => (count ? written(count, true) : UNKNOWN);
/** The word for one, where the number is exactly that: “1+” is more than one. */
const oneOf = (value: string, label: string): Pick<Said, 'label'> => (value === '1' ? { label } : {});

/** What `of` says of a source; of its last value, with its time, when it cannot be read now; or why it says nothing. */
function sayOf<N extends SourceName>({ sources, now }: WidgetInput, name: N, of: (value: SourceData[N]) => Said): Said {
  const answer: SourceAnswer<SourceData[N]> | undefined = sources[name];
  if (!answer) return READING;
  if (answer.state === 'ready') return of(answer.value);
  if (answer.state !== 'error') return { value: UNKNOWN, hint: answer.text, ...(answer.act && { open: answer.act.action }) };
  const why = `Could not read ${SOURCE_LABELS[name]}: ${answer.message}`;
  if (!answer.last) return { value: UNKNOWN, hint: why };
  const { hint, ...said } = of(answer.last.value);
  return { ...said, hint: [`As of ${clockText(answer.last.readAt, now)}.`, why, hint].filter(Boolean).join(' ') };
}

function sayWorking({ sessions }: SourceData['sessions']): Said {
  const ids = sessions.filter(isAtWork).map(({ session }) => session.sessionId);
  const [only] = ids;
  const open: Action = ids.length === 1 && only ? { op: 'open-session', id: only } : { op: 'open-sessions', step: 'working' };
  return { value: written(ids.length), ...(ids.length > 0 && { tone: 'busy' }), open };
}

/** “Sessions: 2, Factory: 1”. Not with Map.groupBy: the engine of the phone app has none. */
const perTab = (needs: readonly Need[]): string => [...new Set(needs.map(({ from }) => from))].map((tab) => `${tab}: ${needs.filter(({ from }) => from === tab).length}`).join(', ');

/** Why there may be more than what is counted; nothing when it is all. */
function missingOf({ gaps: { trouble, asOf }, isLeast }: { gaps: Gaps; isLeast: boolean }, now: number): string {
  if (!isLeast) return '';
  if (!trouble) return 'There may be more';
  return asOf === undefined ? trouble.text : `${trouble.text}, as of ${clockText(asOf, now)}`;
}

/** All that waits for the user, as in “Needs you”: how much of it is in each tab, and what is missing. */
function sayNeeds(input: WidgetInput): Said {
  const read = readNeeds(input);
  if (!read || (!read.needs.length && read.gaps.reading.length)) return READING;
  const { needs, isLeast } = read;
  const missing = missingOf(read, input.now);
  const first = needs.at(0);
  if (!first) return { value: isLeast ? UNKNOWN : '0', ...(missing && { hint: missing }), open: { op: 'open-sessions', step: 'attention' } };
  const { open } = first.row;
  const opens = needs.length > 1 ? 'Opens the first of them' : 'Opens it';
  const value = written(needs.length, isLeast);
  return { value, ...oneOf(value, 'needs you'), tone: 'warn', hint: [perTab(needs), open && opens, missing].filter(Boolean).join('. '), ...(open && { open }) };
}

function sayPhases({ plan: { phases } }: SourceData['plan']): Said {
  const open: Action = { op: 'open-tab', tab: 'plan' };
  if (!phases.length) return { value: UNKNOWN, hint: 'No plan yet', open };
  return { value: `${phases.filter(({ done }) => done).length}/${phases.length}`, hint: 'Phases done, of all of them', open };
}

function sayTodos({ todos }: SourceData['plan']): Said {
  const value = written(active(todos).filter(({ done }) => !done).length);
  return { value, ...oneOf(value, 'open todo'), open: { op: 'open-tab', tab: 'todos' } };
}

const PULLS: Action = { op: 'open-tab', tab: 'git', view: 'pulls' };

/** Why a number of pull requests is only the least there are. */
const missingIn = ({ parts }: PullsSource): string =>
  [troubleOf(parts, 'pulls')]
    .flatMap((trouble) => [trouble?.text, trouble?.why])
    .filter(Boolean)
    .join(': ');

/** The pull requests of GitHub and the merge requests of GitLab. */
function sayPulls(source: PullsSource): Said {
  const total = totalOf(source.parts);
  const hint = missingIn(source);
  const value = total.isWhole ? written(total.count) : atLeast(total.atLeast);
  return { value, ...oneOf(value, 'open PR'), ...(hint && { hint }), open: PULLS };
}

function sayFailedChecks(source: PullsSource): Said {
  const { parts } = source;
  const failed = itemsOf(parts).filter((pull) => checksSign(pull)?.tone === 'bad').length;
  // Of a repository with too many to list, some are not looked at.
  const isUnlisted = parts.some(({ items, total }) => total > items.length);
  const isWhole = totalOf(parts).isWhole && !isUnlisted;
  const hint = [missingIn(source), isUnlisted ? 'Not all the pull requests are listed' : ''].filter(Boolean).join('. ');
  const value = isWhole ? written(failed) : atLeast(failed);
  return { value, ...oneOf(value, 'check failed'), ...(failed > 0 && { tone: 'bad' }), ...(hint && { hint }), open: PULLS };
}

/** The figures of the pull requests; none where no repository is on GitHub or on GitLab, and a dash where a login is missing. */
function pullFigures(input: WidgetInput): Figure[] {
  const { pulls } = input.sources;
  if (pulls?.state === 'missing' && !pulls.act) return [];
  return [
    { key: 'pulls', label: 'open PRs', ...sayOf(input, 'pulls', sayPulls) },
    { key: 'checks', label: 'checks failed', isFirst: true, ...sayOf(input, 'pulls', sayFailedChecks) },
  ];
}

const PERIOD = 'week';
const ACTIVITY: Action = { op: 'open-tab', tab: 'activity' };

/** What the sessions cost from Monday on: paid, estimated, or one of each. */
function costsOf(input: WidgetInput): Figure[] {
  const { cost } = input.sources;
  if (cost?.state === 'ready') {
    const { parts, isPartial = false } = cost.value;
    return costFigures(parts, { when: PERIOD, isPartial }).map((figure) => ({ ...figure, open: ACTIVITY }));
  }
  const last = cost?.state === 'error' ? cost.last?.value : undefined;
  if (!last) return [{ key: 'cost', label: `cost · ${PERIOD}`, ...sayOf(input, 'cost', () => READING) }];
  return costFigures(last.parts, { when: PERIOD, isPartial: !!last.isPartial }).map(({ key, label, value, hint }) => ({ key, label, ...sayOf(input, 'cost', () => ({ value, ...(hint && { hint }), open: ACTIVITY })) }));
}

/** What failed, all of it or a repository of it, with the way to read it again; and the oldest time of what is shown in its place. */
function troubleIn({ sources }: WidgetInput, names: readonly SourceName[]): Pick<ReadyView, 'asOf' | 'trouble'> {
  const failed = names.flatMap((name) => {
    const answer = sources[name];
    return answer?.state === 'error' ? [{ name, message: answer.message, readAt: answer.last?.readAt }] : [];
  });
  const part = sources.pulls?.state === 'ready' ? troubleOf(sources.pulls.value.parts, 'pulls') : undefined;
  if (!failed.length) return part ? { trouble: part } : {};
  const why = [...new Set([...failed.map(({ message }) => message), part?.why])].filter(Boolean).join('\n');
  const trouble: Trouble = {
    text: `Could not read ${listed(failed.map(({ name }) => SOURCE_LABELS[name]))}`,
    ...(why && { why }),
    act: { label: 'Retry', action: { op: 'read-again', sources: [...failed.map(({ name }) => name), ...(part ? ['pulls' as const] : [])] } },
  };
  const times = failed.flatMap(({ readAt }) => readAt ?? []);
  return { trouble, ...(times.length > 0 && { asOf: Math.min(...times) }) };
}

const SOURCES: readonly SourceName[] = ['sessions', ...NEEDS_SOURCES, 'plan', 'pulls', 'cost'];

function kpiView(input: WidgetInput): WidgetView {
  if (!SOURCES.some((name) => input.sources[name])) return { state: 'loading' };
  const figures: Figure[] = [
    { key: 'working', label: 'working', ...sayOf(input, 'sessions', sayWorking) },
    { key: 'waiting', label: 'need you', isFirst: true, ...sayNeeds(input) },
    { key: 'phases', label: 'phases', ...sayOf(input, 'plan', sayPhases) },
    { key: 'todos', label: 'open todos', ...sayOf(input, 'plan', sayTodos) },
    ...pullFigures(input),
    ...costsOf(input),
  ];
  return { state: 'ready', body: { kind: 'figures', figures }, ...troubleIn(input, SOURCES) };
}

const kpi: WidgetDef = { ...CATALOG.kpi, sources: SOURCES, shape: 'figures', view: kpiView };

export { kpi };
