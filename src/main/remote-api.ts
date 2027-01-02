// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a paired phone may call, and which events it receives.
//
// Remote access is an explicit whitelist: a channel the desktop adds later is
// not callable from a phone until it is listed here, with a check for each
// parameter. Methods call the same handler the window's IPC does
// (ipc-registry.js). Channels that act on the desktop itself (native dialogs,
// Finder, the clipboard, the updater) are deliberately absent.

import { fieldsOf, isList } from '../common/unknown-values';
import { originOfClient } from './local-client';
import { savingFor } from './text-line-ends';
import { arrayOf, fields, forPhone, isBool, isInt, isPath, isPlainObject, isRelative, oneOf, optional, type Check } from './remote-checks';
import { DEVICE_ANSWER_BYTES } from './remote-limits';
import { phoneWords } from './remote-typing';
import { isLaunchSpec } from './remote-launch-checks';
import { byCodeUnit } from './knowledge-text';

// --- Parameter checks ---

export type { Check };
/** A method a module implements itself: called with the calling phone first. Any typed parameters fit. */
export type LocalMethod = { run(...args: unknown[]): unknown }['run']; // written as a method, so that typed parameters fit

interface MethodSpec {
  channel: string;
  params: Check[];
  local: boolean;
  run: LocalMethod | null;
  /** What the computer gives the handler after the phone's own parameters: fixed, or by who calls. */
  added: unknown[] | ((client: unknown) => unknown[]);
}

const isString =
  (max = 4096): Check =>
  (v) =>
    typeof v === 'string' && v.length <= max;
const isId = isString(200);
// A phone's upload travels in one message (the protocol's frame limit is 16 MB).
export const MAX_PHONE_UPLOAD_BYTES = 8 * 1024 * 1024;
const MAX_BASE64_LENGTH = Math.ceil(MAX_PHONE_UPLOAD_BYTES / 3) * 4;
const isBase64: Check = (v) => typeof v === 'string' && v.length <= MAX_BASE64_LENGTH && /^[A-Za-z0-9+/]*={0,2}$/.test(v);
const isVersion: Check = (v) => typeof v === 'string' && /^[0-9a-f]{40}$/.test(v);

const METHODS = new Map<string, MethodSpec>();

/**
 * Allow a method. `params` is one check per positional parameter; extra
 * parameters are refused. The method name is the IPC channel, unless
 * `channel` says otherwise. A `local` method is not an IPC handler but a
 * function given to createRemoteApi, called with the phone that asked first:
 * the ones that need to know who is calling (attaching a terminal). A module
 * that implements a method itself passes it as `run`, called the same way.
 * `added` is what a handler gets after the phone's parameters, which the phone
 * can neither see nor send.
 */
export function allow(method: string, params: Check[] = [], { channel = method, local = false, run = null, added = [] }: { channel?: string; local?: boolean; run?: LocalMethod | null; added?: MethodSpec['added'] } = {}): void {
  METHODS.set(method, { channel, params, local, run, added });
}

// Sessions
allow('get-projects', [optional(isBool)]);
allow('get-active-sessions');
allow('get-active-terminals');
allow('get-session-states');
allow('get-harnesses');
allow('get-codex-models');
// The command catalog of a session (command-catalog.js), asked by the
// session's id: a phone never names a folder for the desktop to read.
allow('get-command-catalog-clis');
allow('get-command-catalog', [isId, optional(fields({ cli: isId, runtime: isId }))]);
allow('get-effective-settings', [optional(isPath)]);
allow('get-session-last-message', [isId]);
allow('read-session-entries', [isId, optional(isInt(0, Number.MAX_SAFE_INTEGER))], { added: [DEVICE_ANSWER_BYTES] });
// Only the last entries, for a first look at a long conversation.
allow('read-session-tail', [isId, isInt(1, 5000)], { added: [DEVICE_ANSWER_BYTES] });
// Then the messages before those, a few at a time.
allow('read-session-before', [isId, isInt(0, Number.MAX_SAFE_INTEGER), isInt(1, 100)], { added: [DEVICE_ANSWER_BYTES] });
allow('search', [isString(20), isString(500), optional(isBool)]);
allow('search-session-ids', [isString(500), optional(arrayOf(isId, 5000))]);
// The Sessions tab's "Search in messages": the first or last `n` messages, or
// all of them, and the last message of the closed sessions it lists.
allow('search-sessions', [isString(500), optional(fields({ which: oneOf('first', 'last', 'all'), n: isInt(1, 20) }))]);
allow('get-session-previews', [arrayOf(isId, 200)]);
allow('toggle-star', [isId]);
// A project's pinned sessions, in the order they were dragged into.
allow('set-pinned-order', [arrayOf(isId, 1000)]);
allow('rename-session', [isId, optional(isString(200))]);
allow('archive-session', [isId, isInt(0, 1)]);
allow('stop-session', [isId]);
allow('set-session-assignment', [isId, optional(isId), optional(isId)]);
allow('launch-session', [isLaunchSpec], { added: (client) => [originOfClient(client)] });

// Unread and needs-you marks: the window keeps them (session-notices.js).
allow('get-session-notices', [], { local: true });
allow('mark-read', [isId], { local: true });
allow('mark-unread', [isId], { local: true });
// The session on the phone's screen (or null), which then counts as seen.
allow('set-viewing', [optional(isId)], { local: true });
// The alerts that stand (session-alerts.js): a phone that connects asks for
// the ones it missed.
allow('get-session-alerts', [], { local: true });

// IDE diffs from sessions started with IDE emulation. The first answer wins,
// from the window or any phone, which may also accept it with its text edited.
allow('list-pending-diffs', [], { local: true });
allow('mcp-diff-response', [isId, isId, (v) => v === 'accept' || v === 'reject'], { local: true });
allow('mcp-diff-accept-edited', [isId, isId, isString(MAX_PHONE_UPLOAD_BYTES)], { local: true });

// What changed in a project's agent setup (ipc/agent-setup.ts): a device sees no line of local.sh.
allow('get-agent-setup-changes', [isId], { channel: 'get-agent-setup-changes-device' });
allow('accept-agent-setup', [isId, isString(64)]);

// The questions of sessions (manage/confirmations.ts): a phone answers one as a window does, but those for the computer alone,
// which it is not told of (ipc/confirmations.ts).
allow('get-confirmations');
allow('answer-confirmation', [isId, isBool]);

// Terminals: output comes per session, to the phones attached to it.
allow('attach-terminal', [isId, optional(isInt(0, Number.MAX_SAFE_INTEGER))], { local: true });
allow('detach-terminal', [isId], { local: true });
// A phone's is named to the handler, which refuses what it would send unseen (ipc/terminals.ts).
allow('terminal-input', [isId, isString(65536)], { added: (client) => (client && originOfClient(client) === 'phone' ? [client] : []) });
// Resizing reflows the desktop's view too, so only on an explicit request.
// The fourth says that it is a card of Axiboard Server, which gives the size back when it goes.
allow('fit-terminal', [isId, isInt(20, 500), isInt(5, 300), optional(isBool)], { local: true });
allow('unfit-terminal', [isId], { local: true });

// Projects
const isName = isString(200);
const isFolderSpec = fields(
  {
    path: isPath,
    mode: optional(oneOf('in-place', 'worktree')),
    branch: optional(isName),
    copyEnv: optional(arrayOf(isName, 50)),
  },
  ['path'],
);
allow('get-project-tree', [optional(isBool)]);
allow('get-projects-root');
allow('list-templates');
allow('create-project', [
  fields(
    {
      name: isName,
      folders: optional(arrayOf(isFolderSpec, 100)),
      branchName: optional(isName),
      sharedBranch: optional(isBool),
      template: optional(isName),
    },
    ['name'],
  ),
]);
allow('update-project', [
  isId,
  fields({
    name: isName,
    status: oneOf('active', 'done'),
    sharedBranch: isBool,
    branchName: optional(isName),
    defaultCwd: optional(isPath),
    claudeConfigDir: optional(isString(4096)),
    snoozedUntil: optional(isString(40)),
    starred: isBool,
  }),
]);
// The Starred section, in the order it was dragged into.
allow('set-starred-order', [arrayOf(isId, 1000)]);
// A project's picture: read to show it in the project's square, and set from a
// file picked on the phone (a name and its bytes), which the computer makes into the icon.
allow('get-project-icon', [isId]);
allow('import-project-icon', [isId, isString(255), isBase64]);
// Back to the initials: the window's set-project-icon with no picture.
allow('remove-project-icon', [isId], { channel: 'set-project-icon', added: [null] });
// Forgets the project; its folder stays on disk.
allow('delete-project', [isId]);
allow('create-track', [isId, fields({ name: isName, cwd: optional(isPath), cli: optional(isString(40)) }, ['name'])]);
allow('update-track', [
  isId,
  fields({
    name: isName,
    cwd: optional(isPath),
    cli: optional(isString(40)),
    status: oneOf('active', 'done'),
    sortOrder: isInt(-1e6, 1e6),
  }),
]);
allow('delete-track', [isId, optional(fields({ archiveSessions: isBool }))]);
allow('attach-project-folder', [isId, isFolderSpec]);
allow('detach-project-folder', [isId, isPath, optional(fields({ removeWorktree: isBool, force: isBool }))]);
// The folder picker the window gets from the system (remote-files.js).
allow('list-folders', [optional(isPath), optional(isBool)], { local: true });
// Its New Folder: one name inside the folder the picker shows.
allow('create-folder', [isPath, isString(255)], { local: true });

// The plan: plan-tracker.md ('plan') and todos.md ('todos'). Lines are 0-based;
// a change to a line carries the text the phone saw there, checked first, so
// a plan that moved meanwhile is not changed in the wrong place.
const isPlanFile = oneOf('plan', 'todos');
const isLine = isInt(0, 1_000_000);
const isItemText: Check = (v) => typeof v === 'string' && isString(2000)(v) && !/[\r\n]/.test(v);
allow('get-project-plan', [isId]);
allow('set-plan-item', [isId, isPlanFile, isLine, isBool, isString(2000)], { local: true });
allow('edit-plan-item', [isId, isPlanFile, isLine, isItemText, isString(2000)], { local: true });
allow('append-plan-item', [isId, isPlanFile, isItemText]);
allow('create-project-file', [isId, oneOf('plan.md', 'plan-tracker.md', 'todos.md', 'memory.md', 'note.md'), optional(isString(2_000_000))]);
// Since 1.5 the plan is in the database (plan-store.ts): a phone that knows
// these changes its phases, items and todos by id, all of a list or none, and
// saves the plan's text from the revision it read (a text that changed
// meanwhile answers { conflict, revision, body }). `id`, `phase` and `after`
// are an entry's id, or the `ref` of one added earlier in the same list;
// `after` null is the first place, left out the last.
const isPlanOp = fields(
  {
    op: oneOf('add_phase', 'add_item', 'add_todo', 'set_done', 'set_text', 'delete', 'restore', 'archive', 'unarchive', 'move'),
    id: isId,
    phase: isId,
    text: isItemText,
    done: optional(isBool),
    after: optional(isId),
    ref: isString(100),
  },
  ['op'],
);
allow('apply-plan-ops', [isId, arrayOf(isPlanOp, 200)]);
allow('save-project-brief', [isId, isString(2_000_000)]);
// The Preload tab: the local.sh of the project folder and of each attached folder
// (projects.js checks that the folder is one of the project's). Reading and saving
// one goes through read-project-file and save-project-file.
allow('project-env-files', [isId]);
allow('create-project-env-file', [isId, isPath]);
allow('exclude-project-env-file', [isId, isPath]);

// Files, inside a project's folders only (remote-files.js), and Claude's plans to read and save.
allow('list-recent-project-files', [isId]);
// Claude's plans, for the Plans tab (get-plans gives no text): a plan is read and saved with
// read-project-file and save-project-file in Claude's plans folder, which locate-file names.
allow('get-plans');
// A plan's steps added to a project's plan; `dir` names the plans folder of another account.
allow('adopt-plan', [isId, isString(255), optional(fields({ dir: isString(4096) }))]);
// How many plans and opened files there are, for the numbers on the tabs' icons.
allow('get-sidebar-counts');
allow('list-project-directory', [isPath, isRelative], { local: true });
allow('read-project-file', [isPath, isRelative], { local: true });
// Where a path a session mentions is (absolute, ~/, or relative to the session's folder `cwd`):
// the folder and relative path to open it with, if it is in one a phone may read.
allow('locate-file', [isString(4096), optional(isPath)], { local: true });
// Any file of those folders, for the phone to download: a piece of it from a byte offset.
allow('read-project-file-chunk', [isPath, isRelative, isInt(0, Number.MAX_SAFE_INTEGER)], { local: true });
// A save may carry the version the phone read (sha1); if the file has changed since, nothing is written.
allow('save-project-file', [isPath, isRelative, isString(2_000_000), optional(isVersion)], { local: true });
// Rename or move to the Trash only; revealing in Finder would act on the Mac's screen.
allow('manage-project-entry', [isPath, isRelative, oneOf('rename', 'trash'), optional(isString(255))], { local: true });
allow('trash-project-entries', [isPath, arrayOf(isRelative, 5000)], { local: true });
// A file from the phone into a folder, a piece at a time (remote-files.js): `upload` names it,
// `last` puts it in the folder, `conflict` says what an entry of that name already there becomes.
allow(
  'upload-project-file-chunk',
  [
    isPath,
    isRelative,
    isString(255),
    fields(
      {
        upload: (v) => typeof v === 'string' && /^[A-Za-z0-9_-]{16,64}$/.test(v),
        offset: isInt(0, Number.MAX_SAFE_INTEGER),
        base64: optional(isBase64),
        last: optional(isBool),
        conflict: optional(oneOf('replace', 'keep-both')),
        abort: optional(isBool),
      },
      ['upload', 'offset'],
    ),
  ],
  { local: true },
);
// The explorer of the Files tab: a new file or folder (name may hold "/"), a copy next to an
// entry, a copied or cut entry pasted into a folder of the same or another known root.
allow('create-project-entry', [isPath, isRelative, isString(1000), oneOf('file', 'folder')], { local: true });
allow('duplicate-project-entry', [isPath, isRelative], { local: true });
allow('paste-project-entry', [isPath, isRelative, isPath, isRelative, oneOf('copy', 'move')], { local: true });
// The Timeline of a file: the commits that changed it, and the file before and after one (hash null: uncommitted).
allow('get-file-timeline', [isPath, isRelative], { local: true });
allow('get-file-timeline-diff', [isPath, isRelative, (v) => v === null || isString(64)(v), optional(isString(4096)), optional(isString(4096))], { local: true });
// Search and replace across a folder, as the Files tab's Search does.
const isSearchQuery = {
  query: isString(1000),
  isRegex: optional(isBool),
  matchCase: optional(isBool),
  wholeWord: optional(isBool),
  preserveCase: optional(isBool),
  include: optional(isString(2000)),
  exclude: optional(isString(2000)),
};
const isReplaceMatch = fields({ line: isInt(1, 100_000_000), column: isInt(0, 100_000_000), length: isInt(0, 100_000_000), text: isString(100_000) }, ['line', 'column', 'text']);
allow('search-project-files', [isPath, fields({ ...isSearchQuery, maxResults: optional(isInt(1, 20000)) }, ['query'])], { local: true });
allow(
  'replace-in-project-files',
  [
    isPath,
    fields(
      {
        ...isSearchQuery,
        replace: isString(100_000),
        files: arrayOf(fields({ path: isRelative, matches: optional(arrayOf(isReplaceMatch, 20000)) }, ['path']), 20000),
      },
      ['query', 'replace', 'files'],
    ),
  ],
  { local: true },
);
// The sidebar's Files tab: its opened and pinned files and the agent files, wherever
// they are, and pinning or dropping one. Its files are read and saved one by one, only
// those the lists hold (remote-listed-files.js): their folders stay closed to the phone.
// get-memories is local: main remembers the agent files it answered with; set-file-pinned too,
// so a phone cannot add a file of its choosing to the lists by pinning it; get-opened-files, so
// it does not reindex. A file is opened off the main thread before it is read or saved: a macOS
// prompt for a guarded folder (Downloads, Documents…) would otherwise freeze the app.
allow('get-opened-files', [], { local: true });
allow('get-memories', [], { local: true });
allow('set-file-pinned', [isPath, isBool], { local: true }); // main: only a file the lists already hold
allow('remove-opened-file', [isPath], { local: true });
allow('read-listed-file', [isPath], { local: true });
allow('save-listed-file', [isPath, isString(2_000_000), optional(isVersion)], { local: true });
// Bytes into the project's added-files folder.
allow('add-project-file-bytes', [isId, isString(255), isBase64], { local: true });
// A photo or file for a session, saved under the data folder (remote-attachments.js); the answer carries the path to paste.
allow('save-session-attachment', [isId, isString(255), isBase64], { local: true });

const isScheduleCondition = fields({ commits: isBool, checks: isBool, pulls: isBool, command: optional(isString(4000)) });
// Schedules: the timings the window offers (no cron, which only comes from imported files).
const scheduleFields = {
  name: isName,
  prompt: isString(100000),
  trackId: optional(isId),
  every: oneOf('15m', '30m', 'hour', 'day', 'weekdays', 'week', 'once'),
  atHour: optional(isInt(0, 23)),
  atMinute: optional(isInt(0, 59)),
  weekday: optional(isInt(0, 6)),
  runAt: optional(isString(40)),
  cli: optional(isString(40)),
  enabled: isBool,
  catchUp: isBool,
  sessionConfig: isPlainObject,
  // A command in it runs on the computer: a paired device can run any command already, and its app shows it in full first.
  condition: optional(isScheduleCondition),
  // Saving it approves the agent for this task, as at the computer. A phone that does not name it leaves it as it is.
  agentProfileId: optional(isId),
};
allow('list-schedules');
allow('create-schedule', [fields({ ...scheduleFields, projectId: optional(isId), cwd: optional(isPath) }, ['name', 'prompt'])]);
allow('update-schedule', [isId, fields(scheduleFields)]);
allow('delete-schedule', [isId]);
allow('resolve-schedule-launch', [isId]);
// Run now, with the schedule's own options (remote-launch.js).
allow('run-schedule', [isId], { local: true });
allow('get-schedule-context', [fields({ projectId: optional(isId), trackId: optional(isId), cwd: optional(isPath), cli: optional(isString(40)), agentProfileId: optional(isId) })]);
allow('get-project-git-status', [isId, optional(isPlainObject)]);
allow('get-project-git-info', [isId]);
// Which of Git and Mercurial it has: its page offers each of the two screens only then. The Mercurial screen
// calls the Git methods with the project id scoped to Mercurial (shared/src/vcs-id.ts).
allow('get-project-vcs', [isId]);
// Which services its repositories are on, for the views of the Git tab; `fresh` after a sign-in to a GitLab server.
allow('get-project-forges', [isId, optional(fields({ fresh: optional(isBool) }))]);
allow('get-project-git-diff', [isId, isPath, isString(4096), optional(oneOf('unstaged', 'staged'))]);
// Staging, as the Git tab does it: whole files, or the picked lines of one side's diff.
allow('stage-project-git-files', [isId, isPath, (v) => v === null || arrayOf(isString(4096), 5000)(v), isBool]);
allow('stage-project-git-lines', [isId, isPath, isString(4096), oneOf('unstaged', 'staged'), isVersion, arrayOf(isInt(0, 10_000_000), 200_000)]);
// The Changes list's row menu: discard working-tree changes (null: all of them; untracked files go to
// the Trash on the computer, after the phone asked), add paths to .gitignore, optionally leaving Git too.
allow('discard-project-git-files', [isId, isPath, (v) => v === null || arrayOf(isString(4096), 5000)(v)]);
// The last one, from a newer phone: the folders it asked about and may ignore whole.
allow('ignore-project-git-paths', [isId, isPath, arrayOf(isString(4096), 5000), isBool, optional(arrayOf(isString(4096), 5000))]);
allow('read-project-git-edit-file', [isId, isPath, isString(4096)]);
allow('save-project-git-edit-file', [isId, isPath, isString(4096), isString(2_000_000), optional(isVersion)]);

// Usage and app
// The Claude accounts of the computer, and which one a session has. The usage
// and the stats are one account's: the app's own when a phone names none.
allow('get-claude-accounts', [optional(isId)]);
// An account is a folder of the computer: adding or forgetting one carries no sign-in, which happens in a session there.
allow('add-claude-folder', [isString(4096), optional(isBool)]);
allow('forget-claude-folder', [isString(4096)]);
// A phone gives up after 20 seconds, and a CLI that is asked how much is used may take longer: then it is told so.
const usageWait = (client: unknown): unknown[] => (originOfClient(client) === 'phone' ? [false, 15_000] : []);
allow('get-usage', [optional(isString(4096))], { added: usageWait });
allow('get-codex-usage', [], { added: usageWait });
allow('get-stats', [optional(isString(4096))]);
// The Stats tab's Refresh: the account's statistics worked out again (`claude "/stats"` on the computer), and its usage read.
allow('refresh-stats', [optional(isString(4096))]);
allow('get-app-version');

/**
 * Events every phone receives. Terminal output does not go to everyone: it
 * goes to the phones attached to that session (terminal-fanout.js).
 */
const EVENTS = new Set([
  'confirmations-changed',
  'projects-changed',
  'harnesses-changed',
  'cli-busy-state',
  'cli-subagent-state',
  'session-context',
  'terminal-notification',
  'process-exited',
  'session-detected',
  'session-forked',
  'project-plan-changed',
  'session-notices-changed',
  // A session that needs you or finished while nobody looked, and its end.
  'session-alert',
  'session-alert-cleared',
  'mcp-open-diff',
  'mcp-close-tab',
  'mcp-close-all-diffs',
  'mcp-diff-resolved',
  // Newer CLI docs for the command catalog (command-docs-refresh.js).
  'command-catalog-updated',
]);

/** The phone's parameters, then what the computer adds, in its place also when the phone left some out. */
function withAdded({ params, added }: MethodSpec, args: unknown[], client: unknown): unknown[] {
  const more = typeof added === 'function' ? added(client) : added;
  return more.length ? [...params.map((_check, i) => args[i]), ...more] : args;
}

/** What the window's IPC registry holds for a channel (ipc-registry.js). */
interface RemoteHandler {
  fn: LocalMethod;
}
type Implementation = { local: LocalMethod; fn?: undefined } | { fn: RemoteHandler['fn']; local?: undefined };
const localImplementation = (local: LocalMethod | undefined): Implementation | null => (local ? { local } : null);

/** The first of a phone's parameters that is not what the method takes. */
function wrongParameter(method: string, { params }: MethodSpec, args: unknown[]): string | null {
  const wrong = params.findIndex((check, i) => {
    try {
      return !check(args[i]);
    } catch {
      return true;
    }
  });
  return wrong < 0 ? null : `Wrong parameter ${wrong + 1} for ${method}`;
}

/** Why these parameters are refused before any handler runs, or null. @public Axiboard Server's fake link asks it. */
export function refusal(method: string, args: unknown[]): string | null {
  const spec = METHODS.get(method);
  if (!spec) return `Not available remotely: ${method}`;
  return args.length > spec.params.length ? `Wrong parameters for ${method}` : wrongParameter(method, spec, args);
}

/** What a phone is told of a handler that failed. */
const failure = (err: unknown): { error: string } => ({ error: String(fieldsOf(err).message || err) });

/** `isScreenOpenTo`: the session may see or use the screen of this computer now (remote-typing.ts). */
export function createRemoteApi({ getHandler, localMethods = {}, isScreenOpenTo = () => false }: { getHandler: (channel: string) => RemoteHandler | null | undefined; localMethods?: Record<string, LocalMethod | undefined>; isScreenOpenTo?: (sessionId: string) => boolean }) {
  const heldBack = phoneWords(isScreenOpenTo);
  const implementation = (spec: MethodSpec): Implementation | null | undefined => {
    if (spec.run) return { local: spec.run };
    return spec.local ? localImplementation(localMethods[spec.channel]) : getHandler(spec.channel);
  };

  /** The methods this desktop actually has: listed here and implemented. */
  function capabilities() {
    return [...METHODS]
      .filter(([, spec]) => implementation(spec))
      .map(([method]) => method)
      .sort(byCodeUnit);
  }

  /** Call a method for a phone. Resolves { result } or { error }. */
  async function call(method: string, params?: unknown, client: unknown = null): Promise<{ result: unknown } | { error: string }> {
    const spec = METHODS.get(method);
    if (!spec) return { error: `Not available remotely: ${method}` };
    const handler = implementation(spec);
    if (!handler) return { error: `Not available on this desktop: ${method}` };
    const args: unknown = params === undefined ? [] : params;
    if (!isList(args)) return { error: `Wrong parameters for ${method}` };
    const refused = refusal(method, args) ?? heldBack(method, args);
    if (refused !== null) return { error: refused };
    try {
      const result = await savingFor(originOfClient(client), () => (handler.local ? handler.local(client, ...args) : handler.fn(null, ...withAdded(spec, args, client))));
      return { result: forPhone(method, result) };
    } catch (err) {
      return failure(err);
    }
  }

  return { call, capabilities, forwardsEvent: (channel: string) => EVENTS.has(channel) };
}

/** Let phones hear an event, for a module that adds its own methods with allow(). */
export function allowEvent(channel: string): void {
  EVENTS.add(channel);
}
