// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// window.api's members for the agents and the squads that a repository has in its .axiboard-team folder
// (src/main/agents/repository/ipc.ts answers them). They are of the computer alone: no phone has them.

import type { AgentPackageFile } from '../../../shared/src/remote/dto-agents-package';
import type { AgentsImported, AgentsImportItem } from '../../../shared/src/remote/dto-agents-squads';

type Failed = { error: string };

export type RepositoryItemKind = AgentsImportItem['what'];

/**
 * How a file of the repository and what is here stand:
 * - `new`: nobody here follows it, and nobody has its name.
 * - `another`: nobody here follows it, and an agent or a squad that is here, one of the catalog too, has its name.
 * - `same`: nothing changed since the last import or write, or the two say the same.
 * - `changedThere`, `changedHere`, `changedBoth`: who changed since then.
 * - `gone`: one that is here follows a file that the folder no longer has.
 * - `unreadable`: `reason` says why.
 */
export type RepositoryItemState = 'new' | 'another' | 'same' | 'changedThere' | 'changedHere' | 'changedBoth' | 'gone' | 'unreadable';

export interface RepositoryItem {
  what: RepositoryItemKind;
  /** What the repository calls it: the name of its folder, or of its file. */
  id: string;
  name: string;
  state: RepositoryItemState;
  /** Why it cannot be read; '' when it can. */
  reason: string;
  /**
   * The one that follows it, or with `another` the one that has its name: its id is a profile's, `catalog:<id>` for one
   * of the catalog that is nobody's yet, or a squad's. A squad is always approved. null when there is none.
   */
  here: { id: string; name: string; approved: boolean } | null;
}

export interface RepositoryAgents {
  /** What the other calls take: the address of the repository without credentials, or its path. */
  repository: string;
  name: string;
  /** The working copy that is read and written, and its branch: '' on none, and outside git. */
  folder: string;
  branch: string;
  projectIds: string[];
  /** Those of its team folder, and those here that follow one it no longer has. A repository with none can be written to. */
  items: RepositoryItem[];
  /** Why none of it is read: the folder does not answer, or its team folder is a link. '' when it is read. */
  problem: string;
}

export interface RepositoryLookItem extends AgentsImportItem {
  /** The same files as they are here now, to compare; none for a new one. */
  before: AgentPackageFile[];
}

/** What an import would bring. The one that was asked for is first; the agents and squads that a squad needs follow. */
export interface RepositoryLook {
  /** What importRepositoryItem takes: only what was shown is imported. */
  token: string;
  folder: string;
  branch: string;
  items: RepositoryLookItem[];
}

export interface RepositoryImported extends AgentsImported {
  /** The id here of the one that was asked for: a profile's, whose page has Approve, or a squad's. */
  id: string;
}

/** Something found in the texts that would be written, by file. */
export interface RepositoryFinding {
  file: string;
  what: string;
  count: number;
}

/** What a write would put in the working copy. Its paths start from the root of it. */
export interface RepositoryWritePreview {
  /** What writeRepositoryFiles takes; null when something stops it. */
  token: string | null;
  folder: string;
  branch: string;
  /** Those that are new or change; `before` is null for a new one. None when the folder says it already. */
  files: (AgentPackageFile & { before: string | null })[];
  /** Those that go. */
  removed: string[];
  /** While there is one, nothing can be written: the agent is to be corrected first. */
  stops: RepositoryFinding[];
  /** To look at, as an email address. */
  warnings: RepositoryFinding[];
  notes: string[];
}

export interface RepositoryWritten {
  folder: string;
  /** How many were written or taken out. */
  files: number;
  /** A project that has this very folder, whose Changes show them; null when they have only another copy of the repository, or a folder inside. */
  projectId: string | null;
}

export interface RepositoryAgentsApi {
  /** Reads the team folder of every repository of the projects. It writes nothing. */
  getRepositoryAgents(): Promise<RepositoryAgents[] | Failed>;
  /** Shows what an import would bring. With `replace`, one that is here with the same name is changed; else it comes in as a new one. */
  lookAtRepositoryItem(repository: string, what: RepositoryItemKind, id: string, replace: boolean): Promise<RepositoryLook | Failed>;
  importRepositoryItem(token: string): Promise<RepositoryImported | Failed>;
  /** Shows what a write of an agent or of a squad, by its id here, would put in the working copy. */
  previewRepositoryWrite(repository: string, what: RepositoryItemKind, id: string): Promise<RepositoryWritePreview | Failed>;
  /** Writes the files that were shown. It makes no commit. */
  writeRepositoryFiles(token: string): Promise<({ ok: true } & RepositoryWritten) | Failed>;
  /** The agent or the squad stays here, and its files stay there. */
  stopFollowingRepository(what: RepositoryItemKind, id: string): Promise<{ ok: true } | Failed>;
}
