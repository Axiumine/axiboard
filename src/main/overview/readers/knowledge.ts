// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The code graphs of the project's folders: how each one is, and what they say of the code. The app's own service answers
// (knowledge.ts), as it does for the Node Knowledge tab. A graph is the same until its folder is indexed again.
import path from 'node:path';
import { architectureModel, indexSummary } from '../../../../shared/src/knowledge-model';
import { programTrouble } from '../../../../shared/src/knowledge-program';
import type { ArchitectureSource, FolderCode, GraphFolder, GraphsSource } from '../../../../shared/src/overview/sources-knowledge';
import type { KnFolderStatus, KnStatus } from '../../../common/ipc/knowledge-api';
import { isRecord, messageOf } from '../../../common/unknown-values';
import { mapLimit } from '../../disk-usage';
import { GRAPHS_CHANGED, type GraphStatus } from '../graph-status';
import { SourceError, type Answered, type OverviewProject, type ReadTools, type SourceReader } from '../reading';

/** What the two readers have in common: the program works by itself, and the app says when a graph changed. */
const GRAPHS = { kind: 'heavy', isElsewhere: true, maxAge: Infinity, events: [GRAPHS_CHANGED] } as const;

const PROJECT_FOLDER = 'Project folder';
const nameOf = ({ path: folder, mode }: KnFolderStatus): string => (mode === 'project' ? PROJECT_FOLDER : path.basename(folder));

/** Why there can be no graph on this computer; null when the program is there. */
function missingIn({ binary = {} }: KnStatus): Extract<Answered<never>, { missing: string }> | null {
  const trouble = programTrouble(binary);
  return trouble && { missing: trouble.title, act: { label: 'Open Node Knowledge', action: { op: 'open-tab', tab: 'knowledge' } } };
}

// --- How the graphs are ---

function graphFolder(folder: KnFolderStatus): GraphFolder {
  const { indexed, index, job, error } = folder;
  const { nodes, edges, indexedAt, gaps } = indexSummary(index);
  return {
    path: folder.path,
    name: nameOf(folder),
    graph: indexed && isRecord(index) ? { nodes, links: edges, indexedAt, leftOut: gaps.files, inPart: gaps.partial, unreadable: gaps.unusable } : null,
    job: job ? { state: job.state, ...(job.kind && { kind: job.kind }), ...(job.error && { error: job.error }) } : null,
    ...(indexed && !isRecord(index) && { unread: typeof error === 'string' && error ? error : 'codebase-memory-mcp did not say how it is.' }),
  };
}

/** The folders of a project that never had a graph, in the order of the tab. */
const unusedFolders = ({ root, folders }: OverviewProject): GraphFolder[] => [{ path: root, name: PROJECT_FOLDER, graph: null, job: null }, ...folders.filter((folder) => folder !== root).map((folder) => ({ path: folder, name: path.basename(folder), graph: null, job: null }))];

export function graphsReader(statusOf: GraphStatus['of']): SourceReader<GraphsSource, 'heavy'> {
  return {
    ...GRAPHS,
    async read(project) {
      const status = await statusOf(project.id);
      if (!status) return { value: { folders: unusedFolders(project) } };
      const folders = (status.folders ?? []).map(graphFolder);
      return missingIn(status) ?? { value: { folders }, failures: folders.flatMap(({ unread }) => (unread ? new SourceError(unread) : [])) };
    },
  };
}

// --- What the graphs say ---

/** The folders whose graph is read: each graph once, and no worktree of a folder that has its graph too. */
function readFolders({ folders = [] }: KnStatus): KnFolderStatus[] {
  const withGraph = folders.filter(({ indexed }) => indexed);
  const isCopy = ({ path: own, mode, sourcePath }: KnFolderStatus): boolean => mode === 'worktree' && !!sourcePath && withGraph.some((folder) => folder.path !== own && path.resolve(folder.path) === path.resolve(sourcePath));
  return withGraph.filter((folder, index) => !isCopy(folder) && withGraph.findIndex(({ name }) => name === folder.name) === index);
}

const countIn = (value: unknown): number => Number(value) || 0;

function folderCode(folder: KnFolderStatus, of: string, answer: unknown): FolderCode {
  const rowsOf = (section: string): Record<string, unknown>[] => architectureModel(answer).sections.find(({ id }) => id === section)?.rows ?? [];
  return {
    path: folder.path,
    name: nameOf(folder),
    of,
    languages: rowsOf('languages').map(({ language, files }) => ({ language: String(language), files: countIn(files) })),
    called: rowsOf('hotspots').map(({ qn, fan_in: callers }) => ({ name: String(qn), callers: countIn(callers) })),
  };
}

const AT_ONCE = 2;

/** What the graph of a folder says; with `before`, what it said, when it was not indexed since or cannot be read now. */
async function readCode(project: OverviewProject, folder: KnFolderStatus, { ask, before }: Pick<ReadTools, 'ask'> & { before: FolderCode | undefined }): Promise<{ code?: FolderCode; failure?: unknown }> {
  const of = `${folder.name ?? ''} ${folder.index?.indexed_at ?? ''}`;
  if (before?.of === of) return { code: before };
  try {
    return { code: folderCode(folder, of, await ask('knowledge-query', project.id, folder.path, 'get_architecture', { aspects: ['overview'] })) };
  } catch (failure) {
    return { failure, ...(before && { code: before }) };
  }
}

export function architectureReader(statusOf: GraphStatus['of']): SourceReader<ArchitectureSource, 'heavy'> {
  return {
    ...GRAPHS,
    async read(project, { ask, last }) {
      const status = await statusOf(project.id);
      if (!status) return { value: { folders: [], unread: [] } };
      const missing = missingIn(status);
      if (missing) return missing;
      const read = await mapLimit(readFolders(status), AT_ONCE, async (folder) => ({
        folder,
        ...(await readCode(project, folder, { ask, before: last?.value.folders.find(({ path: one }) => one === folder.path) })),
      }));
      const failed = read.filter(({ failure }) => failure);
      const first = failed.at(0);
      // None could be read: what they said before stays on screen, with its time.
      if (first && failed.length === read.length) throw first.failure;
      return {
        value: {
          folders: read.flatMap(({ code }) => code ?? []),
          unread: failed.map(({ folder, failure }) => ({ path: folder.path, name: nameOf(folder), message: messageOf(failure) })),
        },
        failures: failed.map(({ failure }) => failure),
      };
    },
  };
}
