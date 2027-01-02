// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph for a paired phone: which of its channels a phone may call
// and which of its events it hears (remote-api.js). Every channel here takes
// a project and one of its attached folders, which projects.js checks
// (requireAttachedFolder); git-actions.js checks each action's arguments.
//
// A phone has the whole Git Graph, settings and remotes included: a paired
// phone can already open a terminal on the computer and run any command, so
// withholding these would protect nothing. What is still checked is
// malformed input and mistakes:
//   - parameter shapes (below), as everywhere in remote-api.js;
//   - a remote an action names must be one the repository has (git takes any
//     other name as a path to a repository), one to edit or delete must
//     exist, and one to add must not;
//   - a stash must still be the one the phone saw.
// The phone's Mercurial screen calls the same methods with the project id
// scoped to Mercurial ("hg:<id>"): the window's handlers route them
// (vcs-router.ts), and what is looked up here asks which of the two it is.
//
// Not the window's channels, but phone forms of them, because the originals
// ask the desktop's user with a native dialog:
//   - prepare-git-graph-archive writes the archive for the device to download
//     (remote-downloads.ts); create-git-graph-archive, for an app from before
//     it and for the terminal, picks the file itself, in ~/Downloads, and
//     never overwrites one (save-git-graph-archive shows a Save dialog);
//   - set-git-graph-avatars-gitlab-host sets the host without the dialog
//     (confirm-git-graph-avatars-gitlab-host); the phone asks its own user,
//     naming the exact host, before calling;
//   - read-git-graph-avatar sends an author's picture itself: the address the
//     window gets (get-git-graph-avatar-url) opens on this computer alone.
// The archive action itself (createArchive) takes a path, so it is not in
// PHONE_ACTIONS. rebaseInteractive runs nothing: it answers the command, which
// the phone shows and copies, for the terminal it opens in the repository.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { allow, allowEvent } from './remote-api';
import { getHandler as registeredHandler, type RegisteredHandler } from './ipc-registry';
import * as git from './git';
import { cachedPicture } from './git-graph-avatars';
import { listShelves } from './hg-graph-shelves';
import { rootOf } from './hg-graph-rev';
import { isPath, isRelative as isInside, type Check } from './remote-checks';
import { prepare as prepareDownload } from './remote-downloads';
import type { ClientHandle } from './remote-server';
import { fileNameOf } from './ipc/gitlab-pipelines';
import { isList } from '../common/unknown-values';
import { splitVcsId } from '../../shared/src/vcs-id';
import { present } from '../common/present';

/** A parameter check, as remote-api's allow() takes it. */
type Params = Record<string, unknown>;
/** The window's handler of an IPC channel (ipc-registry.js). */
type GetHandler = typeof getHandler;

/** What the window's action answers once it has written an archive. */
type ArchiveMade = { ok?: boolean; error?: string; absPath?: string };

interface ArchiveSpec {
  ref: string;
  refType: string;
  remote?: string | null;
  format: string;
  suggestedName?: unknown;
}

const isString =
  (max: number) =>
  (v: unknown): v is string =>
    typeof v === 'string' && v.length > 0 && v.length <= max;
// Free text a phone may also send empty, which then means "not set".
const isText =
  (max: number) =>
  (v: unknown): v is string =>
    typeof v === 'string' && v.length <= max;
const isId = isString(200);
/** A file of the repository: not the repository itself. */
const isRelative = (v: unknown): v is string => isInside(v) && v.length > 0;
// A ref or a hash, never something git could read as an option.
const isRev = (v: unknown): v is string => isString(300)(v) && !v.startsWith('-');
const isHash = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{4,40}$/.test(v);
const isBool = (v: unknown): v is boolean => typeof v === 'boolean';
const isInt =
  (min: number, max: number) =>
  (v: unknown): v is number =>
    typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;
const optional =
  (check: Check) =>
  (v: unknown): boolean =>
    v === undefined || v === null || check(v);
const isPlainObject = (v: unknown): v is Params => !!v && typeof v === 'object' && !Array.isArray(v);
const selection = (v: unknown): boolean => v === 'all' || (isList(v) && v.length <= 1000 && v.every(isRev));
const oneOf =
  (...values: unknown[]) =>
  (v: unknown): boolean =>
    values.includes(v);
/** An object with only these keys, each passing its check; `required` keys must be there. */
const fields =
  (checks: Record<string, Check>, required: string[] = []) =>
  (v: unknown): boolean =>
    isPlainObject(v) && required.every((key) => v[key] !== undefined) && Object.keys(v).every((key) => Object.hasOwn(checks, key) && present(checks[key], 'check')(v[key]));

const GRAPH_OPTIONS = fields({
  limit: isInt(1, 5000),
  skip: isInt(0, 10_000_000),
  order: (v: unknown) => ['date', 'author-date', 'topo'].some((known) => known === v),
  branches: selection,
  tags: selection,
  showRemote: isBool,
  showTags: isBool,
  includeReflogCommits: isBool,
  firstParentOnly: isBool,
  refsUnchanged: isBool,
  showStashes: isBool,
  showUncommittedChanges: isBool,
});

const PHONE_ACTIONS = new Set<string>([
  'addTag',
  'createBranch',
  'checkoutCommit',
  'checkoutBranchImmediate',
  'checkoutRemoteBranch',
  'renameBranch',
  'deleteBranch',
  'deleteRemoteBranch',
  'cherryPick',
  'revert',
  'dropCommit',
  'merge',
  'rebase',
  'resetToCommit',
  'resetUncommitted',
  'cleanUntracked',
  'stashPush',
  'stashApply',
  'stashPop',
  'stashDrop',
  'stashCreateBranch',
  'pushBranch',
  'pushTag',
  'deleteTag',
  'fetchRemote',
  'fetchAllRemotes',
  'fetchIntoLocalBranch',
  'pullBranch',
  'addRemote',
  'editRemote',
  'deleteRemote',
  'setUserDetails',
  'resetFileToRevision',
  'rebaseInteractive',
]);

const REMOTE_LISTS = ['remotes', 'pushToRemotes', 'deleteOnRemotes'];

const asText = (value: unknown): string => String(value);

/** The remotes an action names: each must be one the repository has. */
function namedRemotes(actionId: string, params: Params): unknown[] {
  return [
    ...(typeof params.remote === 'string' ? [params.remote] : []),
    ...REMOTE_LISTS.flatMap((key) => (Array.isArray(params[key]) ? (params[key] as unknown[]) : [])),
    ...(actionId === 'editRemote' && typeof params.oldName === 'string' ? [params.oldName] : []),
    ...(actionId === 'deleteRemote' && typeof params.name === 'string' ? [params.name] : []),
  ];
}

/** Why the remotes an action names, or the one it adds, will not do; null when they will. */
async function remoteRefusal(actionId: string, params: Params, remotesOf: () => Promise<string[]> | string[]): Promise<string | null> {
  const named = namedRemotes(actionId, params);
  const adding = actionId === 'addRemote' && typeof params.name === 'string' ? params.name : null;
  if (!named.length && adding === null) return null;
  const remotes = new Set<unknown>(await remotesOf());
  const unknown = named.find((name) => !remotes.has(name));
  if (unknown !== undefined) return `"${asText(unknown)}" is not a remote of this repository`;
  return adding !== null && remotes.has(adding) ? `A remote named "${adding}" already exists` : null;
}

/** Whether the stash an action names is no longer the one the phone saw. */
async function stashMoved(params: Params, revParse: (ref: string) => Promise<string | null>): Promise<boolean> {
  if (typeof params.stashRef !== 'string') return false;
  const now = await revParse(params.stashRef);
  return !now || now !== params.stashHash;
}

/**
 * (actionId, params) → null when a phone may run it, or why not.
 * remotesOf() lists the repository's remotes; revParse(ref) is the hash a ref names.
 */
function checkPhoneAction({ remotesOf, revParse }: { remotesOf: () => Promise<string[]> | string[]; revParse: (ref: string) => Promise<string | null> }) {
  return async (actionId: string, params: Params): Promise<string | null> => {
    const refused = await remoteRefusal(actionId, params, remotesOf);
    if (refused !== null) return refused;
    return (await stashMoved(params, revParse)) ? 'The stashes changed meanwhile. Pull to refresh and try again.' : null;
  };
}

/**
 * The file a phone's archive is written to: `<name>.<format>` in the
 * Downloads folder, `<name> (2).<format>`, `(3)`… when it is taken. The name
 * is the suggested one (or the ref) as a single file name.
 */
function archivePath(downloads: string, suggestedName: unknown, ref: string, format: string): string {
  const name =
    asText(suggestedName || ref)
      .replace(/[/\\]/g, '-')
      // eslint-disable-next-line no-control-regex -- the control characters of a name are what is looked for
      .replace(/[\u0000-\u001f]/g, '-')
      .replace(/^\.+/, '')
      .slice(0, 200) || 'archive';
  const taken = (file: string) => {
    try {
      fs.lstatSync(file);
      return true;
    } catch {
      return false;
    }
  };
  let file = path.join(downloads, `${name}.${format}`);
  let n = 2;
  while (taken(file)) {
    file = path.join(downloads, `${name} (${n}).${format}`);
    n++;
  }
  return file;
}

/** How an archive is made: the window's run-git-graph-action, and the remotes its branch may be of. */
interface ArchiveMaker {
  getHandler: GetHandler;
  remotesOf: (projectId: string, folderPath: string) => Promise<string[]>;
}
interface ArchiveOf {
  projectId: string;
  folderPath: string;
  spec: ArchiveSpec;
}

/** Writes the archive of a branch, a tag or a commit to `absPath`. A remote must be one the repository has. */
async function writeArchive({ getHandler, remotesOf }: ArchiveMaker, { projectId, folderPath, spec }: ArchiveOf, absPath: string): Promise<ArchiveMade | undefined> {
  const { ref, refType, format } = spec;
  const remote = spec.remote || undefined;
  if (remote !== undefined && !(await remotesOf(projectId, folderPath)).includes(remote)) return { error: `"${remote}" is not a remote of this repository` };
  return getHandler('run-git-graph-action').fn(null, projectId, folderPath, 'createArchive', { ref, refType, remote, format, absPath });
}

/**
 * (client, projectId, folderPath, { ref, refType, remote, format, suggestedName })
 * → what createArchive answers, for an archive written to Downloads.
 * downloadsDir() is the folder; remotesOf(projectId, folderPath) lists the
 * repository's remotes; getHandler gives the window's run-git-graph-action.
 */
function archiveForPhone({ downloadsDir, ...maker }: ArchiveMaker & { downloadsDir: () => string }) {
  return async (_client: unknown, projectId: string, folderPath: string, spec: ArchiveSpec) => {
    const downloads = downloadsDir();
    fs.mkdirSync(downloads, { recursive: true });
    return await writeArchive(maker, { projectId, folderPath, spec }, archivePath(downloads, spec.suggestedName, spec.ref, spec.format));
  };
}

function runForPhone(check: (actionId: string, params: Params) => Promise<string | null>, getHandler: GetHandler) {
  return async (_client: unknown, projectId: string, folderPath: string, ...rest: [actionId: string, params: Params]) => {
    const [actionId, params] = rest;
    const refusal = await check(actionId, params);
    if (refusal) return { error: refusal };
    // What the check read is the phone's alone: the window's action takes no such field.
    const forward = { ...params };
    delete forward.stashHash;
    return getHandler('run-git-graph-action').fn(null, projectId, folderPath, actionId, forward);
  };
}

/** commit-project-git-staged: the window's run-git-graph-action with commitStaged. */
function commitForPhone(getHandler: GetHandler) {
  return (_client: unknown, projectId: string, folderPath: string, ...rest: [message: string, expectedBranch: string]) => {
    const [message, expectedBranch] = rest;
    return getHandler('run-git-graph-action').fn(null, projectId, folderPath, 'commitStaged', { message, expectedBranch });
  };
}

/** pull-project-git-branch: the window's run-git-graph-action with pullCurrentBranch. */
function pullForPhone(getHandler: GetHandler) {
  return (_client: unknown, projectId: string, folderPath: string, expectedBranch: string) => getHandler('run-git-graph-action').fn(null, projectId, folderPath, 'pullCurrentBranch', { expectedBranch });
}

allow('get-project-git-graph', [isId, isPath, optional(GRAPH_OPTIONS)]);
allow('get-git-graph-commit-detail', [isId, isPath, isHash]);
allow('get-git-graph-compare-detail', [isId, isPath, isHash, optional(isHash)]);
allow('get-git-graph-file-at-revision', [isId, isPath, isRev, isRelative]);
allow('get-git-graph-file-diff-between', [isId, isPath, isRev, optional(isRev), isRelative]);
allow('get-git-graph-remotes', [isId, isPath]);
allow('get-git-graph-tag-details', [isId, isPath, isRev]);
allow('get-git-graph-user-details', [isId, isPath]);
allow('get-git-graph-repo-config', [isId, isPath]);
allow('get-git-graph-global-preferences');
allow('set-git-graph-repo-config', [isId, isPath, isPlainObject]);
allow('set-git-graph-global-preferences', [isPlainObject]);
allow('trust-git-graph-repo-config', [isId, isPath, isBool]);
allow('export-git-graph-repo-config', [isId, isPath]);
allow('get-git-graph-avatar-url', [isId, isPath, isString(320)]);
allow('clear-git-graph-avatar-cache');
// The picture that the same read has just put in the cache: nothing is looked up that the window would not look up.
allow('read-git-graph-avatar', [isId, isPath, isString(320)], {
  run: async (_client: unknown, projectId: string, folderPath: string, email: string) => {
    const found = await getHandler('get-git-graph-avatar-url').fn(null, projectId, folderPath, email);
    return { ok: true, picture: found?.url ? wiring.avatarPicture(email) : null };
  },
});
// Checked here first, then handed to the window's own handler (ipc-registry.js).
// The handlers whose answers this module reads; what the others give back is passed on as it comes.
function getHandler(channel: 'get-git-graph-remotes'): { fn: (...args: unknown[]) => Promise<{ remotes?: { name: string }[] } | undefined> } & RegisteredHandler;
function getHandler(channel: 'run-git-graph-action'): { fn: (...args: unknown[]) => Promise<ArchiveMade | undefined> } & RegisteredHandler;
function getHandler(channel: 'get-git-graph-avatar-url'): { fn: (...args: unknown[]) => Promise<{ url?: string | null } | undefined> } & RegisteredHandler;
function getHandler(channel: string): RegisteredHandler;
/** The window's own handler of a channel: one asked for here is one the app registers. */
function getHandler(channel: string): RegisteredHandler | null {
  return registeredHandler(channel);
}
const remoteNames = async (projectId: string, folderPath: string): Promise<string[]> => {
  const result = await getHandler('get-git-graph-remotes').fn(null, projectId, folderPath);
  return (result?.remotes || []).map((remote) => remote.name);
};
// What the phone forms below reach for, looked up when used: projects.js needs
// the app's database, and a test swaps them.
const isMercurial = (projectId: string): boolean => splitVcsId(projectId).vcs === 'hg';

/** The hash of what the stash `ref` names now: Git's stash, or on the Mercurial screen the shelve of that name. */
function stashHashOf(projectId: string, folderPath: string): (ref: string) => Promise<string | null> {
  if (!isMercurial(projectId))
    return (ref) =>
      git.run(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], folderPath).then(
        (out) => out.trim(),
        () => null,
      );
  return async (ref) => (await listShelves(rootOf(folderPath))).find((shelf) => shelf.ref === ref)?.hash ?? null;
}

/** What setting a project's GitLab host asks of projects.ts. */
type GitLabHostProjects = { setProjectGitGraphAvatarsSelfHostedGitLabHost: (projectId: string, folderPath: string, host: string | null) => unknown };

const wiring = {
  setGitLabHost: (projectId: string, folderPath: string, host: string | null): unknown => {
    // GitLab's views are not offered for Mercurial, and projects.ts does not know the scoped id.
    if (isMercurial(projectId)) return { error: 'A GitLab host is set for Git repositories only' };
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- lazy, as it was: projects needs the app's database, and a test swaps it
    const projects = require('./projects') as GitLabHostProjects;
    return projects.setProjectGitGraphAvatarsSelfHostedGitLabHost(projectId, folderPath, host);
  },
  downloadsDir: (): string => path.join(os.homedir(), 'Downloads'),
  avatarPicture: (email: string): string | null => cachedPicture(email),
};
allow('run-git-graph-action', [isId, isPath, (v: unknown) => typeof v === 'string' && PHONE_ACTIONS.has(v), isPlainObject], {
  run: (client: unknown, projectId: string, folderPath: string, ...rest: [actionId: string, params: Params]) =>
    runForPhone(
      checkPhoneAction({
        remotesOf: () => remoteNames(projectId, folderPath),
        revParse: stashHashOf(projectId, folderPath),
      }),
      getHandler,
    )(client, projectId, folderPath, ...rest),
});
allow('cancel-git-graph-action', [isId, isPath, optional(isString(100))]);

// Commit what is staged, and pull the checked-out branch: the Commit of the
// phone's uncommitted changes and the Pull beside the branch in its History.
// Methods of their own rather than ids of run-git-graph-action, so the hello
// tells a phone whether this computer has them (an older one would refuse an
// unknown action id only once called). Both run through the window's action
// runner: the same lock per folder, timeout, progress and
// cancel-git-graph-action as on the computer. The branch is the one the phone
// showed ('HEAD' when detached, for a commit): a checkout made meanwhile stops
// either.
const isBranch = (v: unknown): v is string => isString(255)(v) && !v.startsWith('-');
allow('commit-project-git-staged', [isId, isPath, isString(100_000), isBranch], {
  run: (client: unknown, projectId: string, folderPath: string, ...rest: [message: string, expectedBranch: string]) => commitForPhone(getHandler)(client, projectId, folderPath, ...rest),
});
allow('pull-project-git-branch', [isId, isPath, isBranch], {
  run: (client: unknown, projectId: string, folderPath: string, expectedBranch: string) => pullForPhone(getHandler)(client, projectId, folderPath, expectedBranch),
});

// git init of a project folder that is not a repository (projects.ts refuses one that is), and the message the
// window's Write commit message button writes from what is staged (rules, no AI).
allow('init-project-folder-git', [isId]);
allow('get-project-git-commit-message', [isId, isPath]);

// The host gets this repository's commit author addresses for avatar lookups,
// so the phone confirms it with its user, naming the host, before it calls.
const isHostName = (v: unknown): boolean => v === null || (isString(253)(v) && /^[A-Za-z0-9.-]+(?::\d{1,5}$|$)/.test(v));
allow('set-git-graph-avatars-gitlab-host', [isId, isPath, isHostName], {
  run: (_client: unknown, projectId: string, folderPath: string, host: string | null) => wiring.setGitLabHost(projectId, folderPath, host),
});

const ARCHIVE = fields(
  {
    ref: isString(300),
    refType: oneOf('hash', 'branch', 'tag', 'remote-branch'),
    remote: optional(isText(200)),
    format: oneOf('zip', 'tar'),
    suggestedName: optional(isText(200)),
  },
  ['ref', 'refType', 'format'],
);
allow('create-git-graph-archive', [isId, isPath, ARCHIVE], {
  run: (client: unknown, projectId: string, folderPath: string, spec: ArchiveSpec) =>
    archiveForPhone({
      downloadsDir: wiring.downloadsDir,
      getHandler,
      remotesOf: remoteNames,
    })(client, projectId, folderPath, spec),
});
// The same archive, in a folder of the app that only the device that asked reads from.
allow('prepare-git-graph-archive', [isId, isPath, ARCHIVE], {
  run: (client: ClientHandle, projectId: string, folderPath: string, spec: ArchiveSpec) =>
    prepareDownload(client, async (fileIn) => {
      const answer = await writeArchive({ getHandler, remotesOf: remoteNames }, { projectId, folderPath, spec }, fileIn(`${fileNameOf(spec.suggestedName || spec.ref, 'archive')}.${spec.format}`));
      return { ...answer, path: answer?.error ? undefined : answer?.absPath };
    }),
});

allowEvent('git-graph-repo-changed');
allowEvent('git-graph-action-progress');

export { PHONE_ACTIONS, checkPhoneAction, archiveForPhone, commitForPhone, pullForPhone, wiring };
