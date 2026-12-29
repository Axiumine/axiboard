// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a Node Knowledge view needs before it can show: codebase-memory-mcp on the computer, a folder, a graph of it.
import { jobActive, jobText } from '@axiboard/shared/knowledge-model';
import { programTrouble } from '@axiboard/shared/knowledge-program';
import { chooseFolder } from '@axiboard/shared/knowledge-view';
import { baseName } from '@axiboard/shared/overview/paths';
import type { KnowledgeFolder, KnowledgeStatus } from '@axiboard/shared/remote/dto-review';

export type Gate =
  | { kind: 'program'; title: string; text: string }
  | { kind: 'halted'; text: string }
  | { kind: 'no-folder'; text: string }
  | { kind: 'indexing'; text: string; note: string }
  | { kind: 'not-indexed'; folder: KnowledgeFolder; title: string; text: string; failed: string | null }
  | { kind: 'ready'; folder: KnowledgeFolder };

/** The folder the views show: the one picked, else chooseFolder's. */
export function shownFolder(status: KnowledgeStatus, picked: string | undefined): KnowledgeFolder | null {
  const path = chooseFolder(status.folders, picked);
  return status.folders.find((f) => f.path === path) ?? null;
}

const NOT_INDEXED = "Indexing reads the folder's source into a graph of its functions, classes, routes and the calls between them, on the computer.";

/** Only a first index takes the view; a refresh of a graph there leaves it as it is. */
function folderGate(folder: KnowledgeFolder): Gate {
  if (folder.indexed) return { kind: 'ready', folder };
  if (jobActive(folder.job)) {
    const note = 'A large repository takes a minute or two the first time; afterwards only what changed is read again.';
    return { kind: 'indexing', text: `${jobText(folder.job)} ${baseName(folder.path)}`, note };
  }
  const failed = folder.job?.state === 'failed' ? jobText(folder.job) : null;
  return { kind: 'not-indexed', folder, title: `${baseName(folder.path)} has no code graph yet`, text: NOT_INDEXED, failed };
}

/** `anyFolder`: the view shows with a folder that has no graph, as the code graph settings do. */
export function gateOf(status: KnowledgeStatus, picked: string | undefined, anyFolder = false): Gate {
  const trouble = programTrouble(status.binary);
  if (trouble) return { kind: 'program', ...trouble };
  if (status.client.halted) return { kind: 'halted', text: `codebase-memory-mcp keeps stopping. ${status.client.error ?? ''}`.trim() };
  const folder = shownFolder(status, picked);
  if (!folder) return { kind: 'no-folder', text: 'This project has no folder to index yet.' };
  return anyFolder ? { kind: 'ready', folder } : folderGate(folder);
}
