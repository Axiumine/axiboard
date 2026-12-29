// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A pull request's conversation as entries: the description, then the timeline as GitHub shows it, in blocks.
import { eventText, hunkTail, messageVerb, REACTIONS, timelineBlocks, type TimelineBlock } from '@axiboard/shared/pulls-detail-model';
import type { PullRequestHead, PullRequestMessage, PullRequestReaction, ReviewThread, TimelineItem } from '@axiboard/shared/remote/dto-review';
import type { Entry } from '../forges/conversation';
import { joined, oneLine, plural, when } from '../forges/text';

/** An entry, with what it can be done with: a message or a review thread. */
export type PullEntry = Entry & { readonly message?: PullRequestMessage; readonly thread?: ReviewThread };

export const reactionsText = (reactions: readonly PullRequestReaction[]): string => reactions.map((one) => `${REACTIONS.find((known) => known.content === one.content)?.emoji ?? one.content} ${one.count}`).join('  ');

const hidden = (message: PullRequestMessage): string | null => (message.minimized ? `*This comment was hidden: ${message.minimized.replace(/[-_]/g, ' ')}.*` : null);

function said(message: PullRequestMessage): string {
  const reactions = reactionsText(message.reactions);
  const text = hidden(message) ?? (message.body.trim() || '*No description provided.*');
  return reactions ? `${text}\n\n${reactions}` : text;
}

export function messageEntry(key: string, message: PullRequestMessage): PullEntry {
  const title = `${message.author} ${messageVerb(message)}`;
  const detail = joined(when(message.createdAt), message.editedAt && 'edited');
  return { key, message, row: { title, detail: joined(detail, oneLine(hidden(message) ?? message.body)) }, body: `**${title}** ${detail}\n\n${said(message)}` };
}

const where = (thread: ReviewThread): string => (thread.line === null ? thread.path : `${thread.path}:${thread.line}`);

function threadEntry(key: string, thread: ReviewThread): PullEntry {
  const state = joined(thread.resolved && `resolved by ${thread.resolvedBy ?? 'someone'}`, thread.outdated && 'outdated');
  const comments = thread.comments.map((comment) => `**${comment.author}** ${when(comment.createdAt)}\n\n${said(comment)}`);
  const hunk = `\`\`\`diff\n${hunkTail(thread.diffHunk)}\n\`\`\``;
  return { key, thread, row: { title: `  ${where(thread)}`, detail: joined(plural(thread.comments.length, 'comment'), state), mark: thread.resolved ? '✓' : '○', tone: thread.resolved ? 'muted' : 'warning' }, body: [`**${where(thread)}** ${state}`, hunk, ...comments].join('\n\n') };
}

function blockEntry(block: TimelineBlock): PullEntry {
  if (block.kind === 'message' || block.kind === 'review-line') return messageEntry(block.key, block.message);
  if (block.kind === 'thread') return threadEntry(block.key, block.thread);
  if (block.kind === 'event') {
    const text = eventText(block.event);
    return { key: block.key, row: { title: text, detail: when(block.event.createdAt), tone: 'muted' }, body: text };
  }
  const lines = block.commits.map((commit) => `- \`${commit.short}\` ${commit.headline}`);
  const title = `${block.commits[0]?.author ?? 'ghost'} added ${plural(block.commits.length, 'commit')}`;
  return { key: block.key, row: { title, detail: block.commits.map((commit) => commit.headline).join(', '), tone: 'muted' }, body: `**${title}**\n\n${lines.join('\n')}` };
}

/** The description, as GitHub puts it first. */
function description(head: PullRequestHead): PullRequestMessage {
  const { id, url, author, avatar, association, body, bodyHtml, createdAt, editedAt, mine, reactions } = head;
  return { kind: 'description', id, url, author, avatar, association, body, bodyHtml, createdAt, editedAt, mine, reactions, minimized: null, can: { update: head.can.update, delete: false, minimize: false, react: head.can.react } };
}

export function pullEntries(head: PullRequestHead, items: readonly TimelineItem[], threads: readonly ReviewThread[], hasNextPage: boolean): PullEntry[] {
  return [messageEntry('description', description(head)), ...timelineBlocks(items, threads, hasNextPage).map(blockEntry)];
}
