// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// kpi.ts — the key numbers of a project in one row. Each comes from a source of its own: one that cannot be read is a dash
// with why, and the others stay.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { active } from '../../plan-entries';
import { CATALOG } from '../catalog';
import { costFigures } from '../cost';
import { itemsOf, totalOf, troubleOf } from '../repo-parts';
import { SOURCE_LABELS, type PullsSource, type SourceAnswer, type SourceData, type SourceName } from '../sources';
import type { Action, Figure, ReadyView, Trouble, WidgetView } from '../types';
import { clockText } from '../when';
import type { WidgetDef, WidgetInput } from '../widget';
import { checksSign } from './forge';
import { isAtWork } from './live-sessions';
import { byAge } from './sessions';

/** What a figure says; which one it is and its word are given where it is asked for. */
type Said = Pick<Figure, 'value' | 'tone' | 'hint' | 'open'>;

const UNKNOWN = '–';
/** Not asked for yet, or not answered yet. */
const READING: Said = { value: '…', hint: 'Still being read' };

const written = (count: number, isLeast = false): string => `${count.toLocaleString('en-US')}${isLeast ? '+' : ''}`;
/** What is known of a number that something is missing from: none of what was read is not none at all. */
const atLeast = (count: number): string => (count ? written(count, true) : UNKNOWN);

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

/** An app outside Axiboard that asks counts too, but it has no session to open: its question shows by itself. */
function sayWaiting({ items }: SourceData['waiting']): Said {
  if (!items.length) return { value: written(0), open: { op: 'open-sessions', step: 'attention' } };
  const value = written(new Set(items.map(({ sessionId }) => sessionId)).size);
  const longest = items.filter(item => item.kind !== 'confirmation' || !item.confirmation.client).sort(byAge).at(0);
  if (!longest) return { value, tone: 'warn', hint: 'An app outside Axiboard asks, in a question of its own' };
  return { value, tone: 'warn', hint: items.length > 1 ? 'Opens the session that waits for longest' : 'Opens it', open: { op: 'open-session', id: longest.sessionId } };
}

function sayPhases({ plan: { phases } }: SourceData['plan']): Said {
  const open: Action = { op: 'open-tab', tab: 'plan' };
  if (!phases.length) return { value: UNKNOWN, hint: 'No plan yet', open };
  return { value: `${phases.filter(({ done }) => done).length}/${phases.length}`, hint: 'Phases done, of all of them', open };
}

const sayTodos = ({ todos }: SourceData['plan']): Said => ({ value: written(active(todos).filter(({ done }) => !done).length), open: { op: 'open-tab', tab: 'todos' } });

const PULLS: Action = { op: 'open-tab', tab: 'git', view: 'pulls' };

/** Why a number of pull requests is only the least there are. */
const missingIn = ({ parts }: PullsSource): string => [troubleOf(parts, 'pulls')].flatMap(trouble => [trouble?.text, trouble?.why]).filter(Boolean).join(': ');

/** The pull requests of GitHub and the merge requests of GitLab. */
function sayPulls(source: PullsSource): Said {
  const total = totalOf(source.parts);
  const hint = missingIn(source);
  return { value: total.isWhole ? written(total.count) : atLeast(total.atLeast), ...(hint && { hint }), open: PULLS };
}

function sayFailedChecks(source: PullsSource): Said {
  const { parts } = source;
  const failed = itemsOf(parts).filter(pull => checksSign(pull)?.tone === 'bad').length;
  // Of a repository with too many to list, some are not looked at.
  const isUnlisted = parts.some(({ items, total }) => total > items.length);
  const isWhole = totalOf(parts).isWhole && !isUnlisted;
  const hint = [missingIn(source), isUnlisted ? 'Not all the pull requests are listed' : ''].filter(Boolean).join('. ');
  return { value: isWhole ? written(failed) : atLeast(failed), ...(failed > 0 && { tone: 'bad' }), ...(hint && { hint }), open: PULLS };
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
    return costFigures(parts, { when: PERIOD, isPartial }).map(figure => ({ ...figure, open: ACTIVITY }));
  }
  const last = cost?.state === 'error' ? cost.last?.value : undefined;
  if (!last) return [{ key: 'cost', label: `cost · ${PERIOD}`, ...sayOf(input, 'cost', () => READING) }];
  return costFigures(last.parts, { when: PERIOD, isPartial: !!last.isPartial })
    .map(({ key, label, value, hint }) => ({ key, label, ...sayOf(input, 'cost', () => ({ value, ...(hint && { hint }), open: ACTIVITY })) }));
}

const joined = (labels: readonly string[]): string => (labels.length > 1 ? `${labels.slice(0, -1).join(', ')} and ${labels.at(-1) ?? ''}` : labels.join(''));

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
    text: `Could not read ${joined(failed.map(({ name }) => SOURCE_LABELS[name]))}`,
    ...(why && { why }),
    act: { label: 'Retry', action: { op: 'read-again', sources: [...failed.map(({ name }) => name), ...(part ? ['pulls' as const] : [])] } },
  };
  const times = failed.flatMap(({ readAt }) => readAt ?? []);
  return { trouble, ...(times.length > 0 && { asOf: Math.min(...times) }) };
}

const SOURCES: readonly SourceName[] = ['sessions', 'waiting', 'plan', 'pulls', 'cost'];

function kpiView(input: WidgetInput): WidgetView {
  if (!SOURCES.some(name => input.sources[name])) return { state: 'loading' };
  const figures: Figure[] = [
    { key: 'working', label: 'working', ...sayOf(input, 'sessions', sayWorking) },
    { key: 'waiting', label: 'need you', isFirst: true, ...sayOf(input, 'waiting', sayWaiting) },
    { key: 'phases', label: 'phases', ...sayOf(input, 'plan', sayPhases) },
    { key: 'todos', label: 'open todos', ...sayOf(input, 'plan', sayTodos) },
    ...pullFigures(input),
    ...costsOf(input),
  ];
  return { state: 'ready', body: { kind: 'figures', figures }, ...troubleIn(input, SOURCES) };
}

const kpi: WidgetDef = { ...CATALOG.kpi, sources: SOURCES, shape: 'figures', view: kpiView };

export { kpi };
