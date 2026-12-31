// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a running session may do to others through Axiboard's tools
// (session-control-tools.js): start sessions, list and read them, wait for
// them, stop them, and message its squad and share what each one does and the
// files it edits. The starts are in session-starts.ts; the ids, states and
// waits of live sessions in session-control-live.js; what a session does with
// its squad in session-control-squad.ts, over the squad's files (squad-store.js)
// and the lines that wake a session for a message (squad-delivery.js).
//
// A squad is a first session and the sessions started from it, at any level.
// The first one gets its squad, and the name "lead", when its first launch
// succeeds or when it first writes to its squad (a message, its status, a
// claim); each session it or the others start gets a name of its own.

import { turnOf, COMMAND_TEXT } from './prompt-improver';
import { CLI_NAMES, SessionStarts, checkedPrompt, launchOptions, type FolderSettings, type StartArgs } from './session-starts';
import { LaunchLimits } from './launch-limits';
import { ABSENT_APP } from './session-control-guards';
import { createSquadLinks } from './manage/squad-link';
import { ResumeSession } from './manage/resume-session';
import { createDestination } from './manage/destination';
import { createManageControl } from './manage/manage-control';
import { CANCELLED, FAILED, NOT_IN_SQUAD, NOT_OPEN, Refusal, STOP_NOT_CONFIRMED, refuse } from './session-control-messages';
import { createStopSession } from './manage/stop-session';
import { ReadScope, isGivenBy, levelOf } from './manage/read-scope';
import type { FollowedSession } from './session-control-live';
import { createLiveSessions } from './session-control-live';
import type { Message } from './session-control-read';
import { SessionReads } from './session-control-read';
import type { PlanReadOptions } from './session-control-tools';
import { TOOLS, createPlanControl, readArguments } from './session-control-tools';
import * as genUiStore from './genui-store';
import type { ControlLiveState } from './session-control-types';
import type { CallOutcome, CallerCheck, SessionControlDeps } from './session-control-deps';
import { createSquadTools } from './session-control-squad';
import { createUiTools } from './session-control-ui';
import { present } from '../common/present';

export type { CallOutcome };

const TOOLS_OFF = "Axiboard's tools are turned off for this folder.";
const NOT_YOURS_TO_STOP = 'You can only stop sessions you started, or that they started.';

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
 *   tools()                 the tools, as an MCP server lists them; givesImages: one may answer with an image
 *   onLiveEvent(channel, args)  must get every event of broadcast.js (addSink), from
 *                           the start of the app
 *   squadStory(id)          the story.md of a session's squad, written now: { file },
 *                           or { error }
 *   shared                  what the apps outside Axiboard use of all this (external/)
 */
/** What every part of the core stands on: the live sessions, the launch limits, the squads' links, and who may call. */
function createCore({ liveState, liveStates, agentState, setTimer, clearTimer, db, usage, settingsFor }: SessionControlDeps) {
  const live = createLiveSessions({ liveState, agentState, setTimer, clearTimer });
  const limits = new LaunchLimits({ db, liveStates, usage });
  const squadLinks = createSquadLinks({ db, refuse });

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

  return { live, limits, squadLinks, runningSession, checkCaller, reachableId };
}

type Core = ReturnType<typeof createCore>;

/** Where sessions are, who may read them, and the reading of them. */
function createViews({ db, projects, squads, liveState, liveStates, readTail, settingsFor, app }: SessionControlDeps, { live }: Core) {
  const places = createDestination({ db, projects, liveState, liveStates, refuse });
  const { projectByFolder, placeOf } = places;

  // --- The other tools (those that list and read are in session-control-read.ts) ---

  const settingsOf = (id: string): FolderSettings => settingsFor(String(reads.rowOf(id).projectPath)); // no folder: the settings of none, as no folder is "null"
  const scope: ReadScope = new ReadScope({
    squadOf: (id) => db.getMeta(id)?.squadId,
    projectOf: (id) => reads.projectOfSession(id)?.id,
    exists: (id) => !!(liveState(id) ?? db.getCachedSessionInfo(id)),
    levelOf: (id) => levelOf(settingsOf(id).agentSessionsRead),
    isGiven: (callerId, id) => isGivenBy(app, callerId, id),
  });
  const reads: SessionReads = new SessionReads({
    db,
    projects,
    squads,
    liveState,
    liveStates,
    readTail,
    projectByFolder,
    refuse,
    scope,
    currentId: live.currentId,
    stateOf: live.stateOf,
    projectOf: (id, folder) => placeOf(id, folder).project,
    unread: () => app?.unread() ?? [],
  });

  return { ...places, settingsOf, scope, reads };
}

type Views = ReturnType<typeof createViews>;

/** Starting and resuming sessions, and the tools that look at Axiboard itself. */
function createStarting(deps: SessionControlDeps, { live, limits, squadLinks, runningSession }: Core, views: Views) {
  const { launcher, db, projects, liveState, liveStates, settingsFor, isCliEnabled, newId, log, createWorktree, carryClaudeAnswers = async () => {}, plans, app } = deps;
  const { projectByFolder, placeOf, hasFolder, destination, settingsOf, scope, reads } = views;
  const resumed = new ResumeSession<FolderSettings>({ launcher, db, projects, reads, live, limits, squadLinks, hasFolder, placeOf, settingsFor, launchOptions, isCliEnabled, cliNames: CLI_NAMES, newId, carryClaudeAnswers, log, refuse });
  const starts = new SessionStarts({ launcher, db, live, limits, squadLinks, resumed, runningSession, destination, settingsFor, isCliEnabled, createWorktree, carryClaudeAnswers, newId, log, agents: deps.agents });
  const { inTurn } = starts;
  const linkedStart = { launcher, db, live, limits, squadLinks, launchOptions, newId, inTurn, destination, refuse };
  const manage = createManageControl({
    app: app ?? ABSENT_APP,
    ...linkedStart,
    projects,
    plans,
    reads,
    scope,
    projectByFolder,
    settingsOf,
    liveState,
    currentId: live.currentId,
    liveStates,
    stateOf: live.stateOf,
    log,
    runningSession,
    settingsFor,
    isCliEnabled,
    checkedPrompt,
    agents: deps.agents,
    squadOf: (id) => [id, ...db.squadMembers(db.getMeta(id)?.squadId ?? '').map((member) => member.sessionId)],
  });

  return { starts, inTurn, manage };
}

/** wait_for_sessions and stop_session. */
function createWaitAndStop({ stopSession, stopEnded = () => null, log }: SessionControlDeps, { live, limits, reachableId }: Core, reads: SessionReads) {
  async function waitForSessions(caller: FollowedSession, { sessionIds, until, timeoutSeconds }: { sessionIds: string[]; until?: string; timeoutSeconds: number }, signal?: AbortSignal) {
    const ids = sessionIds.map((id) => reachableId(caller, id));
    const result = await live.waitFor(ids, { until, seconds: timeoutSeconds, signal });
    return result ?? refuse(CANCELLED);
  }

  const stop = createStopSession({ stopSession, stopEnded, live, rowOf: (id) => reads.rowOf(id), log, refuse });

  async function stopOne(caller: FollowedSession, args: { sessionId: string }) {
    const id = reachableId(caller, args.sessionId);
    // Never true for the caller itself: launchersOf leaves the session out.
    if (!limits.launchersOf(id).includes(caller.id)) refuse(NOT_YOURS_TO_STOP);
    return stop(id);
  }

  return { waitForSessions, stopOne, stop };
}

// Each tool's arguments are what readArguments checked against its schema. Tool is written as a method, so each may name its own.
type Tool = { run(caller: FollowedSession, args: object, signal?: AbortSignal): unknown }['run'];
const TEXT_TOOLS = new Set(['ui_reference', 'show_ui']);

/** The call of one tool by its name, for one session. It never throws. */
function createCall(run: Record<string, Tool>, live: Core['live'], log: SessionControlDeps['log']) {
  return async function call(callerId: string, name: string, args: unknown, context?: { signal?: AbortSignal }): Promise<CallOutcome> {
    let caller: FollowedSession | null = null;
    try {
      const tool = TOOLS.find((candidate) => candidate.name === name);
      if (!tool) return { ok: false, error: `Unknown tool: ${name}.` };
      const checked = readArguments(tool, args);
      if ('error' in checked) return { ok: false, error: checked.error };
      // The call is this session's until it ends, whatever id it has by then.
      caller = live.follow(callerId);
      const result = await present(run[name], `tool ${name}`)(caller, checked.values, context?.signal);
      return TEXT_TOOLS.has(name) ? { ok: true, text: String(result) } : { ok: true, value: result };
    } catch (err) {
      if (err instanceof Refusal) return { ok: false, error: err.message };
      log.error('[session-control] call failed:', name, err);
      return { ok: false, error: FAILED };
    } finally {
      caller?.release();
    }
  };
}

/**
 * The tools by name. Each names the arguments readArguments checked against its schema.
 */
function toolTable(starting: ReturnType<typeof createStarting>, reads: SessionReads, waits: ReturnType<typeof createWaitAndStop>, others: Record<string, Tool>): Record<string, Tool> {
  const { starts, manage } = starting;
  return {
    list_projects: (_caller, args: Parameters<SessionReads['listProjects']>[0]) => reads.listProjects(args),
    list_sessions: (caller, args: Parameters<SessionReads['listSessions']>[1]) => reads.listSessions(caller, args),
    start_session: (caller, args: StartArgs, signal) => starts.start(caller, args, signal),
    read_session: (caller, args: Parameters<SessionReads['readSession']>[1]) => reads.readSession(caller, args),
    wait_for_sessions: waits.waitForSessions,
    stop_session: waits.stopOne,
    ...others,
    ...manage,
  };
}

export function createSessionControl(deps: SessionControlDeps) {
  const { plans, projects, genUi = genUiStore } = deps;
  const core = createCore(deps);
  const views = createViews(deps, core);
  const starting = createStarting(deps, core, views);
  const { reads, placeOf, projectByFolder } = views;
  const waits = createWaitAndStop(deps, core, reads);
  const { live, limits, runningSession, checkCaller } = core;
  const squad = createSquadTools(deps, { reads, placeOf, stateOf: live.stateOf, runningSession });
  const ui = createUiTools(genUi, reads);
  const { readPlan, readEveryPlan, updatePlan } = createPlanControl({
    plans,
    listProjects: () => projects.listProjects(),
    refuse,
    projectOf: (id) => reads.projectOfSession(id),
  });
  const run = toolTable(starting, reads, waits, {
    send_message: squad.sendMessage,
    notify_user: squad.notifyUser,
    read_messages: squad.readMessages,
    set_status: squad.setStatus,
    claim_files: squad.claimFiles,
    release_files: squad.releaseFiles,
    ui_reference: ui.uiReference,
    show_ui: ui.showUi,
    read_plan: (caller, args: PlanReadOptions) => (args.everyProject ? readEveryPlan(args) : readPlan(caller, args)),
    update_plan: updatePlan,
  });

  // `shared` is for the apps outside Axiboard (external/): the same sessions, limits and turns, without a session that calls.
  return {
    call: createCall(run, live, deps.log),
    checkCaller,
    givesImages: true,
    tools: () => TOOLS,
    onLiveEvent: live.onEvent,
    squadStory: squad.squadStory,
    shared: { live, limits, inTurn: starting.inTurn, stop: waits.stop, placeOf, projectByFolder },
  };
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
  isSidechain?: boolean | undefined;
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
  const cleaned = Array.isArray(content) ? (content as ({ type?: string; text?: unknown } | null)[]).map((block) => (block?.type === 'text' ? { ...block, text: clean(block.text) } : block)) : clean(content);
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
    else messages.push(key ? { ...turn, key } : turn);
  }
  return n > 0 ? messages.slice(-n).map(({ role, text }) => ({ role, text })) : [];
}

export { STOP_NOT_CONFIRMED, lastMessages };
