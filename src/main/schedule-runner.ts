// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// schedule-runner.js — Scan the old schedule-*.md files.
// Only the scan survives: main imports what it finds as folder schedules
// (projects.importLegacySchedules) once per file, retrying missed files at startup.
// cronMatches stays for tests and for parity with src/common/schedule-time.ts.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { readHead } from './jsonl-scan';
import { messageOf } from '../common/unknown-values';
import { present } from '../common/present';

// This file stays CommonJS: main requires it, and the tests read what it exports.
declare const module: { exports: unknown };

/** Frontmatter values: a string, or one level of nested `key: value` lines. */
type FrontmatterValue = string | Record<string, string>;
type Frontmatter = Record<string, FrontmatterValue>;

/** A schedule-*.md file found in a project's .claude/commands. */
interface LegacySchedule {
  file: string;
  filePath: string;
  projectPath: string;
  folder: string;
  name: FrontmatterValue;
  cron: FrontmatterValue;
  enabled: boolean;
  slug: FrontmatterValue;
  cli: FrontmatterValue;
  prompt: string;
}

/** The logger main passes (electron-log); only warn and error are used. */
interface ScanLog {
  warn(...args: unknown[]): void;
  error(...args: unknown[]): void;
}

/** What this module reads of db.ts (a local type until db.ts exports its own). */
interface FolderMetaSource {
  getAllFolderMeta(): Map<string, { projectPath?: string | null } | null | undefined>;
}

const CLAUDE_DIR = join(homedir(), '.claude');
const PROJECTS_DIR = join(CLAUDE_DIR, 'projects');

/**
 * Parse YAML-like frontmatter from a markdown file (simple key: value parser). The file is a project's, so anybody's: its
 * keys go through maps, where `__proto__` and `constructor` are names as any other and reach no object of the app.
 */
function parseFrontmatter(content: string): { meta: Frontmatter; body: string } {
  const match = content.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!match) return { meta: {}, body: content.trim() };

  const meta = new Map<string, FrontmatterValue>();
  let currentKey: string | null = null;
  const nested = new Map<string, Map<string, string>>();

  for (const line of present(match[1], 'frontmatter').split('\n')) {
    if (currentKey && line.match(/^\s+/) && line.includes(':')) {
      const m = line.match(/^\s+([^:]+):\s*(.*)$/);
      if (m && !present(m[1], 'key').trim().startsWith('#')) {
        const group = nested.get(currentKey) ?? new Map<string, string>();
        nested.set(currentKey, group.set(present(m[1], 'key').trim(), present(m[2], 'value').trim()));
      }
      continue;
    }
    const kv = line.match(/^([^:]+):\s*(.*)$/);
    if (kv) {
      const key = present(kv[1], 'key').trim();
      const val = present(kv[2], 'value').trim();
      if (val === '' || val === undefined) {
        currentKey = key;
      } else {
        meta.set(key, val);
        currentKey = null;
      }
    }
  }
  for (const [key, group] of nested) meta.set(key, Object.fromEntries(group));
  return { meta: Object.fromEntries(meta), body: present(match[2], 'body').trim() };
}

// Check if a cron field matches a value. Supports *, ranges (1-5), lists (1,3,5), and steps.
function cronFieldMatches(field: string, value: number): boolean {
  if (field === '*') return true;
  if (field.startsWith('*/')) {
    const step = parseInt(field.slice(2), 10);
    return value % step === 0;
  }
  if (field.includes(',')) {
    return field.split(',').some((f) => cronFieldMatches(f.trim(), value));
  }
  if (field.includes('-')) {
    const [lo, hi] = field.split('-').map(Number);
    return value >= present(lo, 'range start') && value <= present(hi, 'range end');
  }
  return parseInt(field, 10) === value;
}

const isFive = (parts: string[]): parts is [string, string, string, string, string] => parts.length === 5;

/** Check if a 5-field cron expression matches the current time. */
function cronMatches(cronExpr: string, now: Date): boolean {
  const parts = cronExpr.trim().split(/\s+/);
  if (!isFive(parts)) return false;
  const [minute, hour, dom, month, dow] = parts;
  return cronFieldMatches(minute, now.getMinutes()) && cronFieldMatches(hour, now.getHours()) && cronFieldMatches(dom, now.getDate()) && cronFieldMatches(month, now.getMonth() + 1) && cronFieldMatches(dow, now.getDay());
}

/**
 * Resolve a project folder name to its project path from the SQLite cache.
 * Returns a Map<folder, projectPath>, or an empty Map if the cache is
 * unavailable (e.g. in tests that don't load the native DB binding).
 */
function loadFolderMetaMap(): Map<string, string> {
  try {
    // Lazy require so requiring schedule-runner.js never forces the native
    // better-sqlite3 binding to load (keeps the module test-friendly).
    const { getAllFolderMeta } = require('./db') as FolderMetaSource;
    const meta = getAllFolderMeta();
    const map = new Map<string, string>();
    for (const [folder, row] of meta) {
      if (row && row.projectPath) map.set(folder, row.projectPath);
    }
    return map;
  } catch {
    return new Map();
  }
}

/** The cwd of the first row of a transcript's head that has one; a row cut in two has none. */
function cwdIn(head: string): string | null {
  for (const line of head.split('\n').filter(Boolean)) {
    try {
      const entry = JSON.parse(line) as { cwd?: string };
      if (entry.cwd) return entry.cwd;
    } catch {}
  }
  return null;
}

/** Read a project folder's first JSONL just enough to extract its cwd. */
function readProjectPathFromJsonl(folderPath: string): string | null {
  try {
    const jsonlFiles = readdirSync(folderPath).filter((f) => f.endsWith('.jsonl'));
    for (const jf of jsonlFiles) {
      // Head only: legacy schedule import scans every project folder, and a
      // session .jsonl can be hundreds of MB.
      const cwd = cwdIn(readHead(join(folderPath, jf), 4096));
      if (cwd) return cwd;
    }
  } catch {}
  return null;
}

/** A schedule-*.md file as a schedule; null when it has no time or nothing to ask. */
function readSchedule(commandsDir: string, file: string, at: { projectPath: string; folder: string }): LegacySchedule | null {
  const content = readFileSync(join(commandsDir, file), 'utf8');
  const { meta, body } = parseFrontmatter(content);
  if (!meta.cron || !body) return null;
  // Disabled files are imported too, as schedules that are off.
  return {
    file,
    filePath: join(commandsDir, file),
    projectPath: at.projectPath,
    folder: at.folder,
    name: meta.name || file,
    cron: meta.cron,
    enabled: meta.enabled !== 'false',
    slug: meta.slug || file.replace(/^schedule-/, '').replace(/\.md$/, ''),
    cli: meta.cli || {},
    prompt: body,
  };
}

/** The schedules of the .claude/commands of one project; what cannot be read of it is left out. */
function schedulesOf(projectPath: string, folder: string, log?: ScanLog | null): LegacySchedule[] {
  const schedules: LegacySchedule[] = [];
  const commandsDir = join(projectPath, '.claude', 'commands');
  try {
    if (!existsSync(commandsDir)) return schedules;
    const files = readdirSync(commandsDir).filter((f) => f.startsWith('schedule-') && f.endsWith('.md'));
    for (const file of files) {
      try {
        const schedule = readSchedule(commandsDir, file, { projectPath, folder });
        if (schedule) schedules.push(schedule);
      } catch (err) {
        if (log) log.warn(`[schedule] Failed to parse ${file}:`, messageOf(err));
      }
    }
  } catch {}
  return schedules;
}

/** Scan all projects for schedule-*.md files and return parsed schedule objects. */
function scanSchedules(log?: ScanLog | null): LegacySchedule[] {
  const schedules: LegacySchedule[] = [];
  try {
    if (!existsSync(PROJECTS_DIR)) return schedules;
    const folders = readdirSync(PROJECTS_DIR, { withFileTypes: true }).filter((d) => d.isDirectory());

    // Prefer the cached folder→projectPath mapping; only read JSONLs for
    // folders genuinely missing from the cache. This avoids re-reading 4KB of
    // every JSONL of every project during import.
    const folderMeta = loadFolderMetaMap();

    for (const folder of folders) {
      const projectPath = folderMeta.get(folder.name) || readProjectPathFromJsonl(join(PROJECTS_DIR, folder.name));
      if (projectPath) schedules.push(...schedulesOf(projectPath, folder.name, log));
    }
  } catch (err) {
    if (log) log.error('[schedule] Error scanning schedules:', err);
  }
  return schedules;
}

const api = { parseFrontmatter, cronMatches, scanSchedules };
module.exports = api;
