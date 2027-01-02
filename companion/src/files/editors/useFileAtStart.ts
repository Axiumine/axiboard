// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useEffect, useRef } from 'react';

import { filesRoots } from '@/files/model';
import type { Project } from '@/projects/model';
import type { OpenTab } from './model';
import { openInFiles } from './useEditors';

/** Opens `file` in the project's Files tab once, as what shows the project comes up: a window or a panel opened on that file. */
export function useFileAtStart(project: Project | undefined, file: OpenTab | undefined): void {
  const opened = useRef(false);
  useEffect(() => {
    if (!project || !file || opened.current) return;
    opened.current = true;
    openInFiles(
      project.id,
      file,
      filesRoots(project).map(({ path }) => path),
    );
  }, [project, file]);
}
