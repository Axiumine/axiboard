// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A widget as a panel: its title, what it shows now and where "Open" goes.
import type { WidgetId } from '@axiboard/shared/overview/catalog';
import { opensOf, readOf, timeText } from '@axiboard/shared/overview/card';
import { viewOf, WIDGETS } from '@axiboard/shared/overview/registry';
import type { Action, RowButton, Trouble, WidgetView } from '@axiboard/shared/overview/types';
import { bodyEntries, rowEntries, type Entry } from './entries';
import { ownRows, type OwnAsked } from './own';

export interface Panel {
  readonly id: WidgetId;
  readonly title: string;
  /** Beside the title: how many, and as of when. */
  readonly count: string;
  readonly entries: readonly Entry[];
  readonly opens: Action | null;
}

const button = (act: RowButton): Entry => ({ key: 'act', text: `▷ ${act.label}`, tone: 'accent', buttons: [act], open: act.action });

export const troubleEntries = (trouble: Trouble, saysWhy: boolean): Entry[] => [{ key: 'trouble', text: trouble.text, tone: 'danger' }, ...(saysWhy && trouble.why ? trouble.why.split('\n').map((line, at): Entry => ({ key: `why:${at}`, text: line, tone: 'muted' })) : []), ...(trouble.act ? [button(trouble.act)] : [])];

/** Where there is no content: that it is being read, that there is none, or why it could not be read. */
function insteadOf(view: WidgetView): Entry[] {
  if (view.state === 'loading') return [{ key: 'loading', text: 'Loading…', tone: 'muted' }];
  if (view.state === 'error') return troubleEntries(view, true);
  // What is left says why there is nothing, and may offer what to do about it.
  const said: { state: string; text?: string; act?: RowButton | undefined } = view;
  return [{ key: 'empty', text: String(said.text), tone: 'muted' }, ...(said.act ? [button(said.act)] : [])];
}

function entriesOf(id: WidgetId, view: WidgetView, asked: OwnAsked): Entry[] {
  const { ready, trouble, saysWhy } = readOf(view);
  if (!ready) return insteadOf(view);
  const body = ready.body.kind === 'own' ? rowEntries(ownRows(id, asked)) : bodyEntries(ready.body);
  const note: Entry[] = ready.note ? [{ key: 'note', text: ready.note, tone: 'muted' }] : [];
  return [...body, ...note, ...(trouble ? troubleEntries(trouble, saysWhy) : [])];
}

export function panelOf(id: WidgetId, asked: OwnAsked): Panel {
  const view = viewOf(id, { sources: asked.sources, now: asked.now });
  const ready = readOf(view).ready;
  const count = [ready?.count, timeText(view, asked.now)].filter(Boolean).join(' · ');
  return { id, title: WIDGETS[id].title, count, entries: entriesOf(id, view, asked), opens: opensOf(WIDGETS[id], view) };
}
