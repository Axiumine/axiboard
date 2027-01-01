// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Unread and needs-you marks, shared with paired phones.
//
// The marks live in the window (src/renderer/app/shell/activity.ts), which publishes them here
// whenever they change; phones receive them as an event and can ask for them
// when they connect. A phone can mark a session read or unread, and says which
// session it has on screen: a session open on a phone counts as seen, like
// the one open in the window. The terminal interface of Axiboard Server says it
// as a phone does, and is the one who looks there: it has no window.
import { DESKTOP } from '../../shared/src/send-model';
import { fieldsOf, isList } from '../common/unknown-values';
import { byCodeUnit } from './knowledge-text';

const MAX_IDS = 500;

const isId = (id: unknown): id is string => typeof id === 'string' && id.length > 0 && id.length <= 200;

const ids = (list: unknown): string[] => (isList(list) ? [...new Set(list.filter(isId))].slice(-MAX_IDS) : []);

export interface SessionNoticesState {
  ready: string[];
  attention: string[];
}

/** The terminal interface in this process: a client whose device is the computer itself. */
const isTerminal = (client: unknown): boolean => fieldsOf(fieldsOf(client)['device'])['id'] === DESKTOP;

/** Which session each client (a paired phone, a session window) has on its screen. */
function createViewing(emit: (channel: string, ...args: unknown[]) => void) {
  // A client is what it is known by here: a phone's connection, or a session window's name.
  const viewing = new Map<unknown, string>(); // client → the session on its screen

  function viewingIds(): string[] {
    return [...new Set(viewing.values())].sort(byCodeUnit);
  }

  /** Whether a client that `who` picks has the session on its screen. */
  function viewedBy(sessionId: string, who: (client: unknown) => boolean): boolean {
    for (const [client, id] of viewing) if (id === sessionId && who(client)) return true;
    return false;
  }

  /** Tell the window when the set of sessions on a phone screen changes. */
  function changeViewing(change: () => void): void {
    const before = viewingIds().join('\n');
    change();
    const after = viewingIds();
    if (after.join('\n') !== before) emit('remote-viewing', after);
  }

  function setViewing(client: unknown, sessionId: string | null | undefined): boolean {
    changeViewing(() => {
      if (sessionId) viewing.set(client, sessionId);
      else viewing.delete(client);
    });
    return true;
  }

  function clientClosed(client: unknown): void {
    if (viewing.has(client)) setViewing(client, null);
  }

  /** A session changed id: those who had it on screen still do. */
  function follow(oldId: unknown, newId: unknown): void {
    if (typeof newId !== 'string' || !newId || ![...viewing.values()].some((id) => id === oldId)) return;
    changeViewing(() => {
      for (const [client, id] of viewing) if (id === oldId) viewing.set(client, newId);
    });
  }

  return { viewingIds, viewedBy, setViewing, clientClosed, follow };
}

export function createSessionNotices({ emit }: { emit: (channel: string, ...args: unknown[]) => void }) {
  let notices: SessionNoticesState = { ready: [], attention: [] };
  let published = JSON.stringify(notices);
  const { viewingIds, viewedBy, setViewing, clientClosed, follow } = createViewing(emit);

  /** Whether a paired phone has the session on its screen (a session window is a client too). */
  const viewedByPhone = (sessionId: string): boolean => viewedBy(sessionId, (client) => !String(client).startsWith('session-window:'));
  /** `looking`, which asks the windows, or the terminal interface: who has the session in front on this computer. */
  const lookedAt =
    (looking: (sessionId: string) => boolean) =>
    (sessionId: string): boolean =>
      looking(sessionId) || viewedBy(sessionId, isTerminal);

  /** The window's marks changed. Returns whether phones were told. */
  function publish(next?: { ready?: unknown; attention?: unknown } | null): boolean {
    const clean: SessionNoticesState = { ready: ids(next?.ready), attention: ids(next?.attention) };
    const text = JSON.stringify(clean);
    if (text === published) return false;
    notices = clean;
    published = text;
    emit('session-notices-changed', notices);
    return true;
  }

  // The window owns the marks: it applies this and publishes the result.
  function setRead(sessionId: string, read: boolean): boolean {
    emit('remote-mark-read', sessionId, read);
    return true;
  }

  /** A broadcast.js destination: follow sessions whose id changes. */
  function eventSink(channel: string, args: unknown[]): void {
    if (channel !== 'session-detected' && channel !== 'session-forked') return;
    const [oldId, newId] = args;
    follow(oldId, newId);
  }

  return { publish, snapshot: () => notices, setRead, setViewing, clientClosed, viewingIds, viewedByPhone, lookedAt, eventSink };
}
