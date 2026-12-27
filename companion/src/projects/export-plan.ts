// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Alert } from 'react-native';

import { downloadProjectFiles, shareProjectFile } from '@/files/download';
import type { Project } from '@/projects/model';

const FILES = ['plan-tracker.md', 'todos.md'];

/**
 * The plan as the two Markdown files the desktop exports, saved on this device
 * or one of them shared. The computer answers for them from its database.
 */
export async function exportPlan(project: Project, what: 'save' | 'plan-tracker.md' | 'todos.md'): Promise<void> {
  try {
    if (what !== 'save') {
      await shareProjectFile(project.root, what, what);
      return;
    }
    const outcome = await downloadProjectFiles(
      project.root,
      FILES.map((name) => ({ relativePath: name, name, folders: [] })),
    );
    const failed = outcome?.failed[0];
    if (failed) throw new Error(failed.error);
  } catch (err: any) {
    Alert.alert('Could not export the plan', err?.message || String(err));
  }
}
