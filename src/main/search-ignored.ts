// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which of the files Git ignores a search with "Include ignored files" reads: the ones
// somebody wrote (a .env, a local configuration), not what tools download or build.

const TOOL_FOLDERS = new Set(['node_modules', 'bower_components', 'dist', 'build', 'out', 'target', 'coverage', 'vendor', 'Pods', 'DerivedData', 'venv', '.venv', '__pycache__', '.next', '.nuxt', '.expo', '.gradle', '.cache', '.turbo', '.mypy_cache', '.pytest_cache', '.ruff_cache', '.tox']);

/** The paths (relative, with '/') that are in no folder of downloaded or built files; a file may have such a name. None when Git could not list them. */
export function outsideToolFolders(files: string[] | null): string[] {
  return (files ?? []).filter(
    (rel) =>
      !rel
        .split('/')
        .slice(0, -1)
        .some((folder) => TOOL_FOLDERS.has(folder)),
  );
}
