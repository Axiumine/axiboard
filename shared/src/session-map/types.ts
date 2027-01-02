// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the session map is made of: the sessions, the questions they asked agents, and the files and pages that came out of them.
import type { RowState } from '../session-state-word';

/** How a session came from another: it started it, it was carried on in it, or an agent was asked about it. */
type MapLink = 'started' | 'continued' | 'asked';

/** Who started a session that no session did. */
type MapOrigin = { kind: 'user' | 'phone' | 'voice' | 'terminal' | 'schedule' | 'app'; name: string };

interface MapSession {
  id: string;
  title: string;
  project: { id: string | null; name: string };
  state: RowState;
  track: string | null;
  agent: { id: string | null; name: string } | null;
  squad: string | null;
  cli: string;
  model: string | null;
  /** When it began and when it last moved, in milliseconds. */
  startedAt: number | null;
  at: number | null;
  messages: number;
  /** Tokens, and bytes: null when it is not known. */
  context: number | null;
  memory: number | null;
  pullRequest: number | null;
  /** `title`: what is still known of one that is in no list. */
  from: { sessionId: string; link: MapLink; title?: string | undefined } | null;
  origin: MapOrigin;
}

/** A question to an agent (ask_agent): it opens no session. */
interface MapQuestion {
  id: string;
  sessionId: string;
  agent: { id: string | null; name: string };
  cli: string;
  text: string;
  at: number;
  outcome: 'waiting' | 'answered' | 'failed';
}

/** What a session made: a file, a document to read, a page it serves. */
interface MapThing {
  id: string;
  sessionId: string;
  /** 'more' stands for the files left out of a session that wrote many. */
  kind: 'file' | 'document' | 'page' | 'more';
  name: string;
  /** The path of the file, or the address of the page; '' for 'more'. */
  place: string;
  note: string;
  at: number | null;
}

type MapNode = { kind: 'session'; id: string; owner: MapSession; children: MapNode[] } | { kind: 'question'; id: string; owner: MapSession; question: MapQuestion; children: MapNode[] } | { kind: 'thing'; id: string; owner: MapSession; thing: MapThing; children: MapNode[] };

/** What the lists of sessions do not say, by the id of the session. */
interface SessionMapAnswer {
  questions: MapQuestion[];
  things: MapThing[];
  /** What a session came from, when no session started it: the one it continues, or the one it was asked from. */
  from: Record<string, { sessionId: string; link: MapLink }>;
  models: Record<string, string>;
  /** The titles of the sessions that are in no list any more. */
  titles: Record<string, string>;
}

export type { MapLink, MapNode, MapOrigin, MapQuestion, MapSession, MapThing, SessionMapAnswer };
