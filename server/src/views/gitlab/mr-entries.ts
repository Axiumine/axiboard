// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A merge request's overview as entries: the description, then GitLab's notes, system events and threads.
import { eventLine, positionText } from '@axiboard/shared/gitlab-model';
import type { MergeRequestHead, MrNote, MrTimelineItem } from '@axiboard/shared/remote/dto-gitlab';
import type { Entry } from '../forges/conversation';
import { joined, oneLine, plural, when } from '../forges/text';

/** An entry, with what it can be done with: a note, or a thread and its notes. */
export type MrEntry = Entry & { readonly note?: MrNote; readonly discussionId?: string; readonly thread?: Extract<MrTimelineItem, { kind: 'thread' }> };

const nameOf = (note: MrNote): string => note.author.name || note.author.username;

const said = (note: MrNote): string => `**${nameOf(note)}** ${joined(when(note.createdAt), note.edited && 'edited')}\n\n${note.body}`;

function threadEntry(item: Extract<MrTimelineItem, { kind: 'thread' }>): MrEntry {
  const first = item.notes[0];
  const state = item.resolved ? `resolved by ${item.resolvedBy?.name ?? 'someone'}` : '';
  const title = positionText(item.position) || (first ? nameOf(first) : 'Thread');
  const detail = joined(plural(item.notes.length, 'comment'), state, first && oneLine(first.body));
  const mark = item.resolved ? { mark: '✓', tone: 'muted' as const } : { mark: '○', tone: 'warning' as const };
  return { key: item.id, thread: item, discussionId: item.id, row: { title, detail, ...(item.resolvable ? mark : {}) }, body: [`**${title}** ${state}`, ...item.notes.map(said)].join('\n\n') };
}

function entryOf(item: MrTimelineItem): MrEntry {
  if (item.kind === 'thread') return threadEntry(item);
  if (item.kind === 'event') {
    const text = eventLine(item);
    return { key: item.id, row: { title: text, detail: when(item.createdAt), tone: 'muted' }, body: item.body };
  }
  const { note } = item;
  return { key: item.id, note, discussionId: item.discussionId, row: { title: nameOf(note), detail: joined(when(note.createdAt), oneLine(note.body)) }, body: said(note) };
}

export function mrEntries(head: MergeRequestHead, items: readonly MrTimelineItem[]): MrEntry[] {
  const description = { key: 'description', row: { title: 'Description', detail: oneLine(head.description) }, body: head.description || '*No description provided.*' };
  return [description, ...items.map(entryOf)];
}
