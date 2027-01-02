// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The memories' IPC handlers (app.ts): the .md files Claude reads, of each account and of each project, listed, read and
// saved.

import { isUtf8 } from 'node:buffer';
import { messageIn } from '../../common/unknown-values';
import { NOT_UTF8 } from '../text-bytes';
import { keepLineEnds } from '../text-line-ends';
import type { AppDeps, MdFile } from './app-types';
import type { IpcMainLike, Saved } from './handler-types';

type MemoryFile = MdFile & { displayPath: string; source?: string };

interface Group {
  folder: string;
  projectPath: string;
  shortName: string;
  files: MemoryFile[];
}

/** The files of a project so far, and their paths. */
interface Found {
  files: MemoryFile[];
  seen: Set<string>;
}

interface Scan {
  ctx: AppDeps;
  hidden: Set<string>;
  /** A project used with more than one account is one group, with the files of them all. */
  groups: Map<string, Group>;
  projects: Group[];
}

/** Where the folder of a project is, in the projects folder of one account. */
interface Root {
  root: string;
  home: string;
}

/** 1. ~/.claude/projects/{folder}/ — claude-home .md files, and its memory folder (memory/MEMORY.md). */
function addHomeFiles(ctx: AppDeps, folderPath: string, home: string, { files, seen }: Found): void {
  for (const dir of [folderPath, ctx.path.join(folderPath, 'memory')]) {
    for (const f of ctx.scanMdFiles(dir)) {
      files.push({ ...f, displayPath: home, source: 'claude-home' });
      seen.add(f.filePath);
    }
  }
}

/** Adds the files of the project that are not there yet. */
function addNew({ files, seen }: Found, found: MdFile[], displayPath: string): void {
  for (const f of found) {
    if (!seen.has(f.filePath)) {
      files.push({ ...f, displayPath, source: 'project' });
      seen.add(f.filePath);
    }
  }
}

/** A file of instructions at the project's root, when it is there and says something. */
function instructionFile({ fs, path }: AppDeps, projectPath: string, name: string): MdFile | null {
  const fp = path.join(projectPath, name);
  try {
    if (!fs.existsSync(fp) || !fs.readFileSync(fp, 'utf8').trim()) return null;
    return { filename: name, filePath: fp, modified: fs.statSync(fp).mtime.toISOString() };
  } catch {
    return null;
  }
}

function addProjectFiles(ctx: AppDeps, projectPath: string, shortName: string, found: Found): void {
  // 2. {projectPath}/ — project root CLAUDE.md, agents.md
  for (const name of ['CLAUDE.md', 'GEMINI.md', 'agents.md']) {
    const file = instructionFile(ctx, projectPath, name);
    if (file) addNew(found, [file], shortName + '/');
  }

  // 3. {projectPath}/.claude/ — commands/*.md and other .md files
  const dotClaudeDir = ctx.path.join(projectPath, '.claude');
  addNew(found, ctx.scanMdFiles(dotClaudeDir), shortName + '/.claude/');
  // commands/*.md
  addNew(found, ctx.scanMdFiles(ctx.path.join(dotClaudeDir, 'commands')), shortName + '/.claude/commands/');
}

/** The same 2-deep short path as the Sessions tab (e.g. "dev/my-app"). */
function shortNameOf(ctx: AppDeps, projectPath: string | null | undefined, folder: string): string {
  // Splits on both separators — `cwd` is backslash-separated on Windows,
  // where splitting on '/' alone left the whole path as one segment.
  return projectPath ? projectPath.split(/[\\/]/).filter(Boolean).slice(-2).join('/') : ctx.folderToShortPath(folder);
}

function keepGroup({ groups, projects }: Scan, group: Group): void {
  projects.push(group);
  if (group.projectPath) groups.set(group.projectPath, group);
}

function scanFolder(scan: Scan, { root, home }: Root, folder: string): void {
  const { ctx, hidden, groups } = scan;
  const folderPath = ctx.path.join(root, folder);
  const projectPath = ctx.deriveProjectPath(folderPath, folder);
  if (projectPath && hidden.has(projectPath)) return;

  const shortName = shortNameOf(ctx, projectPath, folder);
  const known = projectPath ? groups.get(projectPath) : undefined;
  const files: MemoryFile[] = known ? known.files : [];
  const found = { files, seen: new Set(files.map((f) => f.filePath)) };
  addHomeFiles(ctx, folderPath, home, found);
  if (projectPath) addProjectFiles(ctx, projectPath, shortName, found);

  if (files.length > 0 && !known) {
    keepGroup(scan, { folder: root === ctx.PROJECTS_DIR ? folder : folderPath, projectPath: projectPath || '', shortName, files });
  }
}

/** The projects folders of every account, one folder at a time. */
function scanRoots(scan: Scan): void {
  const { claudeAccounts, fs } = scan.ctx;
  for (const { id, root } of claudeAccounts.projectsRoots()) {
    if (!fs.existsSync(root)) continue;
    const home = claudeAccounts.label(id);
    const folders = fs
      .readdirSync(root, { withFileTypes: true })
      .filter((d) => d.isDirectory() && d.name !== '.git')
      .map((d) => d.name);

    for (const folder of folders) scanFolder(scan, { root, home }, folder);
  }
}

const newestOf = (group: Group): number => Math.max(...group.files.map((f) => new Date(f.modified).getTime()));

/** Index all files for FTS. */
function indexMemories(ctx: AppDeps, globalFiles: MdFile[], projects: Group[]): void {
  try {
    ctx.deleteSearchType('memory');
    const allFiles = [...globalFiles.map((f) => ({ ...f, label: 'Global' })), ...projects.flatMap((p) => p.files.map((f) => ({ ...f, label: p.shortName })))];
    ctx.upsertSearchEntries(
      allFiles.map((f) => ({
        id: f.filePath,
        type: 'memory',
        folder: null,
        title: f.label + ' ' + f.filename,
        body: ctx.fs.readFileSync(f.filePath, 'utf8'),
      })),
    );
  } catch {
    // The list does not wait for the search: the next look indexes them again.
  }
}

function listMemories(ctx: AppDeps): object {
  const { CLAUDE_DIR, claudeAccounts, console } = ctx;
  const global = ctx.getSetting('global') || {};
  const hidden = new Set(global.hiddenProjects || []);

  // --- Global files ---
  const globalFiles = claudeAccounts.each((id) => (id === 'default' ? CLAUDE_DIR : claudeAccounts.dir(id))).flatMap(({ id, path: dir }) => ctx.scanMdFiles(dir).map((f) => ({ ...f, displayPath: claudeAccounts.label(id) })));

  // --- Per-project files ---
  const projects: Group[] = [];
  try {
    scanRoots({ ctx, hidden, groups: new Map(), projects });
  } catch (err) {
    console.error('Error scanning memories:', err);
  }

  // Sort projects by most recent file modified date
  projects.sort((a, b) => newestOf(b) - newestOf(a));

  indexMemories(ctx, globalFiles, projects);
  return { global: { files: globalFiles }, projects };
}

function readMemory(ctx: AppDeps, filePath: string): string {
  const { CLAUDE_DIR, console, fs, path } = ctx;
  try {
    const resolved = path.resolve(filePath);
    // Allow paths under ~/.claude/ or any .md file that exists
    if (!resolved.endsWith('.md')) return '';
    if (!resolved.startsWith(CLAUDE_DIR) && !fs.existsSync(resolved)) return '';
    return fs.readFileSync(resolved, 'utf8');
  } catch (err) {
    console.error('Error reading memory file:', err);
    return '';
  }
}

function saveMemory(ctx: AppDeps, filePath: string, content: string): Saved {
  const { console, fs, path } = ctx;
  try {
    const resolved = path.resolve(filePath);
    if (!resolved.endsWith('.md')) return { ok: false, error: 'not a .md file' };
    if (!fs.existsSync(resolved)) return { ok: false, error: 'file does not exist' };
    const current = fs.readFileSync(resolved);
    if (!isUtf8(current)) return { ok: false, error: NOT_UTF8 };
    fs.writeFileSync(resolved, keepLineEnds(current.toString('utf8'), content), 'utf8');
    return { ok: true };
  } catch (err) {
    console.error('Error saving memory file:', err);
    return { ok: false, error: messageIn(err) };
  }
}

export function registerMemories(ipcMain: IpcMainLike, ctx: AppDeps): void {
  ipcMain.handle('get-memories', () => listMemories(ctx));

  // --- IPC: read-memory ---
  ipcMain.handle('read-memory', (_event: unknown, filePath: string) => readMemory(ctx, filePath));

  // --- IPC: save-memory ---
  ipcMain.handle('save-memory', (_event: unknown, filePath: string, content: string) => saveMemory(ctx, filePath, content));
}
