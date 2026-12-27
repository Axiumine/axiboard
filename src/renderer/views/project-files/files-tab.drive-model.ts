// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The made-up project of the Files tab's goldens (files-tab.drive.ts), and the window.api
// answers of its files over a file system that the answers change.
import { must } from '../../../../testing/must';

export const NOW = Date.UTC(2026, 0, 1, 15, 30);
export const ROOT = '/work/demo';
export const APP = '/code/app';
export const FEATURE = '/code/app.worktrees/feature';

export interface Session {
  sessionId: string;
  runtime: string;
  title: string;
  projectPath: string;
  modified: string;
  type?: string;
}
export interface Project {
  id: string;
  name: string;
  root: string;
  folders: { path: string; mode: string; realPath?: string }[];
  sessions: Session[];
}

export const SESSIONS: Session[] = [
  { sessionId: 's1', runtime: 'claude', title: 'Fix <the> cart', projectPath: ROOT, modified: '2026-01-01T15:00:00.000Z' },
  { sessionId: 's2', runtime: 'codex', title: 'Second chat', projectPath: ROOT, modified: '2026-01-01T14:00:00.000Z' },
  { sessionId: 's3', runtime: 'claude', title: 'A shell', projectPath: ROOT, modified: '2026-01-01T13:00:00.000Z', type: 'terminal' },
];

export function makeProject(withFolders = true, sessions: Session[] = []): Project {
  return {
    id: 'p1',
    name: 'Demo',
    root: ROOT,
    folders: withFolders
      ? [
          { path: APP, mode: 'in-place' },
          { path: FEATURE, mode: 'worktree', realPath: '/real/feature' },
        ]
      : [],
    sessions,
  };
}

// --- The fake file system behind window.api ---

interface Entry {
  name: string;
  relativePath: string;
  type: string;
  viewable?: boolean;
}
const file = (rel: string, viewable = true): Entry => ({ name: must(rel.split('/').pop()), relativePath: rel, type: 'file', viewable });
const dir = (rel: string): Entry => ({ name: must(rel.split('/').pop()), relativePath: rel, type: 'directory' });

/** A root's folders, by their path from it. */
type Tree = Partial<Record<string, Entry[]>>;
export interface FsModel {
  trees: Partial<Record<string, Tree>>;
  contents: Partial<Record<string, string>>;
}

export function makeFs(): FsModel {
  return {
    trees: {
      [ROOT]: {
        '': [dir('.git'), dir('docs'), dir('src'), file('CLAUDE.md'), file('README.md'), file('logo.png', false), { name: 'sock', relativePath: 'sock', type: 'other' }, file('.DS_Store')],
        docs: [file('docs/a b.md'), file('docs/notes.md')],
        src: [dir('src/util'), file('src/index.ts')],
        'src/util': [file('src/util/helpers.ts')],
      },
      [APP]: { '': [dir('lib'), file('app.js')], lib: [file('lib/main.js')] },
      [FEATURE]: { '': [] },
    },
    contents: {
      [`${ROOT}/CLAUDE.md`]: '# Brief\n',
      [`${ROOT}/README.md`]: '# Demo <shop>\n',
      [`${ROOT}/docs/notes.md`]: 'Some notes\n',
      [`${ROOT}/docs/a b.md`]: 'Spaced\n',
      [`${ROOT}/src/index.ts`]: 'export const a = 1;\n',
      [`${ROOT}/src/util/helpers.ts`]: 'export const h = 2;\n',
      [`${APP}/app.js`]: 'app();\n',
      [`${APP}/lib/main.js`]: 'main();\n',
    },
  };
}

const parentOf = (rel: string) => {
  const i = rel.lastIndexOf('/');
  return i < 0 ? '' : rel.slice(0, i);
};
const baseOf = (rel: string) => rel.slice(rel.lastIndexOf('/') + 1);
const join = (a: string, b: string) => (a ? `${a}/${b}` : b);

const list = ({ trees }: FsModel, root: string, rel: string): Entry[] | undefined => trees[root]?.[rel];
const has = (model: FsModel, root: string, rel: string): boolean | undefined => list(model, root, parentOf(rel))?.some((e) => e.relativePath === rel);
const kindOf = (model: FsModel, root: string, rel: string): string => (list(model, root, parentOf(rel))?.find((e) => e.relativePath === rel)?.type === 'directory' ? 'folder' : 'file');

/** A folder on the way to a new entry, made when it is not there. */
function addFolder(tree: Tree, parent: string, folder: string): void {
  tree[parent] ||= [];
  if (!tree[parent].some((e) => e.relativePath === folder)) tree[parent].push(dir(folder));
  tree[folder] ||= [];
}

function add({ trees, contents }: FsModel, root: string, rel: string, kind: string): void {
  const parent = parentOf(rel);
  trees[root] ||= { '': [] };
  const tree = trees[root];
  const parts = parent ? parent.split('/') : [];
  for (let i = 0; i < parts.length; i++) addFolder(tree, parts.slice(0, i).join('/'), parts.slice(0, i + 1).join('/'));
  tree[parent] ||= [];
  tree[parent].push(kind === 'folder' ? dir(rel) : file(rel));
  if (kind === 'folder') tree[rel] ||= [];
  else contents[`${root}/${rel}`] ||= '';
}

function remove({ trees }: FsModel, root: string, rel: string): void {
  const tree = trees[root];
  if (!tree) return;
  tree[parentOf(rel)] = (tree[parentOf(rel)] || []).filter((e) => e.relativePath !== rel);
  Reflect.deleteProperty(tree, rel);
}

/** What is read: a folder's listing and a file's text. */
function readAnswers(model: FsModel): Record<string, unknown> {
  return {
    listProjectDirectory: (root: string, rel: string) => {
      const entries = list(model, root, rel);
      return Promise.resolve(entries ? { ok: true, entries: entries.map((e) => ({ ...e })) } : { ok: false, error: `Cannot read ${rel || root}` });
    },
    readProjectFile: (root: string, rel: string) => {
      if (rel === 'logo.png') return Promise.resolve({ ok: false, code: 'PREVIEW_UNAVAILABLE', error: 'No preview' });
      const content = model.contents[`${root}/${rel}`];
      return Promise.resolve(content === undefined ? { ok: false, error: `Cannot read ${rel}` } : { ok: true, content, filePath: `${root}/${rel}` });
    },
  };
}

function createAnswers(model: FsModel): Record<string, unknown> {
  return {
    createProjectFile: (_id: string, rel: string) => {
      model.contents[`${ROOT}/${rel}`] = `# ${rel}\n`;
      add(model, ROOT, rel, 'file');
      return Promise.resolve({ ok: true });
    },
    createProjectEntry: (root: string, folderRel: string, name: string, kind: string) => {
      const rel = join(folderRel, name);
      if (has(model, root, rel)) return Promise.resolve({ ok: false, error: `${name} already exists` });
      add(model, root, rel, kind);
      return Promise.resolve({ ok: true, action: 'create', projectPath: root, relativePath: rel, filePath: `${root}/${rel}`, kind });
    },
  };
}

function rename(model: FsModel, root: string, rel: string, name: string | undefined): Promise<object> {
  const next = join(parentOf(rel), String(name));
  if (has(model, root, next)) return Promise.resolve({ ok: false, error: `${name} already exists` });
  const kind = kindOf(model, root, rel);
  remove(model, root, rel);
  add(model, root, next, kind);
  model.contents[`${root}/${next}`] = model.contents[`${root}/${rel}`] ?? '';
  return Promise.resolve({ ok: true, action: 'rename', projectPath: root, relativePath: rel, newRelativePath: next, filePath: `${root}/${rel}`, newFilePath: `${root}/${next}` });
}

function trash(model: FsModel, root: string, rel: string): Promise<object> {
  if (rel === 'sock') return Promise.resolve({ ok: false, error: 'Cannot move sock to the Trash' });
  remove(model, root, rel);
  return Promise.resolve({ ok: true, action: 'trash', projectPath: root, relativePath: rel, filePath: `${root}/${rel}` });
}

function removeAnswers(model: FsModel): Record<string, unknown> {
  return {
    manageProjectEntry: (root: string, rel: string, action: string, name?: string) => {
      if (action === 'reveal' || action === 'open-folder') return Promise.resolve({ ok: true });
      if (action === 'rename') return rename(model, root, rel, name);
      if (action === 'trash') return trash(model, root, rel);
      return Promise.resolve({ ok: false, error: 'Unknown action' });
    },
    trashProjectEntries: (root: string, rels: string[]) => {
      const failed = rels.filter((rel) => rel === 'sock').map((rel) => ({ rel, error: 'In use' }));
      const removed = rels.filter((rel) => rel !== 'sock');
      for (const rel of removed) remove(model, root, rel);
      return Promise.resolve({
        ok: true,
        action: 'trash-many',
        projectPath: root,
        removed,
        failed,
        changes: removed.map((rel) => ({ action: 'trash', projectPath: root, relativePath: rel, filePath: `${root}/${rel}` })),
      });
    },
  };
}

function copyAnswers(model: FsModel): Record<string, unknown> {
  return {
    pasteProjectEntry: (...[fromRoot, fromRel, toRoot, folderRel, mode]: [string, string, string, string, string]) => {
      const next = join(folderRel, baseOf(fromRel));
      if (has(model, toRoot, next)) return Promise.resolve({ ok: false, error: `${baseOf(fromRel)} already exists there` });
      const kind = kindOf(model, fromRoot, fromRel);
      if (mode === 'move') remove(model, fromRoot, fromRel);
      add(model, toRoot, next, kind);
      return Promise.resolve({
        ok: true,
        action: mode,
        projectPath: fromRoot,
        relativePath: fromRel,
        newProjectPath: toRoot,
        newRelativePath: next,
        filePath: `${fromRoot}/${fromRel}`,
        newFilePath: `${toRoot}/${next}`,
      });
    },
    duplicateProjectEntry: (root: string, rel: string) => {
      const dot = rel.lastIndexOf('.');
      const next = dot > 0 ? `${rel.slice(0, dot)} copy${rel.slice(dot)}` : `${rel} copy`;
      add(model, root, next, 'file');
      return Promise.resolve({ ok: true, action: 'duplicate', projectPath: root, relativePath: rel, newRelativePath: next, filePath: `${root}/${rel}`, newFilePath: `${root}/${next}` });
    },
  };
}

const timelineEntries = (rel: string) => [
  { hash: 'a'.repeat(40), shortHash: 'aaaaaaa', subject: 'Reword <notes>', authorName: 'Ada', authorEmail: 'ada@example.com', date: NOW - 2 * 3600_000, path: rel },
  { hash: 'b'.repeat(40), shortHash: 'bbbbbbb', subject: 'Add notes', authorName: 'Grace', authorEmail: 'grace@example.com', date: NOW - 40 * 86400_000, path: rel, oldPath: 'old.md' },
];

/** What the rest of the app answers the tab: saving, opening and the history. */
function appAnswers(): Record<string, unknown> {
  return {
    getDraft: () => null,
    saveProjectBrief: () => Promise.resolve({ ok: true }),
    saveFileForPanel: () => Promise.resolve({ ok: true }),
    openPath: () => Promise.resolve({}),
    openFileExternally: () => Promise.resolve({ ok: true }),
    openFileWithApp: (filePath: string, _root: string, appPath: string | null) => Promise.resolve({ ok: true, appPath: appPath || '/Applications/Other.app', appName: 'Other', filePath }),
    getFileTimeline: (_root: string, rel: string) =>
      Promise.resolve({
        ok: true,
        repoRoot: rel === 'docs' ? '/code/app' : ROOT,
        uncommitted: rel === 'docs/notes.md',
        entries: timelineEntries(rel),
      }),
    getFileTimelineDiff: () => Promise.resolve({ ok: true, oldContent: 'one\n', newContent: 'one\ntwo\n' }),
    getFileAtCommit: () => Promise.resolve({ ok: true, content: 'at version\n' }),
  };
}

/** The window.api answers of the project's files, over a mutable file system. */
export function apiResults(model: FsModel, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return { ...readAnswers(model), ...createAnswers(model), ...removeAnswers(model), ...copyAnswers(model), ...appAnswers(), ...extra };
}
