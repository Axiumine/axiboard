// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How far a session may read of the others: its squad, its project or every
// project, as the user chose in Settings › CLIs & sessions (agentSessionsRead). This is
// what the tools show, not a wall: the transcripts are files of the user's, and
// a session with a shell can open them. It keeps what is said in one project
// out of the work of another unless the user wants it there.

export type ReadLevel = 'squad' | 'project' | 'all';

/** The level a saved setting means: the narrowest for anything that is not one. */
export const levelOf = (saved: unknown): ReadLevel => (saved === 'project' || saved === 'all' ? saved : 'squad');

interface ReadScopeDeps {
  squadOf: (sessionId: string) => string | null | undefined;
  projectOf: (sessionId: string) => string | null | undefined;
  /** Whether Axiboard knows the session, open or ended. */
  exists: (sessionId: string) => boolean;
  levelOf: (callerId: string) => ReadLevel;
  /** Whether the user gave the caller this session to read when they started it: a review of the harness (activity/review.ts), or a continuation of it. */
  isGiven?: (callerId: string, id: string) => boolean;
}

const WHERE = 'The user decides what sessions can read in Settings › CLIs & sessions.';
export const OWN_PROJECT_ONLY = `Sessions can look at their own project only. ${WHERE}`;
const NOT_READABLE: Record<ReadLevel, string> = {
  squad: `That session is not in your squad. ${WHERE}`,
  project: `That session is not in your project. ${WHERE}`,
  all: 'There is no session with this id.',
};

export class ReadScope {
  private readonly deps: ReadScopeDeps;

  constructor(deps: ReadScopeDeps) {
    this.deps = deps;
  }

  level(callerId: string): ReadLevel {
    return this.deps.levelOf(callerId);
  }

  private sameSquad(callerId: string, id: string): boolean {
    const squad = this.deps.squadOf(callerId);
    return id === callerId || (!!squad && this.deps.squadOf(id) === squad);
  }

  private sameProject(callerId: string, id: string): boolean {
    const project = this.deps.projectOf(callerId);
    return !!project && this.deps.projectOf(id) === project;
  }

  /** Whether a session may read what was said in another. */
  mayRead(callerId: string, id: string): boolean {
    if (this.sameSquad(callerId, id) || this.deps.isGiven?.(callerId, id)) return true;
    const level = this.level(callerId);
    if (level === 'all') return this.deps.exists(id);
    return level === 'project' && this.sameProject(callerId, id);
  }

  /**
   * The id to read of a session the caller named `givenId`, which is `id` now; null when it may read neither. One
   * that was given it under `givenId` and not under `id` had it given after the change: it reads what it was given,
   * which for a branch or an accepted plan is another conversation than the one under `id`.
   */
  idToRead(callerId: string, givenId: string, id: string): string | null {
    const { isGiven } = this.deps;
    if (isGiven?.(callerId, givenId) && !isGiven(callerId, id)) return givenId;
    return this.mayRead(callerId, id) ? id : null;
  }

  /** Whether it may read every session of a project, also one that is in no list any more: Claude Code has deleted its transcript. */
  mayReadProject(callerId: string, projectId: string | null): boolean {
    return this.level(callerId) !== 'squad' && this.mayLookInto(callerId, projectId);
  }

  /** Whether it may see a session's title: also without reading it, as in the list of its own project. */
  mayName(callerId: string, id: string): boolean {
    return this.sameProject(callerId, id) || this.mayRead(callerId, id);
  }

  /** Whether it may look into a project: its sessions' titles, its schedules. */
  mayLookInto(callerId: string, projectId: string | null | undefined): boolean {
    return this.level(callerId) === 'all' || (!!projectId && this.deps.projectOf(callerId) === projectId);
  }

  /** Why it may not read a session, in words for the agent. */
  refusal(callerId: string): string {
    return NOT_READABLE[this.level(callerId)];
  }
}

/** What the tools that read ask of a scope: a session's (above), or that of an app outside Axiboard (external/client-view.ts). */
export type ScopeRules = Pick<ReadScope, 'level' | 'mayRead' | 'idToRead' | 'mayReadProject' | 'mayName' | 'mayLookInto' | 'refusal'>;

/** What says which sessions a session was given to read (activity/store.ts). */
interface GivenSource {
  activity: () => { service: { store: { reviewed(sessionId: string): string[]; continuedFrom(sessionId: string): string[] } } };
}

/** Whether the user gave a session another to read, when they started it: as a review of the harness, or to continue that one. */
export function isGivenBy(app: GivenSource | undefined, callerId: string, id: string): boolean {
  if (!app) return false;
  const { store } = app.activity().service;
  return store.reviewed(callerId).includes(id) || store.continuedFrom(callerId).includes(id);
}
