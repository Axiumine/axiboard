// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a running session may do to others through Axiboard's tools
// (session-control-tools.js): start sessions, list and read them, wait for
// them, stop them, and message its squad and share what each one does and the
// files it edits. The ids, states and waits of live
// sessions are in session-control-live.js; the squad's files in
// squad-store.js, and the lines that wake a session for a message in
// squad-delivery.js.
//
// A squad is a first session and the sessions started from it, at any level.
// The first one gets its squad, and the name "lead", when its first launch
// succeeds or when it first writes to its squad (a message, its status, a
// claim); each session it or the others start gets a name of its own.
//
// Agents choose the CLI, the model and the effort of a session they start, and
// whether it runs in a new worktree, never its permissions: every other option
// comes from its folder's settings, and its prompt is always sent as text (see
// startingPrompt).

import path from 'path';
import { turnOf, COMMAND_TEXT } from './prompt-improver';
import { LaunchLimits, type LimitSettings } from './launch-limits';
import { ABSENT_APP, squadNameOf } from './session-control-guards';
import { createManageControl } from './manage/manage-control';
import type { ManageSources, ScheduleStore } from './manage/manage-types';
import { NOT_OPEN, TURNED_OFF } from './session-control-messages';
import { ReadScope, isGivenBy, levelOf } from './manage/read-scope';
import type { FollowedSession } from './session-control-live';
import { createLiveSessions } from './session-control-live';
import type { Message } from './session-control-read';
import { SessionReads, isOpenProject } from './session-control-read';
import type { PlanReadOptions, PlanTools } from './session-control-tools';
import { TOOLS, createPlanControl, readArguments } from './session-control-tools';
import { checkUiSource, uiGuide } from './genui-source';
import * as genUiStore from './genui-store';
import type { GenUiRecord } from '../common/genui-types';
import type { CachedSession, Cli, ControlLiveState, Project, ProjectFolder, ProjectSessionRow, SessionMeta, Track } from './session-control-types';
import type { SquadMember, SquadStore } from './squad-store';
import type { SentNotification } from './notification-center-types';

// A legacy page module (UMD, still JavaScript), so a local type of what is used here.
interface SessionConfig {
  CLAUDE_EFFORTS: { value: string }[];
  CODEX_EFFORTS: { value: string }[];
  resolveOptions(cli: string, defaults: unknown, overrides: unknown): Record<string, unknown>;
}
const sessionConfig = require('../../shared/src/session-config') as SessionConfig;

interface SquadMemberRow {
  sessionId: string;
  squadName: string;
}

/** The settings that apply in a folder (effectiveSettings), as far as they are read here. */
interface FolderSettings extends LimitSettings {
  agentSessions?: boolean;
  agentSessionsRead?: string;
}

interface LaunchLink {
  launchedBy: string;
  squadId: string;
  squadName: string;
}

interface Logger {
  error: (...args: unknown[]) => void;
}

interface StopResult {
  ok: boolean;
  error?: string;
  automations?: unknown;
  unconfirmed?: boolean;
}

/** The arguments of start_session, checked by readArguments. */
interface StartArgs {
  prompt: string;
  cli?: Cli;
  model?: string;
  effort?: string;
  name?: string;
  worktree?: string;
  folder?: string;
  projectId?: string;
  project?: string;
  trackId?: string;
  track?: string;
}

type Destination = { project: Project | null | undefined; trackId: string | null; folder: string };

/** The result of a call: its value, or the sentence for the agent. */
/** `text` is for a tool that answers in words the agent reads as they are (show_ui, ui_reference); the others give a `value`, which goes out as JSON. */
export type CallOutcome = { ok: true; value: unknown } | { ok: true; text: string } | { ok: false; error: string };

/** Who may call (checkCaller): its current id, or the reason for the agent. */
export type CallerCheck = { ok: true; callerId: string } | { ok: false; error: string };

/** The dependencies of createSessionControl, as far as they are read here. */
interface SessionControlDeps {
  launcher: { launch(request: Record<string, unknown>, extra: { launch: LaunchLink }): Promise<{ error?: string; sessionId: string }> };
  db: {
    getMeta(id: string): SessionMeta | null | undefined;
    readonly getCachedSessionInfo: (id: string) => CachedSession | null | undefined;
    setSessionLaunch(id: string, link: { launchedBy: string | null; squadId: string; squadName: string }): unknown;
    countLaunchedBy(id: string): number;
    squadMembers(squadId: string): SquadMemberRow[];
  };
  projects: {
    listProjects(): Project[];
    listProjectFolders(projectId: string): ProjectFolder[];
    listTracks(projectId: string): Track[];
    resolveScheduleContext(spec: { projectId: string; trackId: string | null }): { target: { projectPath: string }; error?: string };
    isInside(folder: string, parent: string): boolean;
    listProjectSessions(projectId: string, archived?: boolean): ProjectSessionRow[];
    hasSessions(folder: string): boolean;
  } & ScheduleStore;
  liveState: (id: string) => ControlLiveState | null | undefined;
  liveStates: () => ControlLiveState[];
  readTail: (id: string, n: number) => Promise<{ messages?: Message[]; error?: string }>;
  stopSession: (id: string) => Promise<StopResult>;
  agentState?: (id: string) => Promise<string | null | undefined> | null | undefined;
  stopEnded?: (id: string, folder?: string | null) => Promise<{ stopped: boolean; automations?: unknown } | null> | null;
  settingsFor: (folder: string) => FolderSettings;
  isCliEnabled: (cli: string) => boolean;
  newId: () => string;
  log: Logger;
  setTimer?: (callback: () => void, ms: number) => ReturnType<typeof setTimeout>;
  clearTimer?: (timer: ReturnType<typeof setTimeout> | undefined) => void;
  squads: SquadStore;
  wake: (id: string, line: string) => void;
  hasTools: (id: string) => boolean;
  notify: (sessionId: string, sent: SentNotification) => { id: number } | { error: string };
  createWorktree: (projectId: string, spec: Record<string, unknown>) => Promise<{ error?: string; worktree: { path: string } }>;
  carryClaudeAnswers?: (from: string, to: string) => Promise<unknown>;
  /** Where show_ui keeps what it shows (genui-store.ts, the default). */
  genUi?: { save(input: { sessionId: string; projectId: string | null; title: string; source: string }): GenUiRecord };
  /** The projects' plans (projects.js planTools), for read_plan and update_plan. */
  plans?: PlanTools;
  /** What the tools that look at Axiboard itself read of it (manage/). */
  app?: ManageSources;
}

const LEAD = 'lead';
// Where a message goes besides a name: every other session of the squad, the
// user, the session that started the sender. No session may be called so.
const ALL = 'all';
const OWNER = 'owner';
const PARENT = 'parent';
const RESERVED_NAMES = [LEAD, ALL, OWNER, PARENT];
const DEFAULT_CLI = 'claude';
export const CLI_NAMES = { claude: 'Claude', codex: 'Codex', opencode: 'OpenCode' };

const TOOLS_OFF = "Axiboard's tools are turned off for this folder.";
const NOT_IN_SQUAD = 'That session is not in your squad.';
const NO_TOOLS = "That session does not have Axiboard's tools, so it cannot read messages.";
const NOT_YOURS_TO_STOP = 'You can only stop sessions you started, or that they started.';
export const STOP_NOT_CONFIRMED = 'Axiboard could not confirm that this session stopped.';
const NO_REPOSITORY = 'A worktree needs a project folder that is a git repository.';
const CANCELLED = 'The call was cancelled.';
const FAILED = 'Axiboard could not complete this call.';

const MODEL_NAME = /^[A-Za-z0-9][A-Za-z0-9._:\/@[\]-]{0,199}$/;
// OpenCode's model is "provider/model", and its effort one of that model's
// variants, which only its service lists (opencode-tools.js checks them there).
const PROVIDER_MODEL = /^[^/]+\/.+$/;
const VARIANT_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

// Where each CLI's options keep the model and the effort, and its efforts.
// The empty effort is the form's "Default": an agent leaves the effort out.
const effortNames = (efforts: { value: string }[]): string[] => efforts.map(effort => effort.value).filter(Boolean);
const MODEL_OPTIONS: Record<Cli, { model: string; effort: string; efforts: string[] | null }> = {
  claude: { model: 'model', effort: 'effort', efforts: effortNames(sessionConfig.CLAUDE_EFFORTS) },
  codex: { model: 'codexModel', effort: 'codexEffort', efforts: effortNames(sessionConfig.CODEX_EFFORTS) },
  opencode: { model: 'opencodeModel', effort: 'opencodeEffort', efforts: null },
};

/** A call that ends with a sentence for the agent. Any other error is a bug: it is logged. */
class Refusal extends Error {}

function refuse(message: string): never {
  throw new Refusal(message);
}

// --- What an agent may choose ---

/** The agent's prompt, checked as it was written. */
function checkedPrompt(prompt: string): string {
  if (!prompt.trim() || prompt.includes('\0')) refuse('"prompt" must not be blank or contain NUL characters.');
  return prompt;
}

/**
 * The prompt as the launcher gets it: a fixed line, then the agent's text
 * untouched. The real CLIs run some first words, options and slash commands
 * (Claude runs "/plan" even after a space or a new line) instead of sending
 * them as text, and a list of those would go out of date. With this line the
 * first thing a CLI reads is the same for every prompt.
 */
function startingPrompt(prompt: string): string {
  return `Task:\n${prompt}`;
}

/** The new session's options: its folder's settings, then the model and the effort the agent chose. */
function launchOptions(cli: Cli, settings: FolderSettings, { model, effort }: { model?: string; effort?: string }): Record<string, unknown> {
  const options = sessionConfig.resolveOptions(cli, settings, {});
  if (model === undefined && effort === undefined) return options;
  const keys = MODEL_OPTIONS[cli];
  if (model !== undefined) {
    if (!MODEL_NAME.test(model)) refuse('"model" must be a model name: letters, digits and . _ : / @ [ ] -, starting with a letter or a digit.');
    if (!keys.efforts && !PROVIDER_MODEL.test(model)) refuse(`"model" must be "provider/model" for ${cli}.`);
    options[keys.model] = model;
  }
  if (effort !== undefined) {
    if (!keys.efforts) {
      if (!VARIANT_NAME.test(effort)) refuse(`"effort" must be the name of one of the model's variants for ${cli}: letters, digits and . _ -, starting with a letter or a digit.`);
    } else if (!keys.efforts.includes(effort)) {
      refuse(`"effort" must be one of ${keys.efforts.join(', ')} for ${cli}.`);
    }
    options[keys.effort] = effort;
  }
  return options;
}

// --- Projects and folders ---

const sameName = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();
// Either may be missing: a session's folder, or a project's or track's own.
const sameFolder = (a: string | null | undefined, b: string | null | undefined): boolean => !!a && !!b && path.resolve(a) === path.resolve(b);

/**
 * The control core. Everything it needs from the app:
 *   launcher                createSessionLauncher (remote-launch.js)
 *   db                      from db.js: getMeta, getCachedSessionInfo, setSessionLaunch,
 *                           countLaunchedBy, squadMembers
 *   projects                from db.js: listProjects, listProjectFolders, listTracks;
 *                           from projects.js: resolveScheduleContext, isInside; and
 *     listProjectSessions(projectId)  the rows of a project's sessions (those of
 *                           its node and of its tracks in projects.buildProjectTree)
 *     hasSessions(folder)   whether Axiboard lists a session in exactly that
 *                           folder (session-cache.js, buildProjectsFromCache)
 *   liveStates()            the live sessions, as sessionStates gives them
 *                           (session-states.js), under their current ids
 *   liveState(id)           the one with this current id, or null
 *   readTail(id, n)         resolves { messages: [{ role, text }] } with the
 *                           last `n` (lastMessages, below), none when there is no
 *                           transcript yet, or { error }
 *   stopSession(id)         resolves { ok: true, automations? } or { ok: false, error?, unconfirmed? }:
 *                           `unconfirmed` when the agent may still run even if its
 *                           terminal has closed (OpenCode's, in its service)
 *   agentState(id)          what OpenCode's service says a live session does, for the
 *                           waits: a promise of 'working', 'waiting', 'idle', 'unknown'
 *                           or null, or null at once for a session it does not cover
 *   stopEnded(id, folder)   the stop in OpenCode's service of a session whose terminal has
 *                           closed: a promise of { stopped, automations } or null, or null
 *                           at once where there is no service to ask (stopped as before)
 *   settingsFor(folder)     the settings that apply in a folder (effectiveSettings),
 *                           with agentSessions and its three limits
 *   isCliEnabled(cli)       whether a CLI ('claude', 'codex', 'opencode') is turned
 *                           on in Settings (not in the global disabledHarnesses)
 *   newId()                 a new squad id
 *   log                     { error }
 *   setTimer, clearTimer    setTimeout and clearTimeout, unless a test says otherwise
 *   squads                  createSquadStore (squad-store.js): the squads' messages,
 *                           what their members do and the files they claim
 *   wake(id, line)          gives a running session the line of a message for it (squad-delivery.js)
 *   hasTools(id)            whether a running session has Axiboard's tools now, so
 *                           that it can read its messages
 *   notify(id, sent)        what a session's agent tells the user, kept in the notification
 *                           centre (notification-center.ts send): { id }, or { error } for the agent
 *   createWorktree(projectId, spec)  worktrees.js's createWorktree, as the Worktrees tab
 *                           calls it: resolves { ok, worktree: { path } } or { error },
 *                           and throws for a folder that is not a repository of the project
 *   carryClaudeAnswers(from, to)  gives the folder a new Claude session starts in the
 *                           answers Claude Code keeps for its caller's folder
 *                           (claude-trust.js, copyIncludesDecision); its failure never
 *                           stops the start. None when left out
 *
 * Returns:
 *   call(callerId, tool, args, { signal })  resolves { ok: true, value } or
 *                           { ok: false, error }, and never throws
 *   checkCaller(id)         { ok: true, callerId } with its current id if this session may
 *                           use the tools now, or { ok: false, error }. A transport must
 *                           ask before every call: of the tools, only start_session
 *                           checks this itself
 *   tools()                 the tools, as an MCP server lists them
 *   onLiveEvent(channel, args)  must get every event of broadcast.js (addSink), from
 *                           the start of the app
 *   squadStory(id)          the story.md of a session's squad, written now: { file },
 *                           or { error }
 */
export function createSessionControl({
  launcher, db, projects, liveState, liveStates, readTail, stopSession, agentState, stopEnded = () => null, settingsFor, isCliEnabled, newId, log,
  setTimer, clearTimer, squads, wake, hasTools, notify, createWorktree, carryClaudeAnswers = async () => {}, genUi = genUiStore, plans, app,
}: SessionControlDeps) {
  const live = createLiveSessions({ liveState, agentState, setTimer, clearTimer });
  const limits = new LaunchLimits({ db, liveStates });

  // --- Who may call ---

  /** The live state of a session of a CLI that is running in this app, or null. */
  function runningSession(id: string): ControlLiveState | null {
    const session = liveState(id);
    return session && !session.exited && session.type === 'cli' ? session : null;
  }

  function checkCaller(id: string): CallerCheck {
    const callerId = live.currentId(id);
    const session = runningSession(callerId);
    if (!session) return { ok: false, error: NOT_OPEN };
    if (!settingsFor(session.projectPath).agentSessions) return { ok: false, error: TOOLS_OFF };
    return { ok: true, callerId };
  }

  // --- Squads ---

  /** A session's current id, if the caller may see it: one of its squad, or itself. */
  function reachableId(caller: { id: string }, givenId: string): string {
    const id = live.currentId(givenId);
    const squadId = db.getMeta(caller.id)?.squadId;
    if (id !== caller.id && (!squadId || db.getMeta(id)?.squadId !== squadId)) refuse(NOT_IN_SQUAD);
    return id;
  }

  // --- Where a new session starts ---

  /**
   * The first project whose root has a folder, or null. Both are taken as they
   * are written, as everything else here: a link, which may be gone a moment
   * later, must not choose the project (as it would with projectForCwd).
   * Without links this is the project the app shows the folder's sessions in.
   */
  function projectByFolder(rows: Project[], folder: string | null | undefined): Project | null {
    if (!folder) return null;
    return rows.find(row => projects.isInside(path.resolve(folder), path.resolve(row.root))) || null;
  }

  /**
   * The project and the track a session that runs, or ran, in `folder` is in.
   * Its row says it, because moving a running session changes only the row; the
   * live state keeps the old place. Without a project there, its folder says it.
   */
  function placeOf(id: string, folder: string | null | undefined) {
    const { projectId, trackId }: { projectId?: string | null; trackId?: string | null } = db.getMeta(id) ?? liveState(id) ?? {};
    const rows = projects.listProjects();
    const project = rows.find(row => row.id === projectId) || projectByFolder(rows, folder);
    const track = project && projects.listTracks(project.id).find(row => row.id === trackId);
    return { project, trackId: track?.id ?? null };
  }

  /** A project's root and its attached folders. */
  function attachedFolders(project: Project): string[] {
    return [project.root, ...projects.listProjectFolders(project.id).map(folder => folder.path)];
  }

  /** The default folder of a project and the folders of its tracks, null for those that are not set. */
  function startFolders(project: Project): (string | null | undefined)[] {
    return [project.defaultCwd, ...projects.listTracks(project.id).map(track => track.cwd)];
  }

  /** Is it the project's root or an attached folder, inside one of them, or exactly one where its sessions start? */
  function hasFolder(project: Project, folder: string): boolean {
    return attachedFolders(project).some(parent => projects.isInside(path.resolve(folder), path.resolve(parent)))
      || startFolders(project).some(start => sameFolder(start, folder));
  }

  /**
   * The folder an agent named, written as Axiboard has it: another way to
   * write it must not lead to other settings.
   */
  function knownFolder(given: string): string {
    if (!path.isAbsolute(given)) refuse('"folder" must be an absolute path.');
    const wanted = path.resolve(given);
    const ofProjects = projects.listProjects().flatMap(project => [...attachedFolders(project), ...startFolders(project)]);
    const known = ofProjects.find(folder => sameFolder(folder, wanted));
    if (known) return known;
    const openThere = liveStates().some(session => session.type === 'cli' && session.projectPath === wanted);
    if (!openThere && !projects.hasSessions(wanted)) refuse(`Axiboard does not know the folder ${given}.`);
    return wanted;
  }

  /** The project an agent named, or the caller's. Of several with one name, the caller's or else the first. */
  function chooseProject({ projectId, project: name }: StartArgs, callerProject: Project | null | undefined): Project | null | undefined {
    if (projectId === undefined && name === undefined) return callerProject;
    const matches = projects.listProjects().filter(isOpenProject)
      .filter(project => (projectId !== undefined ? project.id === projectId : name !== undefined && sameName(project.name, name)));
    return matches.find(project => project.id === callerProject?.id) || matches[0]
      || refuse(`No project named "${projectId ?? name}".`);
  }

  /** The id of the track an agent named in a project, or null when it named none. */
  function chooseTrackId({ trackId, track: name }: StartArgs, project: Project): string | null {
    if (trackId === undefined && name === undefined) return null;
    const found = projects.listTracks(project.id).find(track => (trackId !== undefined ? track.id === trackId : name !== undefined && sameName(track.name, name)));
    return found?.id ?? refuse(`No track named "${trackId ?? name}" in ${project.name}.`);
  }

  /**
   * Where a new session goes, from what the agent named and where its caller is:
   * { project, trackId, folder }. A project's sessions also get its other
   * folders and its environment files (open-terminal), but the permissions come
   * from the folder they start in, so that must be a folder of the project.
   */
  function destination(callerId: string, callerFolder: string, args: StartArgs): Destination {
    const own = placeOf(callerId, callerFolder);
    const folder = args.folder === undefined ? null : knownFolder(args.folder);
    // The one rule, with or without a project named. A caller may have been
    // filed in a project from anywhere: its own folder is in its project too.
    const belongsTo = (project: Project, wanted: string): boolean => hasFolder(project, wanted)
      || (project.id === own.project?.id && sameFolder(wanted, callerFolder));
    if ([args.projectId, args.project, args.trackId, args.track].some(value => value !== undefined)) {
      // Named, or else the caller's: a track named without any project is refused here.
      const project = chooseProject(args, own.project) ?? refuse(`No track named "${args.trackId ?? args.track}" in this project.`);
      const trackId = chooseTrackId(args, project);
      if (folder && !belongsTo(project, folder)) refuse(`The folder ${args.folder} is not in ${project.name}.`);
      const { target, error } = projects.resolveScheduleContext({ projectId: project.id, trackId });
      if (error) refuse(error);
      return { project, trackId, folder: folder ?? target.projectPath };
    }
    if (!folder) return { ...own, folder: callerFolder };
    if (own.project && belongsTo(own.project, folder)) return { ...own, folder };
    const owners = projects.listProjects().filter(project => isOpenProject(project) && belongsTo(project, folder));
    return { project: owners.length === 1 ? owners[0] : null, trackId: null, folder };
  }

  // --- start_session ---

  function checkLimits(callerId: string, settings: FolderSettings): void {
    const room = limits.roomFor(callerId, settings);
    if ('refusal' in room) refuse(room.refusal);
  }

  /** The new session's name in its squad. `squadId` is null before there is one. */
  function chooseName(wanted: string | undefined, cli: string, squadId: string | null): string {
    const members = squadId ? db.squadMembers(squadId) : [];
    const taken = new Set([...RESERVED_NAMES, ...members.map(member => member.squadName)]);
    if (wanted !== undefined) {
      if (taken.has(wanted)) refuse(`The name "${wanted}" is already used in this squad.`);
      return wanted;
    }
    let number = 1;
    while (taken.has(`${cli}-${number}`)) number += 1;
    return `${cli}-${number}`;
  }

  /**
   * A new worktree of the repository in `folder`, on a new branch, attached to
   * the project as the Worktrees tab attaches one (design 11): its path.
   */
  async function newWorktree(project: Project | null | undefined, folder: string | null, branch: string): Promise<string> {
    if (!project) refuse(NO_REPOSITORY);
    let made: Awaited<ReturnType<typeof createWorktree>>;
    try {
      made = await createWorktree(project.id, { repoPath: folder, mode: 'new', branch, attach: true });
    } catch {
      refuse(NO_REPOSITORY); // worktrees.js: not a repository of the project
    }
    if (made.error) refuse(made.error);
    return made.worktree.path;
  }

  /**
   * Everything is checked before the launch without waiting for anything, so
   * what was checked is still true. Only a worktree is made, and Claude Code's
   * answers are carried to the new folder, in between, once nothing else can
   * refuse the start; no other start runs meanwhile (startInTurn).
   */
  async function startSession(caller: FollowedSession, args: StartArgs, signal?: AbortSignal) {
    if (signal?.aborted) refuse(CANCELLED);
    const prompt = checkedPrompt(args.prompt);
    const session = runningSession(caller.id);
    if (!session) refuse(NOT_OPEN);
    const callerSettings = settingsFor(session.projectPath);
    if (!callerSettings.agentSessions) refuse(TURNED_OFF);
    checkLimits(caller.id, callerSettings);

    const { project, trackId, folder } = destination(caller.id, session.projectPath, args);
    const settings = settingsFor(folder);
    if (!settings.agentSessions) refuse(TURNED_OFF);
    const cli = args.cli ?? session.runtime ?? DEFAULT_CLI;
    if (!isCliEnabled(cli)) refuse(`${CLI_NAMES[cli]} is turned off in Axiboard's settings.`);
    const options = launchOptions(cli, settings, args);

    const callerSquadId = db.getMeta(caller.id)?.squadId || null;
    const name = chooseName(args.name, cli, callerSquadId);
    const link = { launchedBy: caller.id, squadId: callerSquadId || newId(), squadName: name };
    const projectId = project?.id ?? null;
    const worktreePath = args.worktree === undefined ? null : await newWorktree(project, folder, args.worktree);
    // A new folder has no settings of its own, so the global ones would apply: the options stay those of the start folder.
    // Claude's own Worktree option would make a second worktree inside this one.
    if (worktreePath && cli === 'claude') options.worktree = false;
    const runsIn = worktreePath ?? folder;
    // Claude Code asks some questions once for a folder and keeps the answer there
    // (claude-trust.js): the new session gets its caller's, and does not ask again.
    if (cli === 'claude') {
      try {
        await carryClaudeAnswers(session.projectPath, runsIn);
      } catch (err) {
        log.error("[session-control] could not give a new session its caller's answers", err);
      }
    }
    const launched = await launcher.launch({
      mode: 'new', projectPath: runsIn, projectId, trackId, runtime: cli,
      initialPrompt: startingPrompt(prompt), options,
    }, { launch: link });
    if (launched.error) refuse(launched.error);

    // Either id may have changed during the launch.
    const sessionId = live.noteStarted(launched.sessionId);
    const callerId = caller.id;
    if (callerId !== link.launchedBy) db.setSessionLaunch(sessionId, { ...link, launchedBy: callerId });
    if (!callerSquadId) {
      // This writes all three values. Who launched the caller may have a new id too.
      const launchedBy = db.getMeta(callerId)?.launchedBy || null;
      db.setSessionLaunch(callerId, { launchedBy, squadId: link.squadId, squadName: LEAD });
    }
    const started = { sessionId, name, projectId, projectName: project?.name ?? null, folder: runsIn, cli };
    return worktreePath ? { ...started, worktreePath } : started;
  }

  let lastStart: Promise<unknown> = Promise.resolve();

  /** Starts run one at a time, for the whole app: each one's checks must see what the one before it started. */
  function startInTurn(caller: FollowedSession, args: StartArgs, signal?: AbortSignal) {
    const start = lastStart.then(() => startSession(caller, args, signal));
    lastStart = start.catch(() => {}); // its own caller gets the error
    return start;
  }

  // --- The other tools (those that list and read are in session-control-read.ts) ---

  const settingsOf = (id: string): FolderSettings => settingsFor(String(reads.rowOf(id).projectPath)); // no folder: the settings of none, as no folder is "null"
  const scope: ReadScope = new ReadScope({
    squadOf: id => db.getMeta(id)?.squadId, projectOf: id => reads.projectOfSession(id)?.id,
    exists: id => !!(liveState(id) ?? db.getCachedSessionInfo(id)), levelOf: id => levelOf(settingsOf(id).agentSessionsRead), isGiven: (callerId, id) => isGivenBy(app, callerId, id),
  });
  const reads = new SessionReads({
    db, projects, squads, liveState, liveStates, readTail, projectByFolder, refuse, scope, currentId: live.currentId,
    stateOf: live.stateOf, projectOf: (id, folder) => placeOf(id, folder).project, unread: () => app?.unread() ?? [],
  });
  const manage = createManageControl({
    app: app ?? ABSENT_APP, db, projects, plans, reads, scope, limits, settingsOf, liveStates, stateOf: live.stateOf, refuse, log, runningSession, settingsFor, isCliEnabled, destination, checkedPrompt,
    squadOf: id => [id, ...db.squadMembers(db.getMeta(id)?.squadId ?? '').map(member => member.sessionId)],
  });

  async function waitForSessions(caller: FollowedSession, { sessionIds, until, timeoutSeconds }: { sessionIds: string[]; until?: string; timeoutSeconds: number }, signal?: AbortSignal) {
    const ids = sessionIds.map(id => reachableId(caller, id));
    const result = await live.waitFor(ids, { until, seconds: timeoutSeconds, signal });
    return result ?? refuse(CANCELLED);
  }

  /** stopSession, where an error is one more way to fail. */
  async function tryToStop(id: string): Promise<StopResult> {
    try {
      return await stopSession(id);
    } catch (err) {
      log.error('[session-control] could not stop a session', err);
      return { ok: false };
    }
  }

  /**
   * A session whose terminal has closed. An OpenCode agent may go on in
   * OpenCode's service: it is stopped there as the Stop button does (R83), and
   * stopped only if the service confirms it. Where there is no service to ask,
   * and for the other CLIs, it is over.
   */
  async function stopEndedOne(id: string): Promise<{ stopped: true; automations?: unknown }> {
    const { runtime, projectPath } = reads.rowOf(id);
    if (runtime !== 'opencode') return { stopped: true };
    let result: Awaited<ReturnType<typeof stopEnded>>;
    try {
      result = await stopEnded(id, projectPath);
    } catch (err) {
      log.error('[session-control] could not stop a session in its service', err);
      refuse(STOP_NOT_CONFIRMED);
    }
    if (!result) return { stopped: true };
    if (!result.stopped) refuse(STOP_NOT_CONFIRMED);
    return { stopped: true, automations: result.automations };
  }

  async function stopOne(caller: FollowedSession, args: { sessionId: string }) {
    const id = reachableId(caller, args.sessionId);
    // Never true for the caller itself: launchersOf leaves the session out.
    if (!limits.launchersOf(id).includes(caller.id)) refuse(NOT_YOURS_TO_STOP);
    if (!live.isRunning(id)) return stopEndedOne(id);
    const session = live.follow(id); // its id may change while it stops
    try {
      const { ok, automations, unconfirmed } = await tryToStop(id);
      if (!ok && (unconfirmed || live.isRunning(session.id))) refuse(STOP_NOT_CONFIRMED);
      // Its terminal closed before this stop could close it: as for one that had.
      if (!ok) return stopEndedOne(session.id);
      return automations === undefined ? { stopped: true } : { stopped: true, automations };
    } finally {
      session.release();
    }
  }

  // --- Messages (design 8) ---

  const wakeLine = (number: number, from: string): string => `axiboard: message ${String(number).padStart(4, '0')} from ${from}. Run the read_messages tool.`;

  /**
   * Where a message from the caller to `to` goes: { to, wakes }, the address it
   * is stored under and the sessions to wake. Refused when it can reach no one.
   */
  function addressed(callerId: string, to: string): { to: string; wakes: SquadMemberRow[] } {
    if (to === OWNER) return { to, wakes: [] };
    const { squadId, launchedBy } = db.getMeta(callerId) ?? {};
    const members = squadId ? db.squadMembers(squadId) : [];
    if (to === ALL) return { to, wakes: members.filter(member => member.sessionId !== callerId && hasTools(member.sessionId)) };
    const name = to === PARENT ? members.find(member => member.sessionId === launchedBy)?.squadName : to;
    const member = name && members.find(one => one.squadName === name);
    if (!member) refuse(NOT_IN_SQUAD);
    if (!hasTools(member.sessionId)) refuse(NO_TOOLS);
    return { to: member.squadName, wakes: [member] };
  }

  /** The caller's squad and name. A session alone is the lead of a squad of its own from now on. */
  function ownSquad(callerId: string): { squadId: string; name: string } {
    const meta = db.getMeta(callerId);
    if (meta?.squadId) return { squadId: meta.squadId, name: squadNameOf(meta.squadName) };
    const squadId = newId();
    db.setSessionLaunch(callerId, { launchedBy: meta?.launchedBy || null, squadId, squadName: LEAD });
    return { squadId, name: LEAD };
  }

  /** story.md of a squad, with its members as list_sessions sees them now. */
  function writeStory(squadId: string): string {
    const members: SquadMember[] = db.squadMembers(squadId).map(({ sessionId, squadName }) => {
      const row = reads.rowOf(sessionId);
      return { name: squadName, cli: row.runtime, project: placeOf(sessionId, row.projectPath).project?.name ?? null, state: live.stateOf(sessionId) };
    });
    return squads.writeStory(squadId, members);
  }

  /** The story follows each change; the change is made even if the story cannot be written. */
  function storyAfterChange(squadId: string): void {
    try {
      writeStory(squadId);
    } catch (err) {
      log.error("[session-control] could not write a squad's story", err);
    }
  }

  function sendMessage(caller: FollowedSession, { to, subject, body }: { to: string; subject: string; body: string }) {
    const { to: address, wakes } = addressed(caller.id, to);
    const { squadId, name } = ownSquad(caller.id);
    const { number } = squads.post({ squadId, from: name, to: address, subject, body });
    for (const member of wakes) wake(member.sessionId, wakeLine(number, name));
    const told = address === OWNER ? notify(caller.id, { kind: 'message', title: subject, body }) : null;
    storyAfterChange(squadId);
    return told && 'error' in told ? { number, notNotified: told.error } : { number };
  }

  /** notify_user: the user hears of it now, and the session goes on. */
  function notifyUser(caller: FollowedSession, { title: given, message = '' }: { title: string; message?: string }) {
    const title = given.replace(/\s+/g, ' ').trim();
    if (!title) refuse('"title" must not be blank.');
    const told = notify(caller.id, { kind: 'agent', title, body: message.trim() });
    if ('error' in told) refuse(told.error);
    return { notified: true };
  }

  function readMessages(caller: FollowedSession, { peek }: { peek?: boolean }) {
    const { squadId, squadName }: SessionMeta = db.getMeta(caller.id) ?? {};
    return squadId ? squads.unread(squadId, squadNameOf(squadName), { peek }) : [];
  }

  // --- Status and claimed files (design 9) ---

  function setStatus(caller: FollowedSession, fields: { issue?: string; files?: string; next?: string; blocked?: string }) {
    const { squadId, name } = ownSquad(caller.id);
    const status = squads.setStatus(squadId, name, fields);
    storyAfterChange(squadId);
    return status;
  }

  /** The folder a caller's paths are from: the one it runs in. */
  function callerFolder(caller: FollowedSession): string {
    return runningSession(caller.id)?.projectPath || refuse(NOT_OPEN);
  }

  function claimFiles(caller: FollowedSession, { paths, minutes }: { paths: string[]; minutes: number }) {
    const folder = callerFolder(caller);
    const { squadId, name } = ownSquad(caller.id);
    const result = squads.claim(squadId, name, folder, paths, minutes);
    storyAfterChange(squadId);
    return result;
  }

  function releaseFiles(caller: FollowedSession, { paths }: { paths?: string[] }) {
    const folder = callerFolder(caller);
    const { squadId, squadName }: SessionMeta = db.getMeta(caller.id) ?? {};
    if (!squadId) return { released: 0 };
    const released = squads.release(squadId, squadNameOf(squadName), paths ?? null, folder);
    if (released) storyAfterChange(squadId);
    return { released };
  }

  // --- Showing the user an interface (OpenUI Lang) ---

  function uiReference(): string {
    return uiGuide();
  }

  /** The text of a call that gives the agent more than a value: the first line is the answer. */
  function showUi(caller: FollowedSession, { title: given, ui }: { title: string; ui: string }): string {
    // One line: the first line of the answer is the link and the title.
    const title = given.replace(/\s+/g, ' ').trim();
    if (!title) refuse('"title" must not be blank.');
    const problems = checkUiSource(ui);
    if (problems.length) {
      refuse(`The interface was not shown: ${problems.length === 1 ? 'one thing is' : `${problems.length} things are`} wrong with the source. Fix ${problems.length === 1 ? 'it' : 'them'} and call show_ui again.\n${problems.map(problem => `- ${problem}`).join('\n')}`);
    }
    const { id } = genUi.save({ sessionId: caller.id, projectId: reads.projectOfSession(caller.id)?.id ?? null, title, source: ui });
    return `Shown to the user in Axiboard: axiboard-ui://${id} (${title})\nWhat the user does in it reaches you as a new message.`;
  }

  /** "Squad messages" in a session's menu (main.js get-squad-story). */
  function squadStory(sessionId: string): { file: string } | { error: string } {
    const squadId = db.getMeta(sessionId)?.squadId;
    if (!squadId) return { error: 'This session is not in a squad.' };
    try {
      return { file: writeStory(squadId) };
    } catch (err) {
      log.error("[session-control] could not write a squad's story", err);
      return { error: "Axiboard could not write the squad's messages." };
    }
  }

  // Each tool's arguments are what readArguments checked against its schema. Tool is written as a method, so each may name its own.
  const { readPlan, readEveryPlan, updatePlan } = createPlanControl({
    plans, listProjects: () => projects.listProjects(), refuse, projectOf: id => reads.projectOfSession(id),
  });
  type Tool = { run(caller: FollowedSession, args: object, signal?: AbortSignal): unknown }['run'];
  const TEXT_TOOLS = new Set(['ui_reference', 'show_ui']);
  const run: Record<string, Tool> = {
    list_projects: (_caller, args: Parameters<SessionReads['listProjects']>[0]) => reads.listProjects(args),
    list_sessions: (caller, args: Parameters<SessionReads['listSessions']>[1]) => reads.listSessions(caller, args),
    start_session: startInTurn,
    read_session: (caller, args: Parameters<SessionReads['readSession']>[1]) => reads.readSession(caller, args),
    wait_for_sessions: waitForSessions,
    stop_session: stopOne,
    send_message: sendMessage,
    notify_user: notifyUser,
    read_messages: readMessages,
    set_status: setStatus,
    claim_files: claimFiles,
    release_files: releaseFiles,
    ui_reference: uiReference,
    show_ui: showUi,
    read_plan: (caller, args: PlanReadOptions) => (args.everyProject ? readEveryPlan(args) : readPlan(caller, args)),
    update_plan: updatePlan,
    ...manage,
  };

  async function call(callerId: string, name: string, args: unknown, context?: { signal?: AbortSignal }): Promise<CallOutcome> {
    let caller: FollowedSession | null = null;
    try {
      const tool = TOOLS.find(candidate => candidate.name === name);
      if (!tool) return { ok: false, error: `Unknown tool: ${name}.` };
      const checked = readArguments(tool, args);
      if ('error' in checked) return { ok: false, error: checked.error };
      // The call is this session's until it ends, whatever id it has by then.
      caller = live.follow(callerId);
      const result = await run[name](caller, checked.values, context?.signal);
      return TEXT_TOOLS.has(name) ? { ok: true, text: String(result) } : { ok: true, value: result };
    } catch (err) {
      if (err instanceof Refusal) return { ok: false, error: err.message };
      log.error('[session-control] call failed:', name, err);
      return { ok: false, error: FAILED };
    } finally {
      caller?.release();
    }
  }

  return { call, checkCaller, tools: () => TOOLS, onLiveEvent: live.onEvent, squadStory };
}

export type SessionControl = ReturnType<typeof createSessionControl>;

// --- The last messages of a conversation ---

/** A viewer entry of a transcript (transcript-reader.js), as far as it is read here. */
interface Entry {
  type?: string;
  uuid?: unknown;
  origin?: { kind?: string };
  rowSource?: string;
  isCompactSummary?: boolean;
  isAuthorKnown?: boolean;
  isSidechain?: boolean;
  isMeta?: boolean;
  timestamp?: string | number;
  message?: { id?: string; role?: string; content?: unknown };
  attachment?: { type?: string; origin?: { kind?: string }; prompt?: unknown; source_uuid?: unknown };
}

interface MessageIndex {
  ids: Set<string>;
  texts: Set<string>;
  textsWithoutId: Set<string>;
}

// Both CLIs now say who wrote each record. These texts are only for older
// records, which do not: Claude's shell commands and background task notices,
// besides COMMAND_TEXT, and Codex's AGENTS.md.
const WRITTEN_BY_CLAUDE = /^<(bash-input|bash-stdout|bash-stderr|local-command-caveat|task-notification)>/;
const AGENTS_FILE = /^# AGENTS\.md instructions[\s\S]*<INSTRUCTIONS>/;
const REMINDER_START = '<system-reminder>';
const REMINDER = /<system-reminder>[\s\S]*?<\/system-reminder>/g;

/** Is what an older record says the CLI's own text? Only Claude writes reminders, and only Codex writes AGENTS.md. */
function isCliText({ role, text }: Message, cli: string): boolean {
  if (cli === 'codex' && text.startsWith(REMINDER_START)) return false;
  if (COMMAND_TEXT.test(text)) return true;
  return role === 'user' && (WRITTEN_BY_CLAUDE.test(text) || (cli === 'codex' && AGENTS_FILE.test(text)));
}

/** A user's entry without Claude's reminders to the model, which may come with the user's own text. */
function withoutReminders(entry: Entry | null | undefined): Entry | null | undefined {
  const content = entry?.message?.content;
  if (entry?.type !== 'user' || !content) return entry;
  const clean = (value: unknown): unknown => (typeof value === 'string' ? value.replace(REMINDER, '') : value);
  const cleaned = Array.isArray(content)
    ? (content as ({ type?: string; text?: unknown } | null)[]).map(block => (block?.type === 'text' ? { ...block, text: clean(block.text) } : block))
    : clean(content);
  return { ...entry, message: { ...entry.message, content: cleaned } };
}

// A command that starts a turn, as Claude records it. What follows it may have any tags in it.
const TYPED_COMMAND = /^<command-message>[^<]*<\/command-message>\s*<command-name>\/?([^<\s/][^<\s]*)<\/command-name>(?:\s*<command-args>([\s\S]*)<\/command-args>)?$/;

/** A person's text as it was typed: a command is `/name args`. */
function typedText(text: string): string {
  const [, name, args = ''] = TYPED_COMMAND.exec(text) || [];
  return name ? `/${name} ${args}`.trim() : text;
}

/**
 * What an entry of Claude's says. What a person wrote is always shown, except
 * for a local command, and in a side chain, which is another conversation.
 */
function claudeTurn(entry: Entry | null | undefined): Message | null {
  const isHuman = entry?.type === 'user' && entry.origin?.kind === 'human';
  const isLocal = entry?.type === 'user' && entry.rowSource === 'local';
  const turn = turnOf(isHuman ? { ...entry, isMeta: false } : withoutReminders(entry));
  if (!turn) return null;
  if (isHuman) return isLocal && isCliText(turn, 'claude') ? null : { ...turn, text: typedText(turn.text) };
  if (isLocal || entry?.isCompactSummary || (turn.role === 'user' && entry?.origin?.kind === 'task-notification')) return null;
  return isCliText(turn, 'claude') ? null : turn;
}

/** What an entry of Codex's or OpenCode's says. The harness has already left out what Codex says is its own. */
function plainTurn(entry: Entry | null | undefined, cli: string): Message | null {
  const turn = entry?.isCompactSummary ? null : turnOf(entry);
  return turn && cli === 'codex' && !entry?.isAuthorKnown && isCliText(turn, cli) ? null : turn;
}

/**
 * A message typed while Claude worked, as an ordinary entry, or null for any
 * other attachment, such as a background notice. Claude keeps it only there,
 * right before the answer that has read it.
 */
function queuedEntry({ attachment, isSidechain }: Entry): Entry | null {
  if (attachment?.type !== 'queued_command' || attachment.origin?.kind !== 'human') return null;
  const { prompt, origin, source_uuid: uuid } = attachment;
  return { type: 'user', uuid, origin, isSidechain, message: { role: 'user', content: prompt } };
}

// UUIDs match across turns. Text matches only within a turn when either
// record lacks a UUID. Track only messages actually shown, as before.
function messageIndex(): MessageIndex {
  return { ids: new Set<string>(), texts: new Set<string>(), textsWithoutId: new Set<string>() };
}

function rememberUser(own: MessageIndex, other: MessageIndex, id: string, text: string): boolean {
  if (id ? other.ids.has(id) || other.textsWithoutId.has(text) : other.texts.has(text)) return false;
  if (id) own.ids.add(id);
  else own.textsWithoutId.add(text);
  own.texts.add(text);
  return true;
}

/**
 * The last `n` messages, as { role, text }, of the viewer entries
 * (transcript-reader.js) of a `cli`'s conversation: text only, without what the
 * CLI adds for the model. An error that ended a turn is kept, because it says
 * why the session stopped.
 *
 * Each entry is read alone (turnOf): turnsFromEntries joins everything one side
 * says into a turn, which for an agent working alone is the whole conversation.
 * One answer can be several entries: Claude's have the same message id, and
 * OpenCode's the same time. A user's message is always one entry, and so is
 * each of Codex's answers, which have ids of their own.
 */
function lastMessages(entries: (Entry | null | undefined)[] | null | undefined, n: number, cli: string): Message[] {
  const messages: (Message & { key?: string | number })[] = [];
  const ordinary = messageIndex();
  const queued = messageIndex();
  for (const entry of entries || []) {
    const isQueued = cli === 'claude' && entry?.type === 'attachment';
    const read = isQueued ? queuedEntry(entry as Entry) : entry;
    const turn = cli === 'claude' ? claudeTurn(read) : plainTurn(read, cli);
    if (!turn) continue;
    if (turn.role === 'user') {
      if (cli === 'claude') {
        const id = typeof read?.uuid === 'string' ? read.uuid : '';
        if (!rememberUser(isQueued ? queued : ordinary, isQueued ? ordinary : queued, id, turn.text)) continue;
      }
      messages.push(turn);
      continue;
    }
    if (cli === 'claude') {
      for (const index of [ordinary, queued]) {
        index.texts.clear();
        index.textsWithoutId.clear();
      }
    }
    const key = read?.message?.id || read?.timestamp;
    const previous = messages.at(-1);
    if (key && previous?.key === key) previous.text += `\n\n${turn.text}`;
    else messages.push({ ...turn, key });
  }
  return n > 0 ? messages.slice(-n).map(({ role, text }) => ({ role, text })) : [];
}

export { lastMessages };
