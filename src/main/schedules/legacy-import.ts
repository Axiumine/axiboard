// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The scheduled tasks of the old runner, one schedule-*.md file each, brought into the database once.
// Each arrives turned off: anything that can write in a folder, an agent too,
// can put such a file there, and only the user turns its task on.
import crypto from 'crypto';
import path from 'path';
import { normalizeByCli } from '../../../shared/src/session-config';
import * as scheduleTiming from '../../common/schedule-timing';
import { messageOf } from '../../common/unknown-values';
import type { ScheduleInput, SchedulesDb } from '../project-schedules';

interface ScannedSchedule {
  filePath?: string;
  projectPath?: string;
  cli?: Record<string, unknown>;
  cron?: unknown;
  name?: string;
  enabled?: boolean;
}

interface ImportContext {
  db: Pick<SchedulesDb, 'getImportedScheduleFiles' | 'importLegacySchedule'>;
  log: { error?: (...args: unknown[]) => void };
  isDirectory: (p: string) => boolean;
  /** A new task was made, with this name. */
  imported?: (name: string) => void;
}

/** Preserve the old runner's options without inheriting new folder defaults. */
function legacyScheduleConfig(cli: Record<string, unknown> = {}) {
  return normalizeByCli({
    claude: {
      permissionMode: cli['permission-mode'] === 'default' ? null : cli['permission-mode'] || 'acceptEdits',
      allowedTools: cli['allowed-tools'] || 'Bash,Read,Write,Edit,Glob,Grep,WebFetch,WebSearch',
      appendSystemPrompt: cli['append-system-prompt'] || '',
      addDirs: cli['add-dirs'] || '',
      dangerouslySkipPermissions: false,
      worktree: false,
      worktreeName: '',
      chrome: false,
      mcpEmulation: false,
      preLaunchCmd: '',
      customArgs: '',
      // The old runner passed --model. Effort did not exist, so it is pinned
      // unset rather than picking up a folder default the old run never had.
      model: cli.model || '',
      effort: '',
      // Budget is deliberately omitted from legacy migration.
    },
  });
}

function legacyTiming(cron: unknown) {
  const preset = scheduleTiming.presetFromCron(cron);
  if (!preset) return { every: 'cron', atHour: null, atMinute: null, weekday: null, cron: String(cron).trim() };
  return { every: preset.every, atHour: preset.atHour ?? null, atMinute: preset.atMinute ?? null, weekday: preset.weekday ?? null, cron: null };
}

/** A folder schedule on the folder the file sits in; the prompt tells the CLI to read the file, which stays the source of truth. */
function legacyRow(file: ScannedSchedule & { filePath: string; projectPath: string }, config: Record<string, unknown>): ScheduleInput {
  return {
    id: crypto.randomUUID(),
    name: file.name || path.basename(file.filePath, '.md').replace(/^schedule-/, ''),
    projectId: null,
    trackId: null,
    cwd: file.projectPath,
    prompt: `Run the scheduled task defined in ${file.filePath}. Read that file and follow its instructions.`,
    ...legacyTiming(file.cron),
    cli: 'claude',
    sessionConfig: config,
    enabled: false,
    catchUp: false,
    sourceFile: file.filePath,
    created: new Date().toISOString(),
  };
}

/** True when this file made a new task. */
function importOne(ctx: ImportContext, file: ScannedSchedule & { filePath: string; projectPath: string }): boolean | null {
  let config: Record<string, unknown>;
  try {
    config = legacyScheduleConfig(file.cli);
  } catch (err) {
    // An invalid file must not prevent other imports or mark itself complete.
    ctx.log.error?.(`[schedule] Failed to import ${file.filePath}: ${messageOf(err)}`);
    return null;
  }
  const row = legacyRow(file, config);
  const made = ctx.db.importLegacySchedule(row);
  if (made) ctx.imported?.(row.name);
  return made;
}

/** Import each old file-based schedule once. Returns how many were imported. */
function importScheduleFiles(ctx: ImportContext, scanned: ScannedSchedule[] | null | undefined): number {
  // The old global completion flag could represent an empty or partial scan.
  // Only individual files committed to the import ledger count as finished.
  // Ledger entries outlive deleted schedules so retries cannot resurrect them.
  const existing = new Set(ctx.db.getImportedScheduleFiles());
  let count = 0;
  for (const { filePath, projectPath, ...rest } of scanned || []) {
    if (!filePath || existing.has(filePath)) continue;
    if (!projectPath || !ctx.isDirectory(projectPath)) continue;
    const imported = importOne(ctx, { ...rest, filePath, projectPath });
    if (imported === null) continue;
    existing.add(filePath);
    if (imported) count++;
  }
  return count;
}

export { importScheduleFiles };
export type { ScannedSchedule };
