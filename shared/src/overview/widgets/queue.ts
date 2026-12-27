// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// widgets/queue.ts — the widgets of the project's merge queue: how it is, the commits it rejected, and those that landed.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { fixText, headline, rejectionText } from '../../merge-queue-text';
import type { QueueDrainState, QueueItem, QueueItemState } from '../../remote/dto-merge-queue';
import { CATALOG } from '../catalog';
import type { QueueSource } from '../sources-queue';
import type { Body, Figure, Row, RowButton, WidgetView } from '../types';
import { fromSources } from '../view-state';
import { agoText } from '../when';
import type { WidgetDef } from '../widget';
import { numberText } from './git-words';

/** The tab shows its commits all together: there is no place of one alone to go to. */
const QUEUE = { op: 'open-tab', tab: 'queue' } as const;

const inState = ({ items }: QueueSource, state: QueueItemState): QueueItem[] => items.filter((item) => item.state === state);

/** The session by its title, else by its name in its squad; nothing when neither is known any more. */
const senderOf = ({ sessionId, sender }: QueueItem, { titles }: QueueSource): string => (sessionId && titles[sessionId]) || sender || '';

/** After the computer's midnight none of those counted is of today; one that lands then has the queue read again. */
function landedCount({ landedToday }: QueueSource, now: number): { count: number; text: string } {
  const count = landedToday && now < landedToday.until ? landedToday.count : 0;
  return { count, text: `${numberText(count)}${count && landedToday?.isLeast ? '+' : ''}` };
}

function commitRow({ id, title, since }: QueueItem, sign: Pick<Row, 'icon' | 'tone'>, detail: string, now: number): Row {
  const when = agoText(since, now);
  return { key: id, ...sign, text: title, ...(detail && { detail }), ...(when && { meta: when }), open: QUEUE };
}

/** The view of a queue that was read; it is read as soon as the app starts to follow it, and says so. */
const queueView = (queue: QueueSource, build: () => WidgetView): WidgetView => (queue.target === null ? { state: 'loading' } : build());

const HELD: Partial<Record<QueueDrainState, string>> = { retrying: 'tries again', 'awaiting-approval': 'waits for your yes', stopped: 'stopped' };

/** What keeps commits from landing by themselves, in a few words; empty when nothing does. */
function heldText({ paused, drain, problem }: QueueSource): string {
  if (paused) return 'paused';
  return HELD[drain] ?? (problem === null ? '' : 'stopped');
}

/** The commits a figure counts, as the rest of what it says. */
const titlesOf = (items: readonly QueueItem[]): string => items.map(({ title }) => title).join(', ');

function figuresOf(source: QueueSource, now: number): Figure[] {
  const { count, text } = landedCount(source, now);
  const figure = (state: QueueItemState, label: string, marks: Pick<Figure, 'tone' | 'isFirst'> = {}): Figure => {
    const items = inState(source, state);
    return { key: state, value: numberText(items.length), label, ...(items.length > 0 && { hint: titlesOf(items), ...marks }), open: QUEUE };
  };
  return [figure('verifying', 'being checked', { tone: 'busy' }), figure('queued', 'waiting'), figure('rejected', 'rejected', { tone: 'bad', isFirst: true }), { key: 'landed', value: text, label: 'landed today', ...(count > 0 && { tone: 'good' }), open: QUEUE }];
}

/** One that is being checked or waits, with the session it comes from, or its branch: in the text, as a narrow card leaves a detail out. */
function entryRow(item: QueueItem, source: QueueSource, now: number): Row {
  const from = senderOf(item, source) || item.branch;
  const [sign, says]: [Pick<Row, 'icon' | 'tone'>, string] = item.state === 'verifying' ? [{ icon: 'play', tone: 'busy' }, 'being checked'] : [{ icon: 'clock' }, 'waiting'];
  return {
    key: item.id,
    ...sign,
    text: from ? `${item.title} · ${from}` : item.title,
    state: [says, agoText(item.since, now)].filter(Boolean).join(' · '),
    open: QUEUE,
  };
}

/** The figures, and under them the entries that are to land, those being checked first; with a problem its line alone, which would give way to them. */
function bodyOf(source: QueueSource, now: number): Body {
  const figures = figuresOf(source, now);
  const entries = source.problem ? [] : [...inState(source, 'verifying'), ...inState(source, 'queued')];
  const rows = entries.map((item) => entryRow(item, source, now));
  return rows.length ? { kind: 'rows', rows, figures, keepsFigures: true } : { kind: 'figures', figures };
}

function stateView(source: QueueSource, now: number): WidgetView {
  const held = heldText(source);
  const isIdle = source.items.every(({ state }) => state === 'landed');
  if (isIdle && !held && !landedCount(source, now).count) return { state: 'empty', text: 'The queue is empty' };
  return { state: 'ready', body: bodyOf(source, now), count: held || `lands on ${source.target}`, note: source.problem ?? headline(source) };
}

const queue: WidgetDef = {
  ...CATALOG.queue,
  sources: ['queue'],
  shape: 'figures',
  view: (input) => fromSources(input, ['queue'], ({ queue: source }) => queueView(source, () => stateView(source, input.now))),
};

/** Why, who deals with it, and what can no longer be done. */
function rejectedText({ failure, fix }: QueueItem): string {
  if (!failure) return '';
  const { reason, retry, failedTest, files } = failure;
  return [rejectionText(reason), fix && fixText(fix), !retry && 'It cannot be retried any more: its time has passed.', failedTest && `Failed test: ${failedTest}.`, files.length > 0 && `Files in conflict: ${files.join(', ')}.`].filter(Boolean).join(' ');
}

/** What the Queue tab offers for it, and only that: it asks nothing before either. */
function rejectedButtons({ id, failure, fix }: QueueItem): RowButton[] {
  const buttons: RowButton[] = failure?.retry ? [{ label: 'Retry', action: { op: 'queue', do: 'retry', entryId: id } }] : [];
  if (fix?.sessionId) buttons.push({ label: 'Open fixer', action: { op: 'open-session', id: fix.sessionId } });
  else if (fix?.offered) buttons.push({ label: 'Fixer', action: { op: 'queue', do: 'start-fixer', entryId: id } });
  return buttons;
}

const rejectedRow = (item: QueueItem, now: number): Row => ({ ...commitRow(item, { icon: 'cross', tone: 'bad' }, rejectedText(item), now), lines: 2, buttons: rejectedButtons(item) });

/** It was rejected, and nobody deals with it: neither the session that sent it nor a fixer. */
const isLeft = ({ state, fix }: QueueItem): boolean => state === 'rejected' && fix?.offered === true;

const rejected: WidgetDef = {
  ...CATALOG.rejected,
  sources: ['queue'],
  shape: 'rows',
  view: (input) =>
    fromSources(input, ['queue'], ({ queue: source }) =>
      queueView(source, () => {
        const items = inState(source, 'rejected');
        if (!items.length) return { state: 'empty', text: 'No rejected commits' };
        const rows = items.map((item) => rejectedRow(item, input.now));
        return { state: 'ready', body: { kind: 'rows', rows }, count: numberText(rows.length) };
      }),
    ),
};

const landed: WidgetDef = {
  ...CATALOG.landed,
  sources: ['queue'],
  shape: 'rows',
  view: (input) =>
    fromSources(input, ['queue'], ({ queue: source }) =>
      queueView(source, () => {
        // The queue has them in its own order, the last to land last.
        const items = inState(source, 'landed')
          .reverse()
          .sort((a, b) => Number(b.since) - Number(a.since));
        if (!items.length) return { state: 'empty', text: 'Nothing landed yet' };
        const { count, text } = landedCount(source, input.now);
        const rows = items.map((item) => commitRow(item, { icon: 'merge', tone: 'good' }, senderOf(item, source), input.now));
        // The queue lists the last ones: of today there may be more.
        return { state: 'ready', body: { kind: 'rows', rows }, count: `${text} today`, total: Math.max(rows.length, count) };
      }),
    ),
};

export { isLeft, landed, queue, rejected, rejectedRow };
