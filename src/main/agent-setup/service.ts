// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Warns when what a project's agents run has changed: local.sh, .mcp.json, hooks
// and plugins of its folders. Nothing polls and nothing watches the disk: the
// project of a session is checked at its first output, when a turn ends and when
// the process exits, at most once in a while. What the user saves from the app is
// accepted as it is written (own-writes.ts). With the switch off (Settings ›
// Features) nothing is read and nothing is kept.
import path from 'path';
import type { Database } from 'better-sqlite3';
import { codeOf, fieldOf, isList } from '../../common/unknown-values';
import { isInside, realOrResolved } from '../real-path';
import { acceptWrite, baselineOf, lookAt } from './folder-state';
import { createSetupReader, setupFolders, SETUP_FILES } from './read';
import type { SetupReader } from './read';
import { createSetupStore, setupHash } from './store';
import type { SetupFile, SetupStore } from './store';

/** The least time between two checks of one project. */
const GAP_MS = 5000;
const SETTING = 'warnAgentSetup';

export interface SetupProject {
  id: string;
  name: string;
  root: string;
}

export interface AgentSetupDeps {
  database: Database;
  /** Where the key of the fingerprints is. */
  dataDir: string;
  projects: {
    byId(projectId: string): SetupProject | null | undefined;
    /** The folders attached to it, beside its own. */
    folders(projectId: string): string[];
  };
  isOn(): boolean;
  /** The project a session is filed in, else the one its folder is in. */
  projectOf(sessionId: string): string | null;
  /** The files that changed, by their path from the project's folder. */
  tell(sessionId: string, project: SetupProject, files: string[]): void;
  log: { warn(message: string): void };
}

interface Paced {
  checkedAt: number;
  /** The last session that asked: the warning opens it. */
  sessionId: string;
  timer?: ReturnType<typeof setTimeout>;
}

/** A write is of a folder when a written file lies in it, or one it is looked at for leads to it. */
function isTouched(folder: string, files: Map<string, SetupFile>, written: readonly string[]): boolean {
  const real = realOrResolved(folder);
  if (written.some(file => isInside(file, real))) return true;
  return [...SETUP_FILES, ...files.keys()].some(name => written.includes(realOrResolved(path.join(folder, name))));
}

export class AgentSetup {
  readonly #deps: AgentSetupDeps;
  readonly #store: SetupStore;
  /** The sessions heard of, with their project: one that ends may be known no more. */
  readonly #sessions = new Map<string, string | null>();
  readonly #paced = new Map<string, Paced>();
  #reader: SetupReader | null = null;

  constructor(deps: AgentSetupDeps) {
    this.#deps = deps;
    this.#store = createSetupStore(deps.database);
  }

  /** What the app broadcasts (broadcast.ts) that can mean a change. */
  hear(channel: string, args: unknown[]): void {
    const [first, second] = args;
    if (channel === 'terminal-data') this.#firstHeard(String(first));
    else if (channel === 'cli-busy-state' && second === false) this.#turnEnded(String(first));
    else if (channel === 'process-exited') this.#ended(String(first));
    else if (channel === 'session-detected' || channel === 'session-forked') this.#renamed(String(first), String(second));
    else if (channel === 'global-settings-changed') this.#switched(fieldOf(first, 'changed'));
  }

  /** Around a write of the app (own-writes.ts): reads the folders it touches, and gives back what takes the write in. */
  watch(files: readonly string[]): () => void {
    if (!this.#deps.isOn()) return () => undefined;
    const written = files.map(realOrResolved);
    const seen = this.#store.all()
      .filter(row => isTouched(row.folder, row.files, written))
      .map(({ projectId, folder }) => ({ projectId, folder, before: this.#open().read(folder) }));
    return () => {
      for (const { projectId, folder, before } of seen) {
        const after = this.#open().read(folder);
        // Read again: a check may have run while the write did.
        const row = this.#store.read(projectId).get(folder);
        if (before && after && row && acceptWrite(row, before, after)) this.#store.save(projectId, folder, row);
      }
    };
  }

  /** Every chunk of every terminal comes here: cheap once the session is known. */
  #firstHeard(sessionId: string): void {
    if (this.#sessions.has(sessionId)) return;
    const projectId = this.#deps.isOn() ? this.#deps.projectOf(sessionId) : null;
    this.#sessions.set(sessionId, projectId);
    this.#ask(projectId, sessionId);
  }

  #turnEnded(sessionId: string): void {
    if (!this.#deps.isOn()) return;
    const projectId = this.#deps.projectOf(sessionId) ?? this.#sessions.get(sessionId) ?? null;
    this.#sessions.set(sessionId, projectId);
    this.#ask(projectId, sessionId);
  }

  #ended(sessionId: string): void {
    const projectId = this.#sessions.get(sessionId) ?? this.#deps.projectOf(sessionId);
    this.#sessions.delete(sessionId);
    this.#ask(projectId, sessionId);
  }

  #renamed(from: string, to: string): void {
    const projectId = this.#sessions.get(from);
    if (projectId === undefined) return;
    this.#sessions.delete(from);
    this.#sessions.set(to, projectId);
    for (const paced of this.#paced.values()) if (paced.sessionId === from) paced.sessionId = to;
  }

  /** Checks now, or once the gap since the last check has passed; one that waits covers what is asked meanwhile. */
  #ask(projectId: string | null, sessionId: string): void {
    if (!projectId || !this.#deps.isOn()) return;
    const paced = this.#paced.get(projectId) ?? { checkedAt: -GAP_MS, sessionId };
    this.#paced.set(projectId, paced);
    paced.sessionId = sessionId;
    if (paced.timer) return;
    const wait = paced.checkedAt + GAP_MS - Date.now();
    if (wait <= 0) {
      this.#check(projectId, paced);
      return;
    }
    paced.timer = setTimeout(() => {
      delete paced.timer;
      this.#check(projectId, paced);
    }, wait);
    paced.timer.unref();
  }

  #check(projectId: string, paced: Paced): void {
    paced.checkedAt = Date.now();
    try {
      if (this.#deps.isOn()) this.#look(projectId, paced.sessionId);
    } catch (err) {
      // The code alone: a message could quote what a file says.
      this.#deps.log.warn(`[agent-setup] project=${projectId} not checked: ${codeOf(err) ?? 'error'}`);
    }
  }

  #look(projectId: string, sessionId: string): void {
    const project = this.#deps.projects.byId(projectId);
    if (!project) return;
    const folders = setupFolders(project.root, this.#deps.projects.folders(projectId));
    const rows = this.#store.read(projectId);
    const news = folders.flatMap((folder, i) => {
      const names = this.#lookIn(projectId, folder, rows.get(folder));
      // The first is the project's own folder; an attached one is told apart by its name.
      return i === 0 ? names : names.map(name => `${path.basename(folder)}/${name}`);
    });
    for (const folder of rows.keys()) if (!folders.includes(folder)) this.#store.remove(projectId, folder);
    if (news.length) this.#deps.tell(sessionId, project, news);
  }

  #lookIn(projectId: string, folder: string, row: Map<string, SetupFile> | undefined): string[] {
    const setup = this.#open().read(folder);
    if (!setup) return [];
    if (!row) {
      this.#store.save(projectId, folder, baselineOf(setup));
      return [];
    }
    const { news, changed } = lookAt(row, setup);
    if (changed) this.#store.save(projectId, folder, row);
    return news;
  }

  /** The reader, made with the key of this computer at the first check. */
  #open(): SetupReader {
    this.#reader ??= createSetupReader(setupHash(this.#deps.dataDir));
    return this.#reader;
  }

  #switched(changed: unknown): void {
    if (!isList(changed) || !changed.includes(SETTING) || this.#deps.isOn()) return;
    for (const paced of this.#paced.values()) clearTimeout(paced.timer);
    this.#paced.clear();
    this.#reader?.clear();
    this.#store.clear();
  }
}

export { GAP_MS };
