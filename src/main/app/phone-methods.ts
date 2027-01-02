// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Remote methods that need to know which phone is calling, or are not IPC handlers, and what is
// let go of when a phone's connection closes. main.ts's parts that are made after these are read
// when a phone asks. Moved from main.ts unchanged.

import { present } from '../../common/unknown-values';
import { addSink } from '../broadcast';
import { register as registerAttachments } from '../ipc/attachments';
import { originOfClient } from '../local-client';
import { resolvePendingDiff, listPendingDiffs } from '../mcp-bridge';
import { closeDeviceDashboards } from '../remote-merge-queue-dashboard';
import { deviceDownloadsGone } from '../remote-downloads';
import { createRemoteDrafts, draftId, pathOfPlace, type RemoteDraftsDeps } from '../remote-drafts';
import { createRemoteFileWatch } from '../remote-file-watch';
import { createRemoteLineEnds } from '../remote-line-ends';
import { createFolder, listFoldersForPhone } from '../remote-files';
import '../remote-folder-files';
import { lensGone } from '../remote-lens';
import { createRemoteTasks } from '../remote-tasks';
import { createRemoteQuickOpen } from '../remote-quick-open';
import { createRepoPage } from '../remote-repo-page';
import { probeFile } from '../remote-listed-files';
import { createPinnedFiles, type PinChannel } from '../remote-pinned-files';
import { createPlanMove } from '../remote-plan-move';
import { createSessionFolders, type FolderChannel } from '../remote-session-folders';
import { createCodeMethods } from '../remote-code';
import { drawForRemote } from './terminal-io';
import type { CodeHost } from '../lsp/device-code';
import type { DraftStore } from '../file-drafts';
import type { ClientHandle } from '../remote-server';
import type { DraftPlace } from '../../../shared/src/remote/dto-drafts';
import type { OpenedFileAdded, OpenedFilesAnswer } from '../../../shared/src/remote/dto-files';
import type { createPhoneFileAccess } from './phone-files';
import type { NoticesModule, MainSession } from '../main-types';

type PhoneAccess = ReturnType<typeof createPhoneFileAccess>;
type Piece = Parameters<PhoneAccess['phoneFiles']['upload']>[3];

export interface PhoneMethodsDeps {
  ipcMain: Parameters<typeof registerAttachments>[0];
  attachmentsDir: string;
  files: PhoneAccess;
  /** The unsaved text of the editors (file-drafts.ts), and who tells of a change of it. */
  drafts: RemoteDraftsDeps['drafts'] & Pick<DraftStore, 'follow'>;
  emit: (channel: string, ...args: unknown[]) => void;
  codeHost: CodeHost;
  taskManager: Parameters<typeof createRemoteTasks>[0]['taskManager'];
  /** Whether a session known to the app ran in this folder. */
  hasSessionsIn: (folder: string) => boolean;
  activeSessions: Map<string, MainSession>;
  terminals: ReturnType<typeof import('./terminal-io').createRemoteTerminals<MainSession>>;
  terminalFanout: ReturnType<typeof import('../terminal-fanout').createTerminalFanout>;
  sessionNotices: ReturnType<NoticesModule['createSessionNotices']>;
  sessionAlerts: { opened: (sessionId: string) => unknown; snapshot: () => unknown };
  launcher: () => { runSchedule: (scheduleId: string, trusted: { origin: 'terminal' } | { unseen: boolean }) => unknown };
  projects: {
    changePlanLine: (projectId: string, line: { kind: string; lineNo: number; expected: unknown }, change: { done: boolean } | { text: unknown }) => unknown;
    addProjectFileBytes: (projectId: string, name: string, bytes: Buffer) => unknown;
  };
  getHandler: (channel: 'set-file-pinned' | 'remove-opened-file' | 'add-opened-files' | 'watch-file' | 'unwatch-file' | 'retry-plan-migration' | PinChannel | FolderChannel) => { fn: (event: null, ...args: unknown[]) => unknown } | null;
  describeOpenedFilesState: () => unknown;
  notificationMethods: object;
  dictations: () => { clientClosed: (client: ClientHandle) => unknown };
}

// The terminal a phone watches, and the size its screen gives it.
function terminalMethods({ activeSessions, terminals, terminalFanout }: PhoneMethodsDeps) {
  const { liveSession, resizeForRemote, fitAsWindow, releaseRemoteFit } = terminals;
  return {
    'attach-terminal': (client: ClientHandle, sessionId: string, sinceSeq?: number | null) => {
      const session = liveSession(sessionId);
      if (!session) throw new Error('This session is not running');
      drawForRemote(session);
      return terminalFanout.attach(session, sessionId, client, sinceSeq ?? null);
    },
    'detach-terminal': (client: ClientHandle, sessionId: string) => {
      const session = activeSessions.get(sessionId);
      if (session) {
        terminalFanout.detach(session, client);
        releaseRemoteFit(session, client);
      }
      return true;
    },
    // The desktop reflows too while a phone has the PTY at its size.
    'fit-terminal': (client: ClientHandle, ...[sessionId, cols, rows, card]: [sessionId: string, cols: number, rows: number, card?: boolean]) => {
      const session = liveSession(sessionId);
      if (!session) throw new Error('This session is not running');
      session.remoteFit = client;
      // Axiboard Server's own interface is what the desktop's window is there.
      if (originOfClient(client) === 'terminal') fitAsWindow(session, client, { cols, rows }, card === true);
      resizeForRemote(session, cols, rows);
      return { cols, rows };
    },
    'unfit-terminal': (client: ClientHandle, sessionId: string) => {
      const session = activeSessions.get(sessionId);
      const size = session ? releaseRemoteFit(session, client) : null;
      return size || (session?.pty ? { cols: session.pty.cols, rows: session.pty.rows } : null);
    },
  };
}

// Unread and needs-you marks, what needs the user, and the answers to a diff.
function sessionMethods({ sessionNotices, sessionAlerts, launcher }: PhoneMethodsDeps) {
  return {
    'get-session-notices': () => sessionNotices.snapshot(),
    'mark-read': (_client: ClientHandle, sessionId: string) => {
      sessionAlerts.opened(sessionId);
      return sessionNotices.setRead(sessionId, true);
    },
    'mark-unread': (_client: ClientHandle, sessionId: string) => sessionNotices.setRead(sessionId, false),
    'set-viewing': (client: ClientHandle, sessionId: string | null | undefined) => {
      if (sessionId) sessionAlerts.opened(sessionId);
      return sessionNotices.setViewing(client, sessionId || null);
    },
    'get-session-alerts': () => sessionAlerts.snapshot(),
    'list-pending-diffs': () => listPendingDiffs(),
    // From Axiboard Server's own interface a person started it, and is there to answer for it; from a phone nobody at
    // the computer sees it fail (remote-launch.ts).
    'run-schedule': (client: ClientHandle, scheduleId: string) => launcher().runSchedule(scheduleId, originOfClient(client) === 'terminal' ? { origin: 'terminal' } : { unseen: true }),
    'mcp-diff-response': (_client: ClientHandle, sessionId: string, diffId: string, action: string) => ({ ok: resolvePendingDiff(sessionId, diffId, action, null) }),
    'mcp-diff-accept-edited': (_client: ClientHandle, sessionId: string, diffId: string, content: string) => ({ ok: resolvePendingDiff(sessionId, diffId, 'accept-edited', content) }),
  };
}

/** What the window's own handler says of a dropped file (ipc/app-opened-files.ts). */
type Added = OpenedFilesAnswer & { added: string[]; rejected: { reason: string }[] };

function saidOfAdded({ added, rejected, opened, pinned, pinnedProjects }: Added): OpenedFileAdded {
  const [file] = added;
  return file === undefined ? { error: rejected[0]?.reason ?? 'Not added' } : { opened, pinned, pinnedProjects, added: file };
}

/** A handler of the window's own, with what it answers where that is read here. */
function handlerOf(getHandler: PhoneMethodsDeps['getHandler'], channel: 'add-opened-files'): { fn: (event: null, ...args: unknown[]) => Promise<Added> };
function handlerOf(getHandler: PhoneMethodsDeps['getHandler'], channel: 'watch-file' | 'unwatch-file'): { fn: (event: null, ...args: unknown[]) => { ok: boolean } };
function handlerOf(getHandler: PhoneMethodsDeps['getHandler'], channel: 'add-opened-files' | 'watch-file' | 'unwatch-file'): { fn: (event: null, ...args: unknown[]) => unknown } {
  return present(getHandler(channel), `handler of ${channel}`);
}

// The sidebar's Files tab, the folders, and the memories.
function listedFileMethods({ files, getHandler, describeOpenedFilesState }: PhoneMethodsDeps) {
  const { listedFiles, phoneMemories } = files;
  return {
    'list-folders': (_client: ClientHandle, dir: string | null | undefined, hidden: unknown) => listFoldersForPhone(dir || undefined, { hidden: !!hidden }),
    'create-folder': (_client: ClientHandle, dir: unknown, name: unknown) => createFolder(dir, name),
    'get-memories': () => phoneMemories(),
    // A phone pins only a file the lists already hold; unpinning is always allowed.
    'set-file-pinned': (_client: ClientHandle, filePath: string, pinned: boolean) => listedFiles.change(pinned ? filePath : null, () => present(getHandler('set-file-pinned'), 'handler of set-file-pinned').fn(null, filePath, pinned)),
    // The text of the opened files is not read again for the search index, which only the computer's own tab refreshes.
    'get-opened-files': () => describeOpenedFilesState(),
    'remove-opened-file': (_client: ClientHandle, filePath: string) => listedFiles.change(null, () => present(getHandler('remove-opened-file'), 'handler of remove-opened-file').fn(null, filePath)),
    ...createPinnedFiles({ inTurn: (apply) => listedFiles.change(null, apply), change: (channel, ...args) => present(getHandler(channel), `handler of ${channel}`).fn(null, ...args) }),
    'add-opened-file': (_client: ClientHandle, filePath: string) => listedFiles.change(null, async () => saidOfAdded(await handlerOf(getHandler, 'add-opened-files').fn(null, [filePath]))),
    'read-listed-file': (_client: ClientHandle, filePath: string) => listedFiles.read(filePath),
    'save-listed-file': (_client: ClientHandle, filePath: string, content: string, expectedVersion?: string) => listedFiles.save(filePath, content, expectedVersion),
  };
}

// A project's files and folders, one entry at a time.
function projectEntryMethods({ files, drafts }: PhoneMethodsDeps) {
  const { phoneFiles } = files;
  /** The unsaved text of a file that was renamed or moved goes with it. That of one in the Trash is kept: the device did not ask about it. */
  const followed = async <T extends object>(done: Promise<T>): Promise<T> => {
    const result = await done;
    if ('action' in result && (result.action === 'rename' || result.action === 'move')) drafts.follow(result);
    return result;
  };
  return {
    'list-project-directory': (_client: ClientHandle, projectPath: string, relativePath: string) => phoneFiles.list(projectPath, relativePath),
    'manage-project-entry': (_client: ClientHandle, projectPath: string, ...rest: [relativePath: string, action: string, newName?: string]) => followed(phoneFiles.manage(projectPath, ...rest)),
    'trash-project-entries': (_client: ClientHandle, projectPath: string, relativePaths: string[]) => phoneFiles.trashMany(projectPath, relativePaths),
    'upload-project-file-chunk': (_client: ClientHandle, projectPath: string, ...rest: [folderRelative: string, name: string, piece: Piece]) => phoneFiles.upload(projectPath, ...rest),
    'create-project-entry': (_client: ClientHandle, projectPath: string, ...rest: [folderRelative: string, name: string, kind: string]) => phoneFiles.create(projectPath, ...rest),
    'duplicate-project-entry': (_client: ClientHandle, projectPath: string, relativePath: string) => phoneFiles.duplicate(projectPath, relativePath),
    'paste-project-entry': (_client: ClientHandle, ...args: [sourcePath: string, sourceRelative: string, targetPath: string, targetRelative: string, mode: string]) => followed(phoneFiles.paste(...args)),
    'get-file-timeline': (_client: ClientHandle, projectPath: string, relativePath: string) => phoneFiles.timeline(projectPath, relativePath),
    'get-file-timeline-diff': (_client: ClientHandle, ...args: [projectPath: string, relativePath: string, hash: string | null | undefined, repoPath?: string, oldPath?: string]) => phoneFiles.timelineDiff(...args),
    'search-project-files': (client: ClientHandle, root: string, options: Parameters<typeof phoneFiles.search>[1]) => phoneFiles.search(root, options, client),
    'replace-in-project-files': (_client: ClientHandle, root: string, options: Parameters<typeof phoneFiles.replace>[1]) => phoneFiles.replace(root, options),
  };
}

// The unsaved text of a file, which the editors of the windows and of the other devices show too.
function draftMethods({ files, drafts, emit }: PhoneMethodsDeps) {
  return createRemoteDrafts({
    drafts,
    roots: files.readRoots,
    isListed: files.isListed,
    tell: (change) => {
      emit('draft-changed', change);
      emit('file-draft-changed', draftId(change.filePath), change.state);
    },
  });
}

/** Where a file a device may read is. */
const pathOf =
  ({ readRoots, isListed }: PhoneAccess) =>
  (place: DraftPlace): string | null =>
    pathOfPlace({ roots: readRoots, isListed }, place);

// The files a device has open, followed by the watches of the viewers.
function fileWatches({ files, getHandler }: PhoneMethodsDeps) {
  const ask = (channel: 'watch-file' | 'unwatch-file') => (filePath: string) => handlerOf(getHandler, channel).fn(null, filePath);
  return createRemoteFileWatch({
    pathOf: pathOf(files),
    probe: probeFile,
    watches: { watch: ask('watch-file'), unwatch: ask('unwatch-file') },
    addSink,
  });
}

// What the code of a file says, with the language servers of each device. A file that a rename moves takes its unsaved text with it.
const codeMethods = ({ codeHost, files, drafts }: PhoneMethodsDeps) => createCodeMethods({ ...codeHost, roots: files.phoneRoots, onMoved: ({ from, to }) => drafts.follow({ action: 'rename', filePath: from, newFilePath: to }) });

// The folders of the lists of sessions, and the move of a plan into the database.
function folderMethods({ getHandler }: PhoneMethodsDeps) {
  const change = (channel: 'retry-plan-migration' | FolderChannel, asked: string) => present(getHandler(channel), `handler of ${channel}`).fn(null, asked);
  return { ...createSessionFolders({ change }), ...createPlanMove({ change }) };
}

export function createPhoneMethods(deps: PhoneMethodsDeps) {
  const { ipcMain, attachmentsDir, files, taskManager, projects, sessionNotices, terminalFanout, activeSessions, terminals } = deps;
  const isSessionFolder = (folder: string): boolean => deps.hasSessionsIn(folder) || [...activeSessions.values()].some((session) => session.projectPath === folder);
  const phoneTasks = createRemoteTasks({ roots: files.phoneRoots, isSessionFolder, taskManager });
  const phoneAttachments = registerAttachments(ipcMain, attachmentsDir);
  const watches = fileWatches(deps);
  const code = codeMethods(deps);

  // A phone's change to a line of the plan, only if the line still holds the
  // text the phone saw there (remote-plan.ts), checked and made in one go on
  // the plan in the database (projects.ts changePlanLine).
  const remotePlanEdit =
    (channel: string) =>
    (_client: ClientHandle, projectId: string, ...rest: [kind: string, line: number, value: unknown, expected: unknown]) => {
      const [kind, line, value, expected] = rest;
      return projects.changePlanLine(projectId, { kind, lineNo: line, expected }, channel === 'set-plan-item' ? { done: !!value } : { text: value });
    };

  const localMethods = {
    ...terminalMethods(deps),
    ...sessionMethods(deps),
    ...listedFileMethods(deps),
    ...projectEntryMethods(deps),
    ...{ ...draftMethods(deps), ...watches.methods, ...code.methods, ...createRemoteLineEnds({ pathOf: pathOf(files), probe: probeFile }) },
    ...folderMethods(deps),
    ...{ ...createRepoPage({ roots: files.phoneRoots }), ...createRemoteQuickOpen({ roots: files.phoneRoots }) },
    // plan.md, plan-tracker.md and todos.md of a project whose plan is in the
    // database are read (and plan.md saved) there (remote-plan.ts withPlanFiles).
    ...files.phonePlanFiles,
    'add-project-file-bytes': (_client: ClientHandle, projectId: string, name: string, base64: string) => projects.addProjectFileBytes(projectId, name, Buffer.from(base64, 'base64')),
    'save-session-attachment': (_client: ClientHandle, sessionId: string, name: string, base64: string) => phoneAttachments.save(sessionId, name, Buffer.from(base64, 'base64')),
    ...phoneTasks.methods,
    ...deps.notificationMethods,
    'set-plan-item': remotePlanEdit('set-plan-item'),
    'edit-plan-item': remotePlanEdit('edit-plan-item'),
  };

  const onClientClosed = (client: ClientHandle) => {
    sessionNotices.clientClosed(client);
    terminalFanout.detachClient(client);
    closeDeviceDashboards(client);
    deviceDownloadsGone(client);
    lensGone(client);
    for (const { gone } of [watches, code]) gone(client);
    deps.dictations().clientClosed(client);
    for (const session of new Set(activeSessions.values())) terminals.releaseRemoteFit(session, client);
  };

  return { localMethods, onClientClosed };
}
