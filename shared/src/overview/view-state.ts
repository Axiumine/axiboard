// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// view-state.ts — the state of a widget from the states of its sources: reading, off, not connected or failed.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { SOURCE_LABELS, type SourceAnswer, type SourceData, type SourceName } from './sources';
import type { WidgetView } from './types';
import type { WidgetInput } from './widget';

/** What was read longer ago than this is told with its time. */
const RECENT_MS = 5 * 60_000;

type Read<N extends SourceName> = [N, SourceAnswer<SourceData[N]> | undefined];

/** The value of a ready source, or the last one of a failed source, with its time. */
function valueOf<T>(answer: SourceAnswer<T> | undefined): { value: T; readAt: number } | null {
  if (answer?.state === 'ready') return answer;
  return answer?.state === 'error' ? (answer.last ?? null) : null;
}

/** For the widgets that join several sources and do without the ones they cannot have. */
function softSource<N extends SourceName>(input: WidgetInput, name: N): SourceData[N] | null {
  return valueOf<SourceData[N]>(input.sources[name])?.value ?? null;
}

type Values<N extends SourceName> = { [S in N]: SourceData[S] };

const hasAll = <N extends SourceName>(values: Partial<Values<N>>, reads: Read<N>[]): values is Values<N> => reads.every(([name]) => name in values);

/** Null when a source has no value to draw. */
function valuesOf<N extends SourceName>(reads: Read<N>[]): Values<N> | null {
  const values: Partial<Values<N>> = {};
  for (const [name, answer] of reads) {
    const read = valueOf<SourceData[N]>(answer);
    if (read) values[name] = read.value;
  }
  return hasAll(values, reads) ? values : null;
}

/** The error of the sources that failed, over the view of their last values when that view has a content. */
function failedView<N extends SourceName>(reads: Read<N>[], last: WidgetView | null): WidgetView | null {
  const failed = reads.flatMap(([name, answer]) => (answer?.state === 'error' ? { name, answer } : []));
  const sources = failed.map(({ name }) => name);
  const first = sources.at(0);
  if (!first) return null;
  // Each reason once.
  const why = [...new Set(failed.map(({ answer }) => answer.message).filter(Boolean))].join('\n');
  const error = {
    state: 'error' as const,
    text: `Could not read ${SOURCE_LABELS[first]}`,
    ...(why && { why }),
    act: { label: 'Retry', action: { op: 'read-again' as const, sources } },
  };
  if (last?.state !== 'ready') return error;
  // The oldest of the values that could not be read again.
  const asOf = Math.min(...reads.flatMap(([, answer]) => (answer?.state === 'error' && answer.last ? answer.last.readAt : [])));
  return { ...error, last: { ...last, asOf } };
}

/** What is said of the first source that is off or not connected. */
function stoppedView<N extends SourceName>(reads: Read<N>[]): WidgetView | null {
  for (const [, answer] of reads) {
    if (answer?.state === 'off' || answer?.state === 'missing') {
      return { state: answer.state, text: answer.text, ...(answer.act && { act: answer.act }) };
    }
  }
  return null;
}

/**
 * The view `build` makes of the sources, or the state that stands in its place. A source that is off or not
 * connected comes first, as the widget cannot work at all; then one still being read; then a failed one.
 */
function fromSources<N extends SourceName>(input: WidgetInput, names: N[], build: (values: Pick<SourceData, N>) => WidgetView): WidgetView {
  const reads = names.map((name): Read<N> => [name, input.sources[name]]);
  const stopped = stoppedView(reads);
  if (stopped) return stopped;
  const values = valuesOf(reads);
  const view = values && build(values);
  const isAnswered = reads.every(([, answer]) => answer);
  return (isAnswered ? failedView(reads, view) : null) ?? view ?? { state: 'loading' };
}

/** The view with its time, while some of what it is made of is from before, not recent, and still being read again. */
function withTime(view: WidgetView, { sources, now }: WidgetInput, names: readonly SourceName[]): WidgetView {
  if (view.state !== 'ready' && view.state !== 'empty') return view;
  const times = names.flatMap((name) => {
    const answer = sources[name];
    return answer?.state === 'ready' && answer.isEarlier && now - answer.readAt > RECENT_MS ? answer.readAt : [];
  });
  return times.length ? { ...view, asOf: Math.min(...times, view.asOf ?? Infinity) } : view;
}

export { fromSources, softSource, valueOf, withTime };
