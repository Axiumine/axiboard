// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// window.api's members for the agents and the squads that a repository has in its .axiboard-team folder
// (src/main/agents/repository/ipc.ts answers them). They are of the computer alone: no phone has them.

import type { RepositoryAgents, RepositoryItemKind, RepositoryLookItem, RepositoryWritePreview } from '../../../shared/src/agents-repository';
import type { AgentsImported } from '../../../shared/src/remote/dto-agents-squads';

type Failed = { error: string };

export type { RepositoryAgents, RepositoryFinding, RepositoryItem, RepositoryItemKind, RepositoryItemState, RepositoryLookItem, RepositoryWritePreview } from '../../../shared/src/agents-repository';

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
