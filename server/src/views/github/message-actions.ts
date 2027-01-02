// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is done with one message or one review thread of a pull request's conversation, in the phone app's words.
import { commentType, HIDE_REASONS, messageActions, quoteText, REACTIONS, type MessageAction } from '@axiboard/shared/pulls-detail-model';
import type { PullRequestHead, PullRequestMessage, ReviewThread } from '@axiboard/shared/remote/dto-review';
import { menu, written, type MenuEntry } from '../forges/dialogs';
import { oneLine } from '../forges/text';
import type { PullContext } from './pull-actions';
import { editPull } from './pulls-data';

/** The pull request a message belongs to. */
export interface MessageContext extends PullContext {
  readonly head: PullRequestHead;
}

export async function comment({ dialogs, change, link, ref, head }: MessageContext, initial = ''): Promise<void> {
  if (!change.ready()) return;
  const body = await written(dialogs, `Comment on #${head.number}`, initial);
  if (body !== null) await change.send(() => editPull(link, ref, { kind: 'comment', pullRequestId: head.id, body }), 'Comment added.', 'GitHub did not take the comment.');
}

async function editMessage(context: MessageContext, message: PullRequestMessage): Promise<void> {
  const { dialogs, change, link, ref, head } = context;
  if (!change.ready()) return;
  const description = message.kind === 'description';
  const body = await dialogs.prompt({ title: description ? 'Edit description' : 'Edit comment', verb: 'save', initial: message.body, multiline: true });
  if (body === null) return;
  const params = description ? { kind: 'body' as const, pullRequestId: head.id, body } : { kind: 'comment-edit' as const, type: commentType(message), id: message.id, body };
  const failed = description ? 'GitHub did not take the description.' : 'GitHub did not take the change.';
  await change.send(() => editPull(link, ref, params), description ? 'Description updated.' : 'Comment updated.', failed);
}

async function hide({ dialogs, change, link, ref }: MessageContext, message: PullRequestMessage): Promise<void> {
  const reason = await dialogs.pick({ title: 'Hide the comment as…', choices: HIDE_REASONS.map(({ key, label }) => ({ id: key, title: label })) });
  const chosen = HIDE_REASONS.find((one) => one.key === reason)?.key;
  if (chosen) await change.send(() => editPull(link, ref, { kind: 'comment-hide', id: message.id, reason: chosen }), 'Comment hidden.', 'GitHub did not hide it.');
}

async function remove({ dialogs, change, link, ref }: MessageContext, message: PullRequestMessage): Promise<void> {
  const text = `The comment by ${message.author} is deleted on GitHub. It cannot be brought back.`;
  if (!(await dialogs.confirm({ title: 'Delete comment', text, yes: 'Delete', danger: true }))) return;
  const type = message.kind === 'review-comment' ? 'review-comment' : 'issue';
  await change.send(() => editPull(link, ref, { kind: 'comment-delete', type, id: message.id }), 'Comment deleted.', 'GitHub did not delete it.');
}

/** "web" is not offered: a terminal has no browser of its own, so "copy" does what it would. */
type Offered = Exclude<MessageAction, 'web'>;

const RUNS: Record<Offered, (context: MessageContext, message: PullRequestMessage) => unknown> = {
  copy: (context, message) => context.copy(message.url),
  quote: (context, message) => comment(context, quoteText(message.body)),
  edit: editMessage,
  hide,
  unhide: ({ change, link, ref }, message) => change.send(() => editPull(link, ref, { kind: 'comment-unhide', id: message.id }), 'Comment shown again.', 'GitHub did not do it.'),
  delete: remove,
};

const TITLES: Record<Offered, string> = { copy: 'Copy link', quote: 'Quote reply', edit: 'Edit', hide: 'Hide…', unhide: 'Unhide', delete: 'Delete…' };

async function react({ dialogs, change, link, ref }: MessageContext, message: PullRequestMessage): Promise<void> {
  const mine = new Set(message.reactions.filter((one) => one.mine).map((one) => one.content));
  const choices = REACTIONS.map(({ content, emoji, label }) => ({ id: content, title: `${emoji} ${label}`, ...(mine.has(content) ? { detail: 'yours: take it back' } : {}) }));
  const picked = await dialogs.pick({ title: 'Add a reaction', choices });
  const content = REACTIONS.find((one) => one.content === picked)?.content;
  if (content) await change.send(() => editPull(link, ref, { kind: mine.has(content) ? 'unreact' : 'react', subjectId: message.id, content }), 'Reaction sent.', 'GitHub did not take the reaction.');
}

const entriesOf = (context: MessageContext, message: PullRequestMessage): (MenuEntry | false)[] => [
  ...messageActions(message)
    .filter((action): action is Offered => action !== 'web')
    .map((action) => ({ title: TITLES[action], run: () => RUNS[action](context, message) })),
  message.can.react && { title: 'Add a reaction', run: () => react(context, message) },
];

export const messageMenu = (context: MessageContext, message: PullRequestMessage): Promise<void> => menu(context.dialogs, `${message.author}'s message`, entriesOf(context, message));

async function reply({ dialogs, change, link, ref }: MessageContext, thread: ReviewThread): Promise<void> {
  if (!change.ready()) return;
  // Who started the thread, so that it is told apart from another on the same file.
  const about = thread.comments
    .slice(0, 1)
    .map((first) => `${first.author}: ${oneLine(first.body).slice(0, 80)}`)
    .join('');
  const body = await written(dialogs, `Reply on ${thread.path}`, '', about);
  if (body !== null) await change.send(() => editPull(link, ref, { kind: 'thread-reply', threadId: thread.id, body }), 'Reply added.', 'GitHub did not take the reply.');
}

const resolve = ({ change, link, ref }: MessageContext, thread: ReviewThread, kind: 'thread-resolve' | 'thread-unresolve'): Promise<boolean> => change.send(() => editPull(link, ref, { kind, threadId: thread.id }), kind === 'thread-resolve' ? 'Resolved.' : 'Unresolved.', 'GitHub did not do it.');

export const threadMenu = (context: MessageContext, thread: ReviewThread): Promise<void> =>
  menu(context.dialogs, thread.path, [
    thread.can.reply && { title: 'Reply', run: () => reply(context, thread) },
    thread.can.resolve && { title: 'Resolve conversation', run: () => resolve(context, thread, 'thread-resolve') },
    thread.can.unresolve && { title: 'Unresolve conversation', run: () => resolve(context, thread, 'thread-unresolve') },
    ...thread.comments.map((one) => ({ title: `${one.author}'s comment…`, run: () => messageMenu(context, one) })),
  ]);
