// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The texts of the page of an issue or of a merge request (its description and its comments) with what the account may do
// with each, and the change each tap sends: one shape for GitHub and GitLab.
import type { GithubIssueDetailAnswer, GithubIssueHead } from './model';
import type { IssueEvent, IssueHead, IssueMessage, MergeRequestHead, MrNote, MrTimelineItem } from '@/gitlab/model';
import { emojiOf, REACTIONS as GITLAB_REACTIONS } from '@axiboard/shared/gitlab-reactions';
import { HIDE_REASONS, REACTIONS } from '@axiboard/shared/pulls-detail-model';
import type { PullRequestMessage } from '@axiboard/shared/remote/dto-review';

export type TextReaction = { name: string; emoji: string; count: number; isMine: boolean };

export type IssueText = {
  /** The entry of the page it is (issues-model.ts), or DESCRIPTION. */
  key: string;
  id: string;
  author: string;
  url: string;
  body: string;
  /** Why it was hidden, or null. */
  hidden: string | null;
  reactions: TextReaction[];
  can: { update: boolean; delete: boolean; hide: boolean; react: boolean };
  /** GitLab takes a reaction back by its own id, which is another for each. */
  mineIds?: Record<string, string>;
};

export const DESCRIPTION = 'description';
export const isDescription = (text: IssueText): boolean => text.key === DESCRIPTION;

/** What a page may do to one of its texts: the parameters of edit-issue, edit-gitlab-issue or edit-gitlab-merge-request. */
export type TextChanges = {
  /** Every reaction there is to give; a merge request's page has none, as on the desktop. */
  give?: { reactions: readonly { name: string; label: string }[]; react: (text: IssueText, name: string) => Record<string, unknown> };
  remove: (text: IssueText) => Record<string, unknown>;
  /** GitHub alone hides a comment. */
  hide?: { reasons: readonly { key: string; label: string }[]; hide: (text: IssueText, reason: string) => Record<string, unknown>; show: (text: IssueText) => Record<string, unknown> };
};

const isMine = (text: IssueText, name: string): boolean => text.reactions.some((reaction) => reaction.name === name && reaction.isMine);

// --- GitHub ---

function githubText(key: string, message: PullRequestMessage): IssueText {
  const { id, author, url, body, minimized, can } = message;
  const reactions = message.reactions.map(({ content, count, mine }) => ({ name: content, emoji: REACTIONS.find((known) => known.content === content)?.emoji ?? content, count, isMine: mine }));
  const own = key === DESCRIPTION;
  return { key, id, author, url, body, hidden: minimized, reactions, can: { update: can.update, delete: can.delete && !own, hide: can.minimize && !own, react: can.react } };
}

type GithubItems = NonNullable<GithubIssueDetailAnswer['timeline']>['items'];

export function githubTexts(head: GithubIssueHead, items: GithubItems): IssueText[] {
  const comments = items.flatMap((item) => (item.kind === 'event' ? [] : [githubText(`m${item.id}`, item)]));
  return head.message ? [githubText(DESCRIPTION, head.message), ...comments] : comments;
}

export const GITHUB_CHANGES: TextChanges = {
  give: {
    reactions: REACTIONS.map(({ content, emoji, label }) => ({ name: content, label: `${emoji}  ${label}` })),
    react: (text, name) => ({ kind: isMine(text, name) ? 'unreact' : 'react', subjectId: text.id, content: name }),
  },
  remove: (text) => ({ kind: 'comment-delete', type: 'issue', id: text.id }),
  hide: { reasons: HIDE_REASONS, hide: (text, reason) => ({ kind: 'comment-hide', id: text.id, reason }), show: (text) => ({ kind: 'comment-unhide', id: text.id }) },
};

// --- GitLab ---

function gitlabText(key: string, message: IssueMessage, canUpdate: boolean): IssueText {
  const { id, url, body, can } = message;
  const reactions = message.reactions.map(({ name, count, mine }) => ({ name, emoji: emojiOf(name), count, isMine: mine }));
  const mineIds = Object.fromEntries(message.reactions.flatMap(({ name, mine, mineId }) => (mine && mineId ? [[name, mineId]] : [])));
  return { key, id, author: message.author, url, body, hidden: null, reactions, can: { update: canUpdate, delete: can.delete && key !== DESCRIPTION, hide: false, react: can.react }, mineIds };
}

export function gitlabTexts(head: IssueHead, items: readonly (IssueMessage | IssueEvent)[]): IssueText[] {
  return [gitlabText(DESCRIPTION, head.message, head.can.update), ...items.flatMap((item) => (item.kind === 'event' ? [] : [gitlabText(`m${item.id}`, item, item.can.update)]))];
}

/** The changes of a GitLab issue's texts: a note is named by its number, the description by none. */
export function gitlabChanges(number: number): TextChanges {
  const noteOf = (text: IssueText) => (isDescription(text) ? {} : { noteId: Number(text.id) });
  return {
    give: {
      reactions: GITLAB_REACTIONS.map(([name, emoji, words]) => ({ name, label: `${emoji}  ${words}` })),
      react: (text, name) => {
        const given = text.mineIds?.[name];
        return given ? { kind: 'unreact', number, awardId: Number(given), ...noteOf(text) } : { kind: 'react', number, name, ...noteOf(text) };
      },
    },
    remove: (text) => ({ kind: 'comment-delete', number, ...noteOf(text) }),
  };
}

// --- A merge request ---

/** The entry of a note of a merge request's page. */
export const noteKey = (note: Pick<MrNote, 'id'>): string => `n${note.id}`;

/** The texts of a merge request: its author may edit the description, and so may whoever may merge; a note is its writer's. */
export function mrTexts(head: MergeRequestHead, items: readonly MrTimelineItem[], me: string | null): IssueText[] {
  const textOf = (key: string, id: string, { author, url, body, isMine: mine, canUpdate }: { author: string; url: string; body: string; isMine: boolean; canUpdate: boolean }): IssueText => ({ key, id, author, url, body, hidden: null, reactions: [], can: { update: canUpdate, delete: mine, hide: false, react: false } });
  const isAuthor = me !== null && me === head.author.username;
  const notes = items.flatMap((item) => (item.kind === 'note' ? [item.note] : item.kind === 'thread' ? item.notes : []));
  return [
    textOf(DESCRIPTION, DESCRIPTION, { author: head.author.username, url: head.url, body: head.description, isMine: false, canUpdate: isAuthor || head.canMerge }),
    ...notes.map((note) => textOf(noteKey(note), String(note.id), { author: note.author.username, url: `${head.url}#note_${note.id}`, body: note.body, isMine: note.mine, canUpdate: note.mine })),
  ];
}

export const mrChanges = (iid: number): TextChanges => ({ remove: (text) => ({ kind: 'note-delete', iid, noteId: Number(text.id), confirmed: true }) });
