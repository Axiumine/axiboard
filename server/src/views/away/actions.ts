// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is done to a row of "While you are away": a new start time, cancelling a queued task and stopping a wait. Each
// that cannot be undone asks first.
import { AWAY_WORDS, clockOf, nightWindow } from '@axiboard/shared/agents-away-unattended';
import type { NightItemView, WaitView } from '@axiboard/shared/remote/dto-agents-unattended';
import type { Link } from '../../link/link';
import { accepted, attempt } from '../../ui/attempt';
import type { Dialogs } from '../../ui/contract';
import { isClock } from './clock';
import { line } from './model';

export interface Acting {
  readonly link: Link;
  readonly dialogs: Dialogs;
  readonly reload: () => void;
}

/** A new start time for a queued item: the end keeps its clock time. */
export async function changeStart({ link, dialogs, reload }: Acting, item: NightItemView): Promise<void> {
  const typed = (await dialogs.prompt({ title: `Start of “${line(item.text)}”`, label: 'HH:MM, 24 hours', verb: 'set', initial: clockOf(item.startAt) }))?.trim();
  if (!typed || typed === clockOf(item.startAt)) return;
  if (!isClock(typed)) {
    dialogs.notice('Write the time as HH:MM.', 'error');
    return;
  }
  await attempt(dialogs, async () => accepted(await link.request('change-night-item', item.id, nightWindow(typed, clockOf(item.until), new Date()))));
  reload();
}

/** Asks first, then does what was said yes to and reads again. */
async function afterYes({ dialogs, reload }: Acting, question: Parameters<Dialogs['confirm']>[0], request: () => Promise<unknown>): Promise<void> {
  if (!(await dialogs.confirm(question))) return;
  await attempt(dialogs, async () => accepted(await request()));
  reload();
}

export async function cancelItem(acting: Acting, item: NightItemView): Promise<void> {
  const text = `“${line(item.text)}” is taken out of the night. To have it back, hand it over again.`;
  await afterYes(acting, { title: 'Cancel this handed over task?', text, yes: 'Cancel the task', danger: true }, () => acting.link.request('cancel-night-item', item.id));
}

export async function stopWaiting(acting: Acting, wait: WaitView): Promise<void> {
  const text = `${line(wait.session)} waits ${line(wait.text)}. It will not go on by itself.`;
  await afterYes(acting, { title: `${AWAY_WORDS.stopWaiting}?`, text, yes: AWAY_WORDS.stopWaiting, danger: true }, () => acting.link.request('cancel-session-wait', wait.id));
}
