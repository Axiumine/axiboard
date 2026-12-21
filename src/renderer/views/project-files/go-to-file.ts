// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Go to File button of the Files tab's header runs. quick-open.tsx, which opens the finder, imports the tab:
// it hands itself over here when it is installed (search-island.ts), so that the tab does not import it back.
import type { FilesProject } from '../files-common/paths';

export type GoToFile = (project: FilesProject, body: HTMLElement) => void;

export const goToFile: { run: GoToFile | null } = { run: null };
