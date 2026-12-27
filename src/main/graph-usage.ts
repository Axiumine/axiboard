// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// graph-usage.ts: how much disk each code graph of codebase-memory-mcp (CBM)
// takes and whose it is, for the Task Manager's disk side, and the deletes and
// re-indexes asked for there.
//
// CBM keeps one graph per folder for every program of the computer, not only
// for Axiboard, and keeps it when the folder goes: graphs of removed worktrees
// pile up. knowledge.ts forgets the ones of a project's own folders; here all
// of them are listed, each with its state:
//   project  a project has the folder, or a folder around it
//   loose    the folder is there (or on a disk that is not), in no project
//   gone     the folder is no longer on this computer
//
// As in disk-usage.ts, get() never waits: it answers with what it has and says
// whether it is measuring. A delete lists the graphs again first, and leaves
// alone the ones whose state is not the one the user was shown.

import { existsSync, realpathSync } from 'node:fs';
import { resolve, win32 } from 'node:path';
import { isWithin } from './disk-usage';
import type { CbmCaller, GraphError, GraphProject, GraphUsageAnswer, GraphUsageOptions, GraphUsageService, ListedGraph, OwnedGraph, ReindexResult, RemoveResult } from './graph-usage-types';
import type { IpcMainLike } from './ipc/handler-types';
import { codeOf, fieldsOf, messageOf, isList } from '../common/unknown-values';

// This file stays CommonJS (see graph-usage-types.d.ts).
declare const module: { exports: unknown };

type Exists = (p: string) => boolean;

const MAX_AGE_MS = 5 * 60 * 1000;
const PAGE = 500;
const STATES = new Set<unknown>(['project', 'loose', 'gone']);
const NOT_A_PROJECTS = "This graph is not of a project's folder";
// Where a computer puts disks and cloud drives that can be away for a while.
const VOLUMES = [/^\/Volumes\/[^/]+/, /^\/mnt\/[^/]+/, /^\/(?:run\/)?media\/[^/]+\/[^/]+/, /^\/.+\/Library\/CloudStorage\/[^/]+/];

const isText = (value: unknown): value is string => typeof value === 'string';

function realOrResolved(p: string): string {
  try {
    return realpathSync(p);
  } catch {
    return resolve(p);
  }
}

/** Whether a folder is on a disk (or a cloud drive) that is not there now: it may come back. */
function onMissingVolume(folder: string, exists: Exists, platform: string): boolean {
  if (platform === 'win32') return !exists(win32.parse(folder).root);
  return VOLUMES.some((volume) => {
    const [mount] = volume.exec(folder) ?? [];
    return mount !== undefined && !exists(mount);
  });
}

interface ProjectFolder {
  project: GraphProject;
  folder: string;
  real: string;
}

/** The project folder `real` is, or else the closest one around it. */
function closest(folders: ProjectFolder[], real: string): ProjectFolder | undefined {
  return folders.filter((f) => isWithin(real, f.real)).sort((a, b) => b.real.length - a.real.length)[0];
}

/** Each graph with its size and whose it is, the largest first. */
function ownGraphs(graphs: ListedGraph[], projects: GraphProject[], { exists = existsSync, platform = process.platform }: { exists?: Exists; platform?: string } = {}): OwnedGraph[] {
  const folders = projects.flatMap((project) => [project.root, ...(project.folders ?? [])].map((folder): ProjectFolder => ({ project, folder, real: realOrResolved(folder) })));
  const own = (graph: ListedGraph & { root_path: string }): OwnedGraph => {
    const real = realOrResolved(graph.root_path);
    const around = closest(folders, real);
    const exact = around?.real === real;
    const away = !exact && !exists(graph.root_path);
    const base = { name: graph.name, path: graph.root_path, bytes: graph.size_bytes ?? 0 };
    if (around && !away) {
      return { ...base, state: 'project', projectId: around.project.id, projectName: around.project.name, folder: exact ? around.folder : null };
    }
    const gone = away && !onMissingVolume(graph.root_path, exists, platform);
    return { ...base, state: gone ? 'gone' : 'loose', projectId: null, projectName: null, folder: null };
  };
  return graphs
    .filter((graph): graph is ListedGraph & { root_path: string } => Boolean(graph.root_path))
    .map(own)
    .sort((a, b) => b.bytes - a.bytes || a.name.localeCompare(b.name));
}

/** A graph of CBM's answer, with the fields of it that are what they should be. */
function listedGraph(value: unknown): ListedGraph {
  const { name, root_path: folder, size_bytes: bytes } = fieldsOf(value);
  return { name: isText(name) ? name : '', ...(isText(folder) ? { root_path: folder } : {}), ...(typeof bytes === 'number' ? { size_bytes: bytes } : {}) };
}

/** Every graph CBM has, with its size. */
async function listGraphs(client: CbmCaller): Promise<ListedGraph[]> {
  const out: ListedGraph[] = [];
  for (let offset = 0; ; offset = out.length) {
    // include_details is what CBM 0.12 called detail: 'stats'; the client sends the one its CBM knows.
    const page = fieldsOf(await client.call('list_projects', { limit: PAGE, offset, detail: 'stats', include_details: true }));
    const graphs = (isList(page.projects) ? page.projects : []).map(listedGraph);
    out.push(...graphs);
    if (!page.has_more || !graphs.length) return out;
  }
}

/** See the top of the file. */
class GraphUsage implements GraphUsageService {
  private readonly options: GraphUsageOptions;
  private readonly now: () => number;
  private readonly maxAgeMs: number;
  private graphs: OwnedGraph[] | null = null;
  private error: GraphError | null = null;
  private measuredAt = 0;
  private running: Promise<void> | null = null;

  constructor(options: GraphUsageOptions) {
    this.options = options;
    this.now = options.now ?? Date.now;
    this.maxAgeMs = options.maxAgeMs ?? MAX_AGE_MS;
  }

  get({ force = false }: { force?: boolean } = {}): GraphUsageAnswer {
    const old = !this.measuredAt || this.now() - this.measuredAt > this.maxAgeMs;
    if (!this.running && (force || old)) this.measureAgain();
    return {
      ok: true,
      measuring: this.running !== null,
      measuredAt: this.measuredAt || null,
      graphs: this.graphs,
      totalBytes: this.graphs ? this.graphs.reduce((sum, graph) => sum + graph.bytes, 0) : null,
      error: this.error,
    };
  }

  /** Delete the graphs of these names that are (still) in `state`, the one the user was shown. */
  async remove(state: unknown, names: unknown): Promise<RemoveResult> {
    if (!STATES.has(state) || !isList(names) || !names.length || !names.every(isText)) {
      return { ok: false, error: 'Pick the graphs to delete' };
    }
    let current: OwnedGraph[];
    try {
      current = await this.list();
    } catch (err) {
      return { ok: false, error: messageOf(err) };
    }
    const asked = current.filter((graph) => graph.state === state && names.includes(graph.name));
    const found = new Set(asked.map((graph) => graph.name));
    return this.removeAll(
      asked,
      names.filter((name) => !found.has(name)),
    );
  }

  /** Index the folder of a project's graph again; resolves when CBM is done. */
  async reindex(name: unknown): Promise<ReindexResult> {
    const graph = this.graphs?.find((g) => g.name === name);
    if (!graph?.projectId || !graph.folder) return { ok: false, error: NOT_A_PROJECTS };
    try {
      const { job } = await this.options.knowledge.index(graph.projectId, graph.folder, { wait: true });
      if (job?.state !== 'succeeded') return { ok: false, error: job?.error ?? 'The folder could not be indexed' };
    } catch (err) {
      return { ok: false, error: messageOf(err) };
    }
    this.measureAgain();
    return { ok: true };
  }

  /** For tests and callers that can wait: resolves when no measurement runs. */
  idle(): Promise<void> {
    return this.running ?? Promise.resolve();
  }

  private async list(): Promise<OwnedGraph[]> {
    return ownGraphs(await listGraphs(this.options.client), this.options.listProjects());
  }

  private async measure(): Promise<void> {
    try {
      this.graphs = await this.list();
      this.error = null;
    } catch (err) {
      this.error = { code: codeOf(err) ?? null, message: messageOf(err) };
    }
    this.measuredAt = this.now();
  }

  /** Measure after what runs now, if anything: its list may be older than a change just made. */
  private measureAgain(): void {
    const next = this.idle().then(() => this.measure());
    this.running = next;
    void next.then(() => {
      if (this.running === next) this.running = null;
    });
  }

  /** The graph Axiboard made of a project's folder goes as from its Node Knowledge tab; any other, from CBM. */
  private async removeOne({ projectId, folder, name }: OwnedGraph): Promise<void> {
    const { client, knowledge } = this.options;
    if (projectId && folder && knowledge.settingsFor(projectId).names[folder] === name) await knowledge.deleteIndex(projectId, folder);
    else await client.call('delete_project', { project: name });
  }

  private async removeAll(asked: OwnedGraph[], skipped: string[]): Promise<RemoveResult> {
    const result = { ok: true as const, deleted: [] as string[], freedBytes: 0, failed: [] as { name: string; error: string }[], skipped };
    for (const graph of asked) {
      try {
        await this.removeOne(graph);
        result.deleted.push(graph.name);
        result.freedBytes += graph.bytes;
      } catch (err) {
        this.options.log?.warn?.('[graph-usage] the graph stays', graph.name, messageOf(err));
        result.failed.push({ name: graph.name, error: messageOf(err) });
      }
    }
    this.graphs = this.graphs?.filter((graph) => !result.deleted.includes(graph.name)) ?? null;
    this.measureAgain();
    return result;
  }
}

const createGraphUsage = (options: GraphUsageOptions): GraphUsageService => new GraphUsage(options);

/** What the Task Manager asks for, from a window or from a paired phone (remote-process-usage.ts checks what a phone sends). */
function registerGraphUsage(ipcMain: IpcMainLike, options: GraphUsageOptions): void {
  const usage = createGraphUsage(options);
  ipcMain.handle('get-graph-usage', (_event: unknown, force: unknown) => usage.get({ force: force === true }));
  ipcMain.handle('delete-graphs', (_event: unknown, state: unknown, names: unknown) => usage.remove(state, names));
  ipcMain.handle('reindex-graph', (_event: unknown, name: unknown) => usage.reindex(name));
}

module.exports = { createGraphUsage, registerGraphUsage, ownGraphs, onMissingVolume };
