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
  'license-documents-list': LicenseDocumentsApi['list'];
  'license-documents-read': LicenseDocumentsApi['read'];
}

/** A name that is no channel does not compile. */
type Channels = Partial<Record<keyof Members | keyof Here, true>>;

export const COMPUTER = {
  ...AGENT_COMPUTER,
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
  // Node Knowledge: a file of runtime traces, the program at a path of this computer, where the Lens is served.
  'knowledge-import-traces-file': true,
  'set-knowledge-global': true,
  'knowledge-lens': true,
  // The Lens's own two settings, which a phone may not set.
  'set-knowledge-config': true,
  // A search that reads the files Git ignores too: a phone's never does.
  'search-project-files': true,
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
