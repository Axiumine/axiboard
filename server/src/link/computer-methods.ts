// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The channels that only the computer has: here the terminal interface is the computer. link.computer() calls the
// engine's own handler of the channel, so what the desktop app checks is checked here too. The list is closed on
// purpose: a channel is added when a view needs it, after its handler has been read (server/AGENTS.md says how). The
// phone's list (src/main/remote-api.ts) never grows because of it.
//
// To open a channel, add its name to COMPUTER: link.computer('its-name', ...) is then typed as window.api is. The
// preload's table (src/common/ipc/api-table.ts) says which member calls the channel, and types.d.ts what it takes and
// gives, so no type is written here.
import type { GitGraphActionResult, GraphData } from '@axiboard/shared/remote/dto-git';
import type { PrTextsAnswer } from '@axiboard/shared/pulls-search-model';
import type { ProjectTasksAnswer, TaskRun } from '@axiboard/shared/remote/dto-actions';
import type { ApiTable } from '../../../src/common/ipc/api-table';
import type { LicenseDocumentsApi, WindowApi } from '../../../src/common/ipc/types';
import { AGENT_COMPUTER } from './agent-methods';

/** The member of window.api that calls each channel. Its listeners (`on...`) are left out: nothing calls them. */
type Members = { [Name in keyof ApiTable as ApiTable[Name]['kind'] extends 'on' ? never : ApiTable[Name]['channel']]: Name };

/** Where the terminal takes something else than window.api, or the preload's table has no line. */
interface Here {
  // The desktop app asks for the file in a dialog: here its path comes with the call (engine/link.ts).
  'export-installers': (filePath: string) => ReturnType<WindowApi['exportInstallers']>;
  // The traces file of Node Knowledge likewise, before what the channel takes.
  'knowledge-import-traces-file': (filePath: string, id: string, folder: string, label: string | null) => ReturnType<WindowApi['knowledgeImportTracesFile']>;
  'import-installers': (filePath: string) => ReturnType<WindowApi['importInstallers']>;
  // window.api types its answer as unknown: here it is what the search reads.
  'get-pull-request-texts': (projectId: string, folder: string, opts: { numbers: number[]; remote?: string }) => Promise<PrTextsAnswer>;
  'license-documents-list': LicenseDocumentsApi['list'];
  'license-documents-read': LicenseDocumentsApi['read'];
  // A task's list and run in the shapes they have, which window.api types loosely; `startedAt` names the run on screen.
  'list-project-tasks': (folder: string) => Promise<ProjectTasksAnswer>;
  'get-task-run': (folder: string, label: string) => Promise<TaskRun | null>;
  'stop-task': (folder: string, label: string, startedAt: number | null) => Promise<unknown>;
  'restart-task': (folder: string, label: string, startedAt: number | null) => Promise<unknown>;
  // A CLI the user added, opened in a terminal of a folder: the window's open-terminal takes it from a window alone
  // (engine/link.ts).
  'start-other-cli': (otherCliId: string, place: { projectPath: string; projectId?: string; trackId?: string }) => Promise<{ sessionId: string } | { error: string }>;
  // The History's, with as many branches as are picked: a phone's method takes a thousand names at most.
  'get-project-git-graph': (id: string, folder: string, options: Readonly<Record<string, unknown>>) => Promise<GraphData>;
  'run-git-graph-action': (id: string, folder: string, action: 'resetFileToRevision', params: { commit: string; relPath: string }) => Promise<GitGraphActionResult>;
  // The picture comes as its bytes: a terminal has no preview address to read it from (engine/git-graph-doors.ts).
  'get-git-graph-avatar-url': (id: string, folder: string, email: string) => Promise<{ picture?: string | undefined }>;
  'confirm-git-graph-avatars-gitlab-host': (id: string, folder: string, host: string | null) => Promise<{ ok?: boolean; error?: string; cancelled?: boolean }>;
  // As a phone chooses an engine of dictation: window.api has no member for it.
  'use-speech-engine': (id: string) => Promise<{ error: string | null }>;
}

/** A name that is no channel does not compile. */
type Channels = Partial<Record<keyof Members | keyof Here, true>>;

export const COMPUTER = {
  ...AGENT_COMPUTER,
  // The first start (views/first-steps), answered behind the window's handlers (engine/link.ts), and what GitHub says of
  // a star for the box that asks for one (views/support).
  'get-first-steps': true,
  'end-first-steps': true,
  // The global settings as they are saved: the first steps tell a permission mode never saved from Claude Code's own
  // setting chosen, which get-global-settings gives as the same null.
  'get-setting': true,
  'get-github-star': true,
  // The notice that Claude runs in Bypass, said once (views/settings), behind the window's handlers too.
  'get-bypass-notice': true,
  'end-bypass-notice': true,
  // The CLIs of Settings › CLIs › Other CLIs: a command is read and saved on the computer alone.
  'get-other-clis': true,
  'save-other-cli': true,
  'remove-other-cli': true,
  'start-other-cli': true,
  'remote-access-status': true,
  'remote-access-set-enabled': true,
  'remote-access-set-port': true,
  'remote-access-start-pairing': true,
  'remote-access-cancel-pairing': true,
  'remote-access-list-devices': true,
  'remote-access-revoke-device': true,
  'remote-tunnel-setup': true,
  'remote-tunnel-remove': true,
  'external-apps-state': true,
  'external-apps-set-on': true,
  'external-apps-add': true,
  'external-apps-update': true,
  'external-apps-renew': true,
  'external-apps-remove': true,
  /** The names of all the files of the folders, as Go to File reads them (src/main/quick-open.ts). */
  'list-project-file-names': true,
  'save-installer': true,
  'export-installers': true,
  'import-installers': true,
  'license-documents-list': true,
  'license-documents-read': true,
  // As the window saves a task: with its agent (`agentProfileId`), which a phone cannot set.
  'create-schedule': true,
  'update-schedule': true,
  // What a new session was started with, until it has its transcript: a split "like this session" repeats it.
  'get-session-launch': true,
  'forget-session-launch': true,
  // A project's agent setup with the lines of local.sh, which a device does not get.
  'get-agent-setup-changes': true,
  // The viewer beside a terminal reads and saves any file of this computer, as the desktop's does: a link of a terminal,
  // a file an agent opened, a session's own folder.
  'read-file-for-panel': true,
  'save-file-for-panel': true,
  // A project's brief with the version that was read, so a change made since is not written over: a phone sends none.
  'save-project-brief': true,
  // Git's staged copy of a file, which the editor marks the changed lines against.
  'get-file-change-base': true,
  /** Any folder: a phone's method of the same name takes a project's folders alone. */
  'list-project-directory': true,
  // Rename of a session's file browser, in any folder too. Its Trash stays the phone's method: the window's handler asks
  // in a dialog that nobody here would see.
  'manage-project-entry': true,
  'resolve-terminal-files': true,
  // An interface an agent showed, by the id in its axiboard-ui:// link, as the desktop's window of one reads it.
  'get-gen-ui': true,
  'answer-place-folder': true,
  // The lists of sessions: who continues whom, a squad's messages, and "Add Folder" and "Hide Folder".
  'get-handoffs': true,
  'get-squad-story': true,
  'add-project': true,
  'remove-project': true,
  // Read as the window reads them, so that a setting for the phones ("Agent's Words in the Phones' Alerts") binds the
  // phones alone: the command of a permission, the open questions, the Overview's sources and the notifications.
  'get-asked-permission': true,
  'get-open-questions': true,
  'read-overview-source': true,
  'get-notifications': true,
  // A file on screen follows what is written to it (the event 'file-changed').
  'watch-file': true,
  'unwatch-file': true,
  // A notification clicked: read, and whether what it is about is still there. No window of the terminal's is opened.
  'open-notification': true,
  // The Claude plan files, read with the path the editor then opens, and "Retry" of a plan still in its files.
  'read-plan': true,
  'retry-plan-migration': true,
  // Projects: the tasks running in their folders, the web page of a folder's repository, files of any size added to a
  // project, and the Claude accounts with the one last used in a folder, as the window reads them.
  'list-tasks-for-projects': true,
  'get-folder-repo-url': true,
  'add-project-files': true,
  'get-claude-accounts': true,
  // Codex's usage read again now, as the desktop's button in Stats asks: a phone's method takes no such word.
  'get-codex-usage': true,
  // Node Knowledge: a file of runtime traces, the program at a path of this computer, where the Lens is served.
  'knowledge-import-traces-file': true,
  'set-knowledge-global': true,
  'knowledge-lens': true,
  // The Lens's own two settings, which a phone may not set.
  'set-knowledge-config': true,
  // A search that reads the files Git ignores too: a phone's never does.
  'search-project-files': true,
  // The History, read and a file of it reset as the window does them; the authors' pictures and the GitLab they come from,
  // which is set after the interface has asked the window's question (engine/git-graph-doors.ts).
  'get-project-git-graph': true,
  'run-git-graph-action': true,
  'get-git-graph-avatar-url': true,
  'confirm-git-graph-avatars-gitlab-host': true,
  // The editor's language servers, Format Document and what the code graph says of a symbol (engine/lsp-doors.ts).
  'lsp-open': true,
  'lsp-send': true,
  'lsp-close': true,
  'lsp-restart': true,
  'editor-format': true,
  'editor-find-definition': true,
  'editor-find-usages': true,
  'editor-find-relatives': true,
  'editor-usage-counts': true,
  // The Opened files list: a file of the computer added by its path, the pins and their order.
  'add-opened-files': true,
  // A phone pins only what the lists hold: the window pins one listed for its editor's tab too.
  'set-file-pinned': true,
  'move-pinned-file': true,
  'set-files-project-pinned': true,
  'move-pinned-files-project': true,
  // A file as it was at a commit, as the Timeline opens it.
  'get-file-at-commit': true,
  // What a link of a document names, for the Markdown and HTML previews.
  'resolve-document-link': true,
  // Files of elsewhere on the computer moved into a folder of the tree, as the window moves those dropped on its own.
  'paste-project-entry': true,
  // The editor's unsaved text, kept as the desktop's viewer keeps it, and the files that have some.
  'draft-get': true,
  'draft-set': true,
  'draft-remove': true,
  'list-drafts': true,
  // GitHub and GitLab: the remote chosen for each repository, the texts the search of the pull requests reads, the
  // others that change the same files, and a resolution of conflicts, committed and pushed after a yes.
  'get-chosen-remotes': true,
  'get-pull-request-texts': true,
  'get-overlapping-pulls': true,
  'resolve-pull-conflicts': true,
  // Tasks of any folder, as the window has them (a worktree's too, and one of no project), with their terminal's size: a
  // phone's methods take a project's folders alone and resize nothing.
  'list-project-tasks': true,
  'get-task-run': true,
  'start-task': true,
  'stop-task': true,
  'restart-task': true,
  'stop-all-tasks': true,
  'task-input': true,
  'task-resize': true,
  // The use of the user's own skills with their files, which a phone does not get: an entry opens its file.
  'get-skill-usage': true,
  // The keyboard shortcuts of this computer, as its window keeps them (Settings › Shortcuts): a phone has none.
  'get-shortcuts': true,
  'set-shortcut': true,
  'reset-shortcuts': true,
  // A hunk discarded: the engine takes it out of the working file as bytes ('discard'), which a phone's list refuses.
  'stage-project-git-lines': true,
  // All that a branch has more than its main branch, and the comments on a diff: the sessions they can go to, and the
  // message, made and put in a session's prompt by the engine, never sent. A phone has none.
  'get-branch-changes': true,
  'get-branch-diff': true,
  'get-diff-comment-sessions': true,
  'draft-diff-comments': true,
  // Before the Chat types a message: what waits unsent in the session's prompt, and its turn to be typed.
  'claim-prompt': true,
  // The voice (views/voice) and its settings. The window's handlers refuse a caller with no page, so the engine's door
  // for this terminal answers them (engine/voice-doors.ts). Typed words are commands and never a yes.
  'get-voice-turns': true,
  'say-to-voice': true,
  'pick-for-voice': true,
  'voice-list-in-sight': true,
  'stop-voice-thinking': true,
  'answer-app-command': true,
  'get-voice-board': true,
  'voice-plan-in-sight': true,
  'approve-voice-plan': true,
  'act-on-voice-plan': true,
  'get-voice-thinkers': true,
  'disallow-voice-thinker': true,
  'get-speech': true,
  'download-speech-engine': true,
  'cancel-speech-download': true,
  'delete-speech-engine': true,
  'use-speech-engine': true,
  'get-local-model': true,
  'download-local-model': true,
  'cancel-local-model-download': true,
  'try-local-model': true,
} as const satisfies Channels;

export type ComputerMethod = keyof typeof COMPUTER;

type Call<Name> = Name extends keyof WindowApi ? WindowApi[Name] : never;

/** What each open channel takes and gives. */
export type ComputerMethods = {
  [M in ComputerMethod]: M extends keyof Here ? Here[M] : M extends keyof Members ? Call<Members[M]> : never;
};

type ParamsOf<F> = F extends (...params: infer P) => unknown ? P : never;
type AnswerOf<F> = F extends (...params: never) => infer R ? Awaited<R> : never;

export type ComputerParams<M extends ComputerMethod> = ParamsOf<ComputerMethods[M]>;
export type ComputerResult<M extends ComputerMethod> = AnswerOf<ComputerMethods[M]>;
