// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The folders of a project the factory can work in: its attached folders that are git repositories.
import { useEffect, useState } from 'react';
import type { PProject } from '../projects/types';
import { fieldsOf } from '../../../common/unknown-values';

/** The attached folders (absolute paths) that get-project-git-status calls git; all of them when it does not say. */
export function gitFoldersOf(paths: readonly string[], answer: unknown): string[] {
  const byPath = fieldsOf(answer).byPath;
  return byPath ? paths.filter((path) => fieldsOf(fieldsOf(byPath)[path]).git === true) : [...paths];
}

/** The project's git folders; null until they are known. */
export function useGitFolders(project: PProject): string[] | null {
  const key = (project.folders ?? []).map((folder) => folder.path).join('\n');
  const [found, setFound] = useState<{ key: string; folders: string[] } | null>(null);
  useEffect(() => {
    let live = true;
    const paths = key === '' ? [] : key.split('\n');
    const done = (folders: string[]): void => {
      if (live) setFound({ key, folders });
    };
    Promise.resolve()
      .then(() => window.api.getProjectGitStatus(project.id, {}))
      .then(
        (answer) => done(gitFoldersOf(paths, answer)),
        () => done(paths),
      );
    return () => {
      live = false;
    };
  }, [project.id, key]);
  return found?.key === key ? found.folders : null;
}
