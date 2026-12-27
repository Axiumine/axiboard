// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The watches that tell the task manager a project's tasks file changed: the
// project folder, its .vscode folder, and the folder of the tasks file a
// worktree inherits. A watch can stop by itself (the folder is deleted on
// Windows, the system runs out of watches), and .vscode can go and come back.

import fs from 'fs';
import path from 'path';
import type { FSWatcher } from 'fs';

export interface ProjectWatch {
  close: () => void;
}

interface Options {
  projectPath: string;
  /** The folder of the tasks file the project inherits from its parent, or null; asked once, when the watch is made. */
  inheritedDir: () => string | null;
  /** The tasks file may have changed. */
  changed: () => void;
  /** The watch of the project, or of the folder it inherits from, stopped: what is left of it is closed. */
  lost: () => void;
  log: (line: string) => void;
}

type Filename = string | Buffer | null;

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** Watches for tasks.json: any event of the folder with no name, or one for that file. */
const isTasksFile = (filename: Filename): boolean => !filename || String(filename) === 'tasks.json';

class ProjectWatches implements ProjectWatch {
  readonly #options: Options;
  readonly #vscodeDir: string;
  readonly #open = new Set<FSWatcher>();
  #vscode: FSWatcher | null = null;

  constructor(options: Options) {
    this.#options = options;
    this.#vscodeDir = path.join(options.projectPath, '.vscode');
  }

  /** The project folder, .vscode, and the folder of the inherited tasks file; a watch that cannot be made is logged. */
  start(): void {
    const { projectPath, inheritedDir, changed } = this.#options;
    try {
      this.#watch(
        projectPath,
        (filename) => {
          if (!filename || String(filename) === '.vscode') {
            this.#watchVscode();
            changed();
          }
        },
        () => this.#lose(),
      );
      this.#watchVscode();
      const inherited = inheritedDir();
      if (inherited)
        this.#watch(
          inherited,
          (filename) => {
            if (isTasksFile(filename)) changed();
          },
          () => this.#lose(),
        );
    } catch (error) {
      this.#options.log(`[task] could not watch ${projectPath}: ${messageOf(error)}`);
    }
  }

  close(): void {
    for (const watcher of [...this.#open]) this.#drop(watcher);
    this.#vscode = null;
  }

  #drop(watcher: FSWatcher): void {
    this.#open.delete(watcher);
    try {
      watcher.close();
    } catch {
      /* already closed */
    }
  }

  /** The watch of the project, or of the folder it inherits from, stopped: the rest is closed too, and the manager hears of it. */
  #lose(): void {
    this.close();
    this.#options.lost();
  }

  /** A watch of `target`; when it fails by itself it is closed and `onFailed` hears of it. */
  #watch(target: string, onEvent: (filename: Filename) => void, onFailed: () => void): FSWatcher {
    const watcher = fs.watch(target, (_event, filename) => onEvent(filename));
    watcher.on('error', (error) => {
      this.#options.log(`[task] stopped watching ${target}: ${messageOf(error)}`);
      this.#drop(watcher);
      onFailed();
    });
    this.#open.add(watcher);
    return watcher;
  }

  #watchVscode(): void {
    // A folder that went away is not watched any more, and one that came back is watched again.
    if (!fs.existsSync(this.#vscodeDir)) {
      if (this.#vscode) this.#drop(this.#vscode);
      this.#vscode = null;
      return;
    }
    if (this.#vscode) return;
    try {
      this.#vscode = this.#watch(
        this.#vscodeDir,
        (filename) => {
          if (isTasksFile(filename)) this.#options.changed();
        },
        () => {
          this.#vscode = null;
        },
      );
    } catch (error) {
      this.#options.log(`[task] could not watch ${this.#vscodeDir}: ${messageOf(error)}`);
    }
  }
}

/** The watches of `projectPath`, or null when the folder is not there. */
export function watchProject(options: Options): ProjectWatch | null {
  if (!fs.existsSync(options.projectPath)) return null;
  const watches = new ProjectWatches(options);
  watches.start();
  return watches;
}
