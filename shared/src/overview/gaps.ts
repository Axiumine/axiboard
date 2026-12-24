// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// gaps.ts — for the widgets that join what many sources have, and do without any of them: what is missing from such a view,
// and the view with it. A source that is off, or that the project has nothing for, is not missing.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { failedParts, troubleOf } from './repo-parts';
import { SOURCE_LABELS, type RepoPart, type SourceAnswer, type SourceName } from './sources';
import type { ReadyView, Row, Trouble, WidgetView } from './types';
import { softSource } from './view-state';
import type { WidgetInput } from './widget';

interface Gaps {
  /** The sources that did not answer yet. */
  reading: SourceName[];
  /** What to do to have more: a login that is missing. */
  todo?: string;
  trouble?: Trouble;
  /** When the oldest of what is shown in place of what failed was read. */
  asOf?: number;
}

const FORGES = [['github', 'GitHub'], ['gitlab', 'GitLab']] as const;

/** “the queue, the plan and the runs”. */
const listed = (labels: readonly string[]): string => (labels.length > 1 ? `${labels.slice(0, -1).join(', ')} and ${labels.at(-1) ?? ''}` : labels.join(''));

const capital = (text: string): string => `${text.slice(0, 1).toUpperCase()}${text.slice(1)}`;

type PartedName = 'mine' | 'pulls' | 'runs';
const isParted = (name: SourceName): name is PartedName => name === 'mine' || name === 'pulls' || name === 'runs';

/** The repositories of a source of GitHub and GitLab, as they were last read. */
const partsOf = (input: WidgetInput, name: SourceName): readonly RepoPart<unknown>[] => (isParted(name) ? softSource(input, name)?.parts ?? [] : []);

/** What of some repositories could not be read: a service when none of its own could, else how many of them. */
function partsText(parts: readonly RepoPart<unknown>[]): string[] {
  const whole = FORGES.filter(([service]) => {
    const own = parts.filter(part => part.service === service);
    return own.length > 0 && own.every(({ failed }) => failed);
  });
  const left = failedParts(parts).filter(({ service }) => !whole.some(([name]) => name === service)).length;
  if (!left) return whole.map(([, name]) => name);
  return [...whole.map(([, name]) => name), parts.length === 1 ? 'the repository' : `${left} of ${parts.length} repositories`];
}

/** Where all of a source failed: the services it was read from or, when it never was, the ones that the error names. */
function wholeText(parts: readonly RepoPart<unknown>[], name: SourceName, message: string): string[] {
  const services = FORGES.filter(([service, word]) => (parts.length ? parts.some(part => part.service === service) : isParted(name) && message.includes(word)));
  return services.length ? services.map(([, word]) => word) : [SOURCE_LABELS[name]];
}

interface Failure { name: SourceName; texts: string[]; why: string; times: number[] }

function failureOf(input: WidgetInput, name: SourceName): Failure | null {
  const answer: SourceAnswer<unknown> | undefined = input.sources[name];
  const parts = partsOf(input, name);
  if (answer?.state === 'error') return { name, texts: wholeText(parts, name, answer.message), why: answer.message, times: answer.last ? [answer.last.readAt] : [] };
  const trouble = answer?.state === 'ready' ? troubleOf(parts, name) : undefined;
  if (!trouble) return null;
  return { name, texts: partsText(parts), why: trouble.why ?? '', times: failedParts(parts).filter(({ items }) => items.length).flatMap(({ readAt }) => readAt ?? []) };
}

/** A queue that is not followed yet is about to be read, and says so. */
function isReading({ sources }: WidgetInput, name: SourceName): boolean {
  const { queue } = sources;
  return !sources[name] || (name === 'queue' && queue?.state === 'ready' && queue.value.target === null);
}

/** What the services ask for before they can be read. */
function todoIn({ sources }: WidgetInput, names: readonly SourceName[]): string | undefined {
  return names.flatMap((name) => {
    const answer = sources[name];
    return answer?.state === 'missing' && answer.act ? answer.text : [];
  }).at(0);
}

function gapsIn(input: WidgetInput, names: readonly SourceName[]): Gaps {
  const todo = todoIn(input, names);
  const gaps: Gaps = { reading: names.filter(name => isReading(input, name)), ...(todo && { todo }) };
  const failures = names.flatMap(name => failureOf(input, name) ?? []);
  if (!failures.length) return gaps;
  const why = [...new Set(failures.flatMap(one => one.why.split('\n')).filter(Boolean))].join('\n');
  const times = failures.flatMap(one => one.times);
  return {
    ...gaps,
    trouble: {
      text: `${capital(listed([...new Set(failures.flatMap(({ texts }) => texts))]))} could not be read`,
      ...(why && { why }),
      act: { label: 'Retry', action: { op: 'read-again', sources: failures.map(({ name }) => name) } },
    },
    ...(times.length > 0 && { asOf: Math.min(...times) }),
  };
}

interface Joined extends Pick<ReadyView, 'count' | 'isLeast' | 'note'> {
  rows: Row[];
  /** What to say when there is nothing, and everything was read. */
  none: string;
}

/** While something is missing nobody knows that there is nothing. */
function withoutRows(none: string, { reading, todo, trouble }: Gaps): WidgetView {
  if (trouble) return { state: 'error', ...trouble };
  if (reading.length) return { state: 'loading' };
  return todo ? { state: 'ready', body: { kind: 'rows', rows: [], none }, note: todo } : { state: 'empty', text: none };
}

/** The rows, and what is missing. */
function joinedView({ rows, none, note, ...rest }: Joined, gaps: Gaps): WidgetView {
  if (!rows.length) return withoutRows(none, gaps);
  const { reading, todo, trouble, asOf } = gaps;
  const notes = [note, reading.length > 0 && `Still reading ${listed(reading.map(name => SOURCE_LABELS[name]))}`, todo].filter(Boolean).join(' · ');
  return {
    state: 'ready',
    body: { kind: 'rows', rows },
    ...rest,
    total: rows.length,
    ...(notes && { note: notes }),
    ...(trouble && { trouble }),
    ...(asOf !== undefined && { asOf }),
  };
}

export type { Gaps };
export { gapsIn, joinedView, listed };
