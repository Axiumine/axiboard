// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// new-project-model.js — what the New project dialog creates: the folders added
// by hand, plus the repositories ticked among those found inside the first one.
// projects.js names the worktree folders with it too, so the dialog's preview
// shows the names that are made.
//
// No DOM, no Node.
// A classic script for the pages (the page's window gets the API) and a CommonJS
// module for main: these two names are whatever the host has, so only declared here.
declare const window: Record<string, unknown> | undefined;
declare const module: { exports: unknown } | undefined;

/** A repository found inside a folder: its path, and where it is relative to the folder. */
interface FoundRepo {
  path: string;
  rel: string;
}

/** A folder of the New project dialog, as far as this model reads it. */
interface DialogFolder {
  path: string;
  mode: string | null;
  branch?: string;
  found?: FoundRepo[];
  envFiles?: string[];
  copyEnv: Set<string>;
  foundSelected: Set<string>;
}

interface ProjectFolder {
  path: string;
  mode: string | null;
  branch: string;
  copyEnv: string[];
  nested: boolean;
}

(function (root: Record<string, unknown>) {
  /** The repositories found inside a folder that are not in the list as folders of their own. */
  function foundRepos(folder: { found?: FoundRepo[] }, folders: Array<{ path: string }>): FoundRepo[] {
    return (folder.found || []).filter((repo) => !folders.some((f) => f.path === repo.path));
  }

  /** Of `envFiles` (relative to a folder), those inside `rel`, relative to it. */
  function envFilesInside(envFiles: string[], rel: string): string[] {
    const prefix = `${rel}/`;
    return envFiles.filter((name) => name.replace(/\\/g, '/').startsWith(prefix)).map((name) => name.slice(prefix.length));
  }

  /**
   * Every folder the project is created with, in order: each folder of the
   * dialog, followed by the ticked repositories found inside it. Those are set up
   * as the folder is (its mode, and its branch when each repository names one),
   * and take the environment files ticked for it that are inside them.
   * `mode` is null while the folder is still being asked about.
   */
  function projectFolders(folders: DialogFolder[]): ProjectFolder[] {
    const out: ProjectFolder[] = [];
    for (const folder of folders) {
      const env = (folder.envFiles || []).filter((name) => folder.copyEnv.has(name));
      out.push({ path: folder.path, mode: folder.mode, branch: folder.branch || '', copyEnv: env, nested: false });
      for (const repo of foundRepos(folder, folders)) {
        if (!folder.foundSelected.has(repo.path)) continue;
        out.push({ path: repo.path, mode: folder.mode, branch: folder.branch || '', copyEnv: envFilesInside(env, repo.rel), nested: true });
      }
    }
    return out;
  }

  /** Folder names made distinct, whatever the case: the second "core" is "core-2". */
  function uniqueNames(names: string[]): string[] {
    const used = new Set<string>();
    return names.map((name) => {
      let candidate = name;
      for (let n = 2; used.has(candidate.toLowerCase()); n++) candidate = `${name}-${n}`;
      used.add(candidate.toLowerCase());
      return candidate;
    });
  }

  const api = { foundRepos, envFilesInside, projectFolders, uniqueNames };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.NewProjectModel = api;
})((typeof window !== 'undefined' ? window : globalThis) as Record<string, unknown>);
