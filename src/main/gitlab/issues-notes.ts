// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// issues-notes.ts — what an issue's notes and awards become in the view: a user's note is a message (who, when,
// its text, what the account may do with it, its reactions), a system note ("added ~12 label", "closed",
// "changed title from …") is an event of the timeline, in words of the view's own. Pure: nothing here asks GitLab.

import { flag, list, num, obj, personOf, str, text } from './issues-common';
import { markdownOf } from './system-note';
import type { Json, Label } from './issues-common';

/** The account that is reading: who it is, whether it administers the server, and its role in the project (10 guest … 50 owner). */
export interface Viewer {
  id: string;
  login: string;
  admin: boolean;
  level: number;
}

export interface Reaction {
  name: string;
  count: number;
  mine: boolean;
  /** The id of the viewer's own award, which taking it back needs. */
  mineId: string | null;
  users: string[];
}

export interface Message {
  kind: 'comment';
  id: string;
  url: string;
  author: string;
  authorName: string;
  avatar: string | null;
  body: string;
  createdAt: string | null;
  editedAt: string | null;
  mine: boolean;
  internal: boolean;
  can: { update: boolean; delete: boolean; react: boolean };
  reactions: Reaction[];
}

export interface TimelineEvent {
  kind: 'event';
  type: string;
  actor: string;
  createdAt: string | null;
  subject?: string;
  message?: string;
  from?: string;
  to?: string;
  labels?: { name: string; color: string }[];
}

/** The role of a maintainer: who may edit and delete what others wrote. */
const MAINTAINER = 40;

/** Awards grouped by emoji, in the order each first came; the viewer's own ones marked. */
export function reactionsOf(awards: unknown, viewer: Viewer | null): Reaction[] {
  const groups = new Map<string, Reaction>();
  for (const value of list(awards)) {
    const award = obj(value);
    const name = str(award.name);
    if (!name) continue;
    const group = groups.get(name) ?? { name, count: 0, mine: false, mineId: null, users: [] };
    const user = obj(award.user);
    const mine = !!viewer && String(num(user.id)) === viewer.id;
    group.count++;
    group.users.push(str(user.username));
    if (mine) Object.assign(group, { mine: true, mineId: String(num(award.id)) });
    groups.set(name, group);
  }
  return [...groups.values()];
}

/** Whether the viewer may change what `authorId` wrote. */
export function mayEdit(viewer: Viewer | null, authorId: string): boolean {
  return !!viewer && (viewer.id === authorId || viewer.admin || viewer.level >= MAINTAINER);
}

/** What a message is read with besides its source: its address, the account reading and the reactions it has. */
export interface MessageContext {
  url: string;
  viewer: Viewer | null;
  reactions: Reaction[];
}

/** A user's note, or the issue's own description, as a message of the view. */
export function messageOf(host: string, id: string, source: Json, context: MessageContext): Message {
  const { url, viewer, reactions } = context;
  const author = personOf(host, source.author);
  const created = text(source.created_at);
  const updated = text(source.updated_at);
  const edit = mayEdit(viewer, author.id);
  return {
    kind: 'comment',
    id,
    url,
    author: author.login,
    authorName: author.name,
    avatar: author.avatar,
    body: str(source.body),
    createdAt: created,
    editedAt: updated && updated !== created ? updated : null,
    mine: !!viewer && viewer.id === author.id,
    internal: flag(source.internal) || flag(source.confidential),
    can: { update: edit, delete: edit, react: !!viewer },
    reactions,
  };
}

/** The words of a system note without its markup: links keep their text, emphasis goes. */
export function plain(body: string): string {
  return body
    .replace(/]\([^)]*\)/g, '')
    .replace(/[[*`]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Whether a system note names labels, which the view needs to look up before it is read. */
export const namesLabels = (body: string): boolean => /~\d+/.test(body);

type Make = (type: string, extra?: Partial<TimelineEvent>) => TimelineEvent;

const idsIn = (words: string): string[] => words.match(/\d+/g) ?? [];
const namesIn = (words: string): string => (words.match(/@[\w.-]+/g) ?? []).map((name) => name.slice(1)).join(', ');

function labelsOf(words: string, known: Map<string, Label>): { name: string; color: string }[] {
  return idsIn(words).map((id) => {
    const label = known.get(id);
    return { name: label?.name ?? 'a label', color: label?.color ?? '' };
  });
}

/** What comes before and after the word that turns a note to the second thing it says ("added ~1 label and removed ~2 label"). */
function halves(body: string, first: string, second: string): [string, string] {
  const at = body.indexOf(second);
  const before = at < 0 ? body : body.slice(0, at);
  return [before.startsWith(first) ? before : '', at < 0 ? '' : body.slice(at)];
}

function labelEvents(body: string, known: Map<string, Label>, make: Make): TimelineEvent[] {
  const [added, removed] = halves(body, 'added ~', 'removed ~');
  const events: TimelineEvent[] = [];
  if (added) events.push(make('labeled', { labels: labelsOf(added, known) }));
  if (removed) events.push(make('unlabeled', { labels: labelsOf(removed, known) }));
  return events;
}

function peopleEvents(body: string, make: Make): TimelineEvent[] {
  const [assigned, unassigned] = halves(body, 'assigned to @', 'unassigned @');
  const events: TimelineEvent[] = [];
  if (assigned) events.push(make('assigned', { subject: namesIn(assigned) }));
  if (unassigned) events.push(make('unassigned', { subject: namesIn(unassigned) }));
  return events;
}

const MILESTONE_TO = 'changed milestone to ';

function milestoneEvent(body: string, make: Make): TimelineEvent | null {
  if (body.startsWith('removed milestone')) return make('demilestoned');
  if (!body.startsWith(MILESTONE_TO)) return null;
  const named = body.slice(MILESTONE_TO.length).startsWith('%"') ? body.slice(MILESTONE_TO.length + 2).split('"')[0] : '';
  return make('milestoned', { subject: named || 'a milestone' });
}

/** The system notes whose first words say what they are: the type, and the field the rest of the note goes in. */
const PREFIXES: [prefix: string, type: string, field: 'subject' | 'message' | null][] = [
  ['reopened', 'reopened', null],
  ['locked the discussion', 'locked', null],
  ['unlocked the discussion', 'unlocked', null],
  ['marked this issue as confidential', 'confidential', null],
  ['made this issue visible to everyone', 'public', null],
  // What GitLab 19 writes for the same two notes.
  ['made the item confidential', 'confidential', null],
  ['made the item visible to everyone', 'public', null],
  ['changed the description', 'described', null],
  ['removed due date', 'undue', null],
  ['changed due date to ', 'due', 'subject'],
  ['mentioned in ', 'referenced', 'subject'],
  ['closed via ', 'closed', 'message'],
];

const TITLE_FROM = 'changed title from **';

/** A renamed title: the old and the new one, from the note's own markup (`changed title from **a** to **b**`). */
function renamed(raw: string, make: Make): TimelineEvent | null {
  if (!raw.startsWith(TITLE_FROM) || !raw.endsWith('**')) return null;
  const [from = '', ...to] = raw.slice(TITLE_FROM.length, -2).split('** to **');
  return to.length ? make('renamed', { from, to: to.join('** to **') }) : null;
}

function simpleEvent(raw: string, body: string, make: Make): TimelineEvent | null {
  if (body === 'closed') return make('closed');
  const found = PREFIXES.find(([prefix]) => body.startsWith(prefix));
  if (found) return make(found[1], found[2] ? { [found[2]]: body.slice(found[0].length) } : {});
  return renamed(raw, make);
}

/** One system note as events of the timeline: a note may say several things (a label added and another removed). */
export function eventsOf(host: string, note: Json, known: Map<string, Label>): TimelineEvent[] {
  const raw = markdownOf(str(note.body));
  const body = plain(raw);
  const actor = personOf(host, note.author).login;
  const createdAt = text(note.created_at);
  const make: Make = (type, extra = {}) => ({ kind: 'event', type, actor, createdAt, ...extra });
  const found = [...labelEvents(body, known, make), ...peopleEvents(body, make)];
  const other = milestoneEvent(body, make) ?? simpleEvent(raw, body, make);
  if (other) found.push(other);
  return found.length ? found : [make('system', { message: body })];
}
