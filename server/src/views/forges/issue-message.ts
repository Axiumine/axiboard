// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is done with the description or one comment of an issue: its link, a quote, an edit, hiding, a reaction, its
// pictures and deleting it, as the account may.
import { ISSUE_HIDE_REASONS } from '@axiboard/shared/issues-model';
import type { Dialogs } from '../../ui/contract';
import { plainText } from '../../ui/plain-text';
import { menu } from './dialogs';
import type { IssueMessage, ReactionChoice } from './issue-service';
import type { PictureRef } from './pictures';

/** What the page does for the menu. */
export interface MessageDeeds {
  readonly dialogs: Dialogs;
  readonly copy: (text: string) => unknown;
  readonly send: (params: Record<string, unknown>, done: string) => Promise<boolean>;
  readonly quote: (message: IssueMessage) => void;
  readonly edit: (message: IssueMessage, change: (body: string) => Record<string, unknown>) => void;
  readonly pictures: (pictures: readonly PictureRef[]) => void;
  /** Shows the text of a hidden comment. */
  readonly reveal: () => void;
}

async function hideAs({ dialogs, send }: MessageDeeds, hide: (reason: string) => Record<string, unknown>): Promise<void> {
  const reason = await dialogs.pick({ title: 'Hide the comment as…', choices: ISSUE_HIDE_REASONS.map(([id, title]) => ({ id, title })) });
  if (reason !== null) await send(hide(reason), 'Comment hidden.');
}

async function react({ dialogs, send }: MessageDeeds, reactions: readonly ReactionChoice[]): Promise<void> {
  const choices = reactions.map(({ label, mine }) => ({ id: label, title: label, ...(mine ? { detail: 'yours: take it back' } : {}) }));
  const picked = await dialogs.pick({ title: 'Add a reaction', choices });
  const chosen = reactions.find((one) => one.label === picked);
  if (chosen) await send(chosen.change, 'Reaction sent.');
}

async function remove({ dialogs, send }: MessageDeeds, params: Record<string, unknown>): Promise<void> {
  if (await dialogs.confirm({ title: 'Delete comment', text: 'Delete this comment? It cannot be undone.', yes: 'Delete', danger: true })) await send(params, 'Comment deleted.');
}

export function messageMenu(deeds: MessageDeeds, message: IssueMessage, title: string): Promise<void> {
  const { url, hidden, edit, hide, show, reactions, pictures } = message;
  const deleted = message.remove;
  return menu(deeds.dialogs, plainText(title), [
    !!url && { title: 'Copy link', run: () => deeds.copy(url) },
    !!hidden && { title: 'Show it', detail: `hidden as ${hidden.replaceAll('_', ' ')}`, run: deeds.reveal },
    { title: 'Quote reply', run: () => deeds.quote(message) },
    edit && { title: 'Edit', run: () => deeds.edit(message, edit) },
    hide && { title: 'Hide…', run: () => hideAs(deeds, hide) },
    show && { title: 'Show comment', run: () => deeds.send(show, 'Comment shown again.') },
    reactions.length > 0 && { title: 'Add a reaction', run: () => react(deeds, reactions) },
    pictures.length > 0 && { title: 'Pictures…', run: () => deeds.pictures(pictures) },
    deleted && { title: 'Delete…', run: () => remove(deeds, deleted) },
  ]);
}
