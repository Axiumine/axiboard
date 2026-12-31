// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Axiboard's tools for OpenCode sessions, as the app runs them (design 5b),
// what the app asks OpenCode's service about them (5c), and the code graph's
// server it adds to the service for their folders (5d). main.js only calls
// this: open-terminal (checkChoice, plan, command, discard, started), the
// sessions herdr-core kept (adopted), their ends (exited), their new ids
// (rekey), their moves (checkMoves), the settings (settingsChanged), the code
// graph turned off (graphOff), the Stop of a session (stop) and stop_session on
// one whose terminal has closed (stopEnded), what a session does for the waits
// (state), the wake of a squad's message (hasTools, prompt, findPrompt) and the
// quit (close). The parts are in
// opencode-service.js, opencode-mcp-host.js, opencode-caller.js,
// opencode-sessions.js, opencode-launch.js and opencode-graph.js.
//
// Each OpenCode session that is open in the app has `session.opencode`:
//   openCodeId    the id OpenCode knows it by, chosen by the app for a new one
//   key           the app's key for it now (it changes at its re-key)
//   holder        what it holds its folders' connections with, its own
//   stateHome     where its service is registered: what the launch script said,
//                 or the default
//   folders       the real folders whose connection may carry its calls: one, or
//                 the old and the new one while it moves
//   tools         whether it has the tools now (they can be turned on and off)
//   hasText       whether its instructions are written in this start
//   launchFolder  its launch script's folder, removed at its end; or null
//   canHaveTools  not on Windows, nor with a server of its own
//   isMoving      a move to another folder is being connected
//   isTooOld      its service is older than 2.4.1, or has no route for the tools
//   ended         aborted at its end, which stops its preparation
//   usesModel     a model or effort was chosen for this start
//   graph         the code graph's server to add for its folder (knowledge.js
//                 sessionLaunch), or null
//   graphFolder   the folder it holds in its service's graph once it was asked
//                 for, which it lets go at its end
// The code graph does not follow a move: it stays in the folder it was added for.
// Only for a session with the tools, or a chosen model, does the app ask the
// service what it does (usesService). The Stop button and stop_session are the
// user's and the agents' own choice: they stop any OpenCode session the app
// opened in a service of 2.4.1 or newer, when one is registered; without one,
// its terminal alone, as before.
// The database also records which sessions have the app's instructions
// (`texts`, db.js opencodeText), over restarts: only those are ever asked to
// drop them. For a session that has no record and no tools, the service is
// contacted only for a Stop, a chosen model (checked and set there before the
// session opens) and the code graph (added there for the session's folder).
// A session whose folder has the tools off, with no model chosen and no code
// graph to add, gets nothing new: it starts and runs as it always did.

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { SERVER_NAME } from './session-mcp-config';
import { INSTRUCTIONS } from './session-control-tools';
import { createOpencodeService } from './opencode-service';
import { createOpencodeMcpHost } from './opencode-mcp-host';
import { createOpencodeGraph } from './opencode-graph';
import { narrowed } from '../common/narrow';
import { fieldsOf } from '../common/unknown-values';
// cbm-locator keeps a CommonJS `module.exports` object: required, as the JS did.
type Registered = (options: { env: NodeJS.ProcessEnv; home: string; folder: string }) => boolean;
const isLocator = (value: unknown): value is { opencodeRegistered: Registered } => typeof fieldsOf(value).opencodeRegistered === 'function';
// eslint-disable-next-line @typescript-eslint/no-require-imports -- CommonJS (module.exports), which an import cannot read
const cbmLocator: unknown = require('./cbm-locator');
const { opencodeRegistered } = narrowed(cbmLocator, isLocator, 'the CBM locator');
import { OPTIONAL_DEADLINE_MS, REQUIRED_DEADLINE_MS, ensureWrapper, createLaunchFolder, removeLaunchFolder, runsOwnServer, canUseScript, launchCommand, prepareOpencodeLaunch } from './opencode-launch';
import type { AgentEntry, PrepareLink, PrepareResult } from './opencode-launch';
import { AGENT_ENTRY } from './opencode-sessions';
import { callerFor, linkFor, realOrNull, tooOld, type HostOptions, type OpencodeOwn, type OpencodeToolsOptions, type ToolsContext, type ToolsSession } from './opencode-tools-context';
import { attach, attachLater, ensureGraph, giveTools, graphLater, hasRecordedText, isOver, makeOwn, setText, takeAwayOldText } from './opencode-tools-holds';
import { adopted, checkMoves, close, exited, graphOff, rekey, removeOldLaunches, settingsChanged } from './opencode-tools-life';
import { findPrompt, hasTools, prompt, state, stop, stopEnded } from './opencode-tools-service';

export type { ToolsSession } from './opencode-tools-context';

// Loaded when the caller gives none: `require` declares nothing about it.
const isSocketClass = (value: unknown): value is HostOptions['WebSocket'] => typeof value === 'function';
function loadWebSocket(): HostOptions['WebSocket'] {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- lazy: ws is loaded only when the caller gives no WebSocket
  const loaded: unknown = require('ws');
  return narrowed(loaded, isSocketClass, 'a WebSocket class');
}

interface ChoiceOptions {
  opencodeModel?: string;
  opencodeEffort?: string;
  customArgs?: string;
  /** The agent of the session, and the text of it to write (agents/agent-channel.ts). */
  agentStart?: { readOnly: boolean };
  /** A read-only session whose agent cannot be used any more. */
  agentReadOnly?: boolean;
  agentInstructions?: string;
}

/** checkChoice's answer for plan, when a model or effort was chosen and nobody refused it. */
export type PlanChoice = { model?: string | undefined; variant?: string | undefined; isChecked: false } | { model?: string | undefined; variant?: string | undefined; isChecked: true; stateHome?: string | null };

/** How a start is decided (plan): what command and started go on. */
export interface Decided {
  openCodeId: string;
  isNew?: boolean | undefined;
  tools: boolean;
  graph: unknown;
  canHaveTools: boolean;
  mode: 'required' | 'optional';
  model?: string | undefined;
  variant?: string | undefined;
  asked: { model?: string | undefined; variant?: string | undefined };
  isChecked: boolean;
  checkedIn: string | null;
  script: string | null;
  launchFolder: string | null;
  agent?: AgentEntry;
}

interface ChoiceRequest {
  launchId: string;
  projectPath: string;
  isNew?: boolean;
  options?: ChoiceOptions | null;
  shell: string;
}

type PlanRequest = ChoiceRequest & { choice?: PlanChoice | null; graph?: unknown };

export const NOT_STARTED = 'Axiboard could not set the model for this OpenCode session, so it was not started.';
export const AGENT_NOT_STARTED = 'Axiboard could not give this OpenCode session its agent, so it was not started. Agents need OpenCode 2.4.1 or newer, with its service on.';
export const NEED_VERSION = "Axiboard's tools need OpenCode 2.4.1 or newer.";
// One deadline for a Stop, under the phone's 20 s: then its requests are aborted, and the terminal closes.
export const STOP_DEADLINE_MS = 15_000;

/**
 * The name the sessions see the tools under. Another data folder is another
 * copy of the app: with a name of its own, two copies never take each other's
 * calls in a folder.
 */
export function serverName(dataDir: string, home: string): string {
  if (path.resolve(dataDir) === path.join(home, '.axiboard')) return SERVER_NAME;
  // nosemgrep: ajinabraham.njsscan.crypto.crypto_node.node_sha1 -- names the tools after the data folder, not a security use
  return `${SERVER_NAME}_${crypto.createHash('sha1').update(dataDir).digest('hex').slice(0, 6)}`;
}

/** The text that comes with the tools, with the name they are under in this folder. `more`: what is said to this session besides. */
export function instructionsFor(name: string, more = ''): string {
  const said = [INSTRUCTIONS, more].filter(Boolean).join('\n');
  return `${said}\n- In OpenCode's Code Mode, these tools are under tools.${name}; otherwise their names start with ${name}_.`;
}

// --- The launch ---

const chosenIn = (options?: ChoiceOptions | null): { model?: string | undefined; variant?: string | undefined } => ({ model: options?.opencodeModel || undefined, variant: options?.opencodeEffort || undefined });

/** A choice the service did not take: refused with its reason, or else left for the preparation to check. */
const notTaken = (refusal: string | undefined, unchecked: PlanChoice): PlanChoice | { error: string } => (refusal ? { error: refusal } : unchecked);

/**
 * The model and effort chosen for a start, checked with the service before
 * the process starts, when one runs: null when none was chosen (nothing is
 * asked), { error } to refuse the start with, or { model, variant,
 * isChecked, stateHome } for plan, `stateHome` being the folder of the service
 * that was asked. An effort alone gets the session's model, or the folder's
 * for a new one. When the service cannot answer yet, the preparation checks
 * them (isChecked false). A resumed session must be idle.
 */
async function checkChoice(ctx: ToolsContext, { launchId, projectPath, isNew, options, shell }: ChoiceRequest): Promise<PlanChoice | { error: string } | null> {
  const { model, variant } = chosenIn(options);
  if (!model && !variant) return null;
  const unchecked: PlanChoice = { model, variant, isChecked: false };
  if (!canUseScript({ shell, platform: ctx.platform, customArgs: options?.customArgs })) return unchecked; // plan refuses it
  const link = linkFor(ctx, ctx.defaultStateHome);
  if (!(await link.service.discover()).ok) return unchecked;
  const directory = realOrNull(ctx, projectPath) ?? projectPath;
  const chosen = await link.sessions.choose({ id: launchId, directory, isNew, model, variant });
  if (!chosen.ok) return notTaken(chosen.refusal, unchecked);
  if (!isNew && (await link.sessions.state(launchId, directory)) !== 'idle') return { error: NOT_STARTED };
  return { model: chosen.model, variant: chosen.variant, isChecked: true, stateHome: ctx.defaultStateHome };
}

/** The model and effort a start goes with: the ones the service checked, else the ones asked for. */
function settled(choice: PlanChoice | null, asked: Decided['asked']): Pick<Decided, 'model' | 'variant' | 'isChecked' | 'checkedIn'> {
  if (choice?.isChecked) return { model: choice.model, variant: choice.variant, isChecked: true, checkedIn: choice.stateHome ?? null };
  return { model: asked.model, variant: asked.variant, isChecked: false, checkedIn: null };
}

/** A start that cannot go through the script: refused when it must, else as it is without one. */
const withoutScript = (decided: Decided): Decided | { error: string } => (decided.mode === 'required' ? { error: refusalOf(decided) } : decided);

/**
 * What a start writes of the session's agent: its text and its read-only permissions, or, for a resumed session whose
 * agent is gone, the removal of the text it had. Undefined when there is nothing to write.
 */
function agentEntry(ctx: ToolsContext, { launchId, isNew, options }: PlanRequest): AgentEntry | undefined {
  const start = options?.agentStart;
  if (start) return { text: options.agentInstructions ?? null, readOnly: start.readOnly };
  const readOnly = options?.agentReadOnly === true;
  return readOnly || (!isNew && ctx.hadAgent(launchId)) ? { text: null, readOnly } : undefined;
}

/** A session with an agent to give, or with a model or effort, does not start without them. */
function modeOf(asked: Decided['asked'], agent: AgentEntry | undefined): 'required' | 'optional' {
  const hasAgent = !!agent && (agent.text !== null || agent.readOnly);
  return asked.model || asked.variant || hasAgent ? 'required' : 'optional';
}

/** What is known of a start before its script: the model, and whether it can have the tools and the graph's server. */
function decide(ctx: ToolsContext, { launchId, projectPath, isNew, options, choice = null, graph = null }: PlanRequest, agent: AgentEntry | undefined): Decided {
  const asked = chosenIn(options);
  const canHaveTools = ctx.platform !== 'win32' && !runsOwnServer(options?.customArgs);
  const tools = canHaveTools && !!ctx.settingsFor(projectPath).agentSessions;
  // A server of its own (--server, --standalone, Windows) is not the shared service.
  const graphServer = canHaveTools && graph ? graph : null;
  return { openCodeId: launchId, isNew, tools, graph: graphServer, canHaveTools, mode: modeOf(asked, agent), ...settled(choice, asked), asked, script: null, launchFolder: null, ...(agent && { agent }) };
}

const hasNothingToWrite = ({ tools, graph, agent, mode }: Decided): boolean => !tools && !graph && !agent && mode === 'optional';

/** An effort alone is for a model: a new session's would be the folder's, which the service did not give. */
const lacksItsModel = ({ asked, model }: Decided): boolean => !!(asked.model || asked.variant) && !model;

/**
 * How an OpenCode session starts, decided right before its process: { error }
 * when it must not start, or the plan for command and started. Only a session
 * with the tools, the code graph's server to add, a model or effort, or an
 * agent, starts through the script. `choice` is checkChoice's; `graph` is knowledge.js
 * sessionLaunch's opencodeServer, or null.
 */
function plan(ctx: ToolsContext, request: PlanRequest): Decided | { error: string } {
  const { isNew, options, shell } = request;
  const isScripted = canUseScript({ shell, platform: ctx.platform, customArgs: options?.customArgs });
  const decided = decide(ctx, request, isScripted ? agentEntry(ctx, request) : undefined);
  if (hasNothingToWrite(decided)) return decided;
  if (isNew && lacksItsModel(decided)) return { error: NOT_STARTED };
  if (!isScripted) return withoutScript(decided);
  try {
    return { ...decided, script: ensureWrapper(ctx.launchDir), launchFolder: createLaunchFolder(ctx.launchDir) };
  } catch (err) {
    ctx.log.error('[opencode] the launch script could not be written', err);
    return withoutScript(decided);
  }
}

function command(decided: Decided, { shell, binary, args, customArgs, preLaunchCmd }: { shell: string; binary: string; args: string[]; customArgs?: string; preLaunchCmd?: string }): string {
  return launchCommand({ shell, binary, args, customArgs, preLaunchCmd, script: String(decided.script), launchFolder: String(decided.launchFolder), mode: decided.mode });
}

/** The start did not happen: what plan made goes. */
function discard(decided?: Decided | null): void {
  removeLaunchFolder(decided?.launchFolder);
}

/** What the launch prepares through, once the script has said where the service is. */
function connectFor(ctx: ToolsContext, session: ToolsSession, own: OpencodeOwn, stateHome: string): PrepareLink {
  own.stateHome = stateHome;
  ctx.stateHomes.set(own.openCodeId, stateHome);
  // herdr-core keeps it, for the next start of the app.
  try {
    session.pty?.relabel?.({ opencodeState: stateHome });
  } catch {
    // The session is picked up again with the default folder.
  }
  const link = linkFor(ctx, stateHome);
  return {
    service: link.service,
    sessions: {
      create: (input) => link.sessions.create(input),
      choose: (input) => link.sessions.choose(input),
      state: (id, folder) => link.sessions.state(id, folder),
      setModel: (id, folder, choice) => link.sessions.setModel(id, folder, choice),
      setAgent: (id, folder, text) => link.sessions.setInstructions(id, folder, text, { name: AGENT_ENTRY }),
      restrict: (id) => link.sessions.restrict(id),
      async setInstructions(openCodeId: string, folder: string, text: string) {
        const written = await setText(ctx, link, { openCodeId, folder, text });
        own.hasText = written.ok;
        return written;
      },
    },
    // A session that ended meanwhile holds nothing more: its end let go of what it had.
    attach: (directory) => (isOver(session, own) ? null : attach(ctx, own, link, directory)),
    graph: (folder) => ensureGraph(ctx, { session, own, link }, folder),
    ready: (folder) => link.host.ready(folder),
    instructions: (folder) => ctx.textFor(own, link.host.serverName(folder)),
    tooOld: () => tooOld(ctx, link, session),
  };
}

const choseModel = ({ model, variant }: Decided['asked']): boolean => !!(model || variant);

/** Only a start with something of an agent says so to its preparation. */
const agentOf = ({ agent }: Decided): { agent?: AgentEntry } => (agent ? { agent } : {});

/** What the log and the window are told of a required start that failed: a name the service does not have as it is, else what was not done. */
const refusalOf = (decided: Decided, refusal?: string): string => refusal || (decided.agent ? AGENT_NOT_STARTED : NOT_STARTED);

/**
 * The session's process has started, under `key`. Its id is tracked now, not
 * once OpenCode has written it. Returns the preparation's promise for a
 * required start, which open-terminal waits for; null for any other.
 */
function started(ctx: ToolsContext, key: string, session: ToolsSession, decided: Decided): Promise<PrepareResult | { ok: false; error: string }> | null {
  const own = makeOwn(ctx, key, decided.openCodeId, {
    launchFolder: decided.launchFolder,
    canHaveTools: decided.canHaveTools,
    usesModel: choseModel(decided.asked),
    graph: decided.graph,
  });
  session.opencode = own;
  if (decided.tools) giveTools(ctx, own);
  else if (!decided.isNew && decided.canHaveTools && hasRecordedText(ctx, decided.openCodeId)) void takeAwayOldText(ctx, session, own);
  if (!decided.script) {
    if (decided.tools) void attachLater(ctx, session, own);
    graphLater(ctx, session, own);
    return null;
  }
  const done = ctx
    .prepare(
      {
        launchFolder: String(decided.launchFolder),
        openCodeId: decided.openCodeId,
        directory: session.projectPath,
        isNew: decided.isNew,
        tools: decided.tools,
        graph: !!own.graph,
        model: decided.model,
        variant: decided.variant,
        asked: decided.asked,
        isChecked: decided.isChecked,
        checkedIn: decided.checkedIn,
        ...agentOf(decided),
        deadlineMs: decided.mode === 'required' ? REQUIRED_DEADLINE_MS : OPTIONAL_DEADLINE_MS,
        signal: own.ended.signal,
      },
      { timers: ctx.timers, realpath: ctx.realpath, connect: (stateHome) => connectFor(ctx, session, own, stateHome) },
    )
    .then((result) => {
      if (result.ok) return result;
      ctx.log.info(`[opencode] ${key}: ${decided.mode === 'required' ? 'not started' : 'started without waiting for its tools'}: ${result.error}`);
      // An optional start goes on without the guarantee: the tools, and the text of a
      // resumed session, can still come at a later step. Not where they cannot work.
      if (decided.mode === 'optional' && decided.tools && session.opencode === own && !own.isTooOld) void attachLater(ctx, session, own);
      // So can the code graph, when the preparation did not get to it.
      if (decided.mode === 'optional' && session.opencode === own) graphLater(ctx, session, own);
      // A name the service does not have is said as it is; any other failure as the design says.
      return { ok: false, error: refusalOf(decided, result.refusal) };
    });
  return decided.mode === 'required' ? done : null;
}

/** The parts of the tools that a caller may stand in for, the app's own where it does not. */
function partsOf({ WebSocket = loadWebSocket(), makeService = createOpencodeService, makeHost = createOpencodeMcpHost, makeGraph = createOpencodeGraph, prepare = prepareOpencodeLaunch }: OpencodeToolsOptions) {
  return { WebSocket, makeService, makeHost, makeGraph, prepare };
}

/** What is said to a session besides the tools' own text. A session starts without it rather than not at all. */
async function moreFor({ moreInstructions, log }: Pick<OpencodeToolsOptions, 'moreInstructions' | 'log'>, key: string): Promise<string> {
  try {
    return (await moreInstructions?.(key)) ?? '';
  } catch (err) {
    log.error('[opencode] could not read what else a session is told', err);
    return '';
  }
}

/** The options with their defaults, and what one run of the tools holds. */
function contextOf(options: OpencodeToolsOptions): ToolsContext {
  const {
    dataDir,
    home,
    env = process.env,
    platform = process.platform,
    harness,
    handleRpc,
    checkCaller,
    settingsFor,
    sessions,
    emit,
    texts,
    log,
    timers = { setTimeout, clearTimeout, now: Date.now },
    realpath = fs.realpathSync,
    hasRegistration = (stateHome: string) => fs.existsSync(path.join(stateHome, 'opencode', 'service.json')),
    hasGraph = (folder: string) => opencodeRegistered({ env, home, folder }),
    hadAgent = () => false,
  } = options;
  const given = { name: serverName(dataDir, home), dataDir, home, env, platform, harness, handleRpc, checkCaller, settingsFor, sessions, emit, texts, log, timers, realpath, ...partsOf(options), hasRegistration, hasGraph, hadAgent };
  return callerFor({
    ...given,
    launchDir: path.join(dataDir, 'opencode-launch'),
    defaultStateHome: path.isAbsolute(env.XDG_STATE_HOME || '') ? String(env.XDG_STATE_HOME) : path.join(home, '.local', 'state'),
    links: new Map(),
    stateHomes: new Map(),
    endedIds: new Map(),
    isClosed: false,
    holders: 0,
    needVersion: NEED_VERSION,
    stopDeadlineMs: STOP_DEADLINE_MS,
    textFor: async (own, name) => instructionsFor(name ?? given.name, await moreFor(options, own.key)),
  });
}

/**
 *   dataDir, home, env    the app's data folder, the home folder, the app's environment
 *   harness()             the OpenCode harness (parentSessionId, sessionFolder)
 *   handleRpc             createRpcHandler's, over the control core
 *   checkCaller(id)       the core's, the last check of every call
 *   settingsFor(folder)   effectiveSettings
 *   sessions              the app's activeSessions
 *   emit                  broadcast.js's, for the one message about the version
 *   texts                 { has(openCodeId), set(openCodeId, written) }: which sessions have the
 *                         app's instructions in OpenCode (db.js opencodeText)
 *   hasRegistration(stateHome)  whether a service is registered there at all: without
 *                         one, a TUI runs its own server, which ends with it
 *   hasGraph(folder)      whether OpenCode's configuration has CBM for that folder
 *                         (cbm-locator.js), the user's or the project's
 *   hadAgent(openCodeId)  whether the session was started with an agent (agents/links.ts)
 *   moreInstructions(key)  what the core says to this session besides (the agents, the merge queue)
 */
export function createOpencodeTools(options: OpencodeToolsOptions) {
  const ctx = contextOf(options);
  return {
    checkChoice: (request: ChoiceRequest) => checkChoice(ctx, request),
    plan: (request: PlanRequest) => plan(ctx, request),
    command,
    discard,
    started: (key: string, session: ToolsSession, decided: Decided) => started(ctx, key, session, decided),
    adopted: (key: string, session: ToolsSession, labels: Record<string, unknown> = {}, { graph = null }: { graph?: unknown } = {}) => adopted(ctx, key, session, { labels, graph }),
    exited: (session?: ToolsSession | null) => exited(ctx, session),
    rekey: (from: string, to: string) => rekey(ctx, from, to),
    settingsChanged: () => settingsChanged(ctx),
    checkMoves: () => checkMoves(ctx),
    removeOldLaunches: () => removeOldLaunches(ctx),
    graphOff: (folders: string[], kept?: string[]) => graphOff(ctx, folders, kept),
    close: () => close(ctx),
    state: (id: string) => state(ctx, id),
    stop: (key: string, session?: ToolsSession | null) => stop(ctx, key, session),
    stopEnded: (id: string, folder?: string | null) => stopEnded(ctx, id, folder),
    hasTools: (id: string) => hasTools(ctx, id),
    prompt: (id: string, text: string, messageId: string) => prompt(ctx, id, text, messageId),
    findPrompt: (id: string, messageId: string) => findPrompt(ctx, id, messageId),
  };
}
