// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// start_session with resume or forkFrom: the prompt goes on with the
// conversation of a session the caller may read, in that session, or in a fork
// of it. It runs in the source's folder with the source's CLI, with the settings
// of that folder, and is filed under the caller as any session it starts.

import { starterIdOf } from '../../../shared/src/session-origin';
import type { Caller } from '../session-control-read';
import { TURNED_OFF } from '../session-control-messages';
import { carryAnswers, startingPrompt } from '../session-control-worktree';
import type { CachedSession, Cli, Project, SessionMeta } from '../session-control-types';
import type { LaunchLimits, LimitSettings } from '../launch-limits';
import type { SessionAgents } from '../session-starts';
import type { createSquadLinks, LaunchLink } from './squad-link';
import { isCli } from './update-schedules';

const BOTH = 'Give "resume" or "forkFrom", not both.';
const STARTING = 'That session is still starting.';
const OPEN = 'That session is already open, so the prompt would be lost. Send it a message if it is in your squad, or use "forkFrom".';
const OPENED_MEANWHILE = 'That session was opened meanwhile, and the prompt was not sent. Send it a message if it is in your squad.';
const ARCHIVED = 'That session is archived. The user can unarchive it.';
const NO_CONVERSATION = 'That session has no conversation to go on with yet.';
const NO_FORK = 'OpenCode sessions cannot be forked.';
const OTHER_SQUAD = 'That session is in another squad, and resume would move it to yours. Use "forkFrom".';
const STARTED_YOU = 'That session started you: it cannot become a session you started. Use "forkFrom".';
const KEEPS_NAME = 'That session is already in your squad and keeps its name: leave "name" out.';
// What says where a new session goes: the one that goes on has its place already.
const PLACE = ['cli', 'folder', 'projectId', 'project', 'trackId', 'track', 'worktree'] as const;

/** The arguments of start_session that are read here. */
export type ResumeArgs = Partial<Record<(typeof PLACE)[number] | 'resume' | 'forkFrom' | 'name' | 'model' | 'effort', string>>;

/** The session to go on from. */
interface Source {
  id: string;
  forks: boolean;
  cli: Cli;
  folder: string;
  /** Already in the caller's squad: it keeps its name, and is not one more child. */
  member: SessionMeta | null;
}

/** What the call has already checked of itself (session-starts.ts). */
export interface ResumeCall {
  prompt: string;
  callerFolder: string;
  callerSettings: LimitSettings;
  /** Ends the call when it was cancelled meanwhile: reading the usage takes time. */
  stillWanted: () => void;
}

interface ResumeSessionDeps<Settings> {
  launcher: { launch(request: Record<string, unknown>, extra: { launch: LaunchLink; renewTrust: boolean }): Promise<{ error?: string; sessionId: string; alreadyRunning?: boolean }> };
  db: { getMeta(id: string): SessionMeta | null | undefined; getCachedSessionInfo(id: string): CachedSession | null | undefined };
  projects: { listProjects(): Project[] };
  /** The id to read of a session the caller named, or the call ends (session-control-read.ts). */
  reads: { readableId(caller: Caller, givenId: string): string };
  live: { stateOf(id: string): string; isRunning(id: string): boolean; noteStarted(id: string): string };
  limits: Pick<LaunchLimits, 'refusalFor' | 'quotaRefusal' | 'launchersOf'>;
  squadLinks: ReturnType<typeof createSquadLinks>;
  hasFolder: (project: Project, folder: string) => boolean;
  placeOf: (id: string, folder: string) => { project: Project | null | undefined };
  settingsFor: (folder: string) => Settings;
  launchOptions: (cli: Cli, settings: Settings, args: ResumeArgs) => Record<string, unknown>;
  isCliEnabled: (cli: string) => boolean;
  cliNames: Record<Cli, string>;
  newId: () => string;
  carryClaudeAnswers: (from: string, to: string) => Promise<unknown>;
  log: { error(...args: unknown[]): void };
  /** None where there are no agent profiles. */
  agents?: Pick<SessionAgents, 'checkGoOn'> | undefined;
  refuse: (message: string) => never;
}

export class ResumeSession<Settings extends { agentSessions?: boolean }> {
  private readonly deps: ResumeSessionDeps<Settings>;

  constructor(deps: ResumeSessionDeps<Settings>) {
    this.deps = deps;
  }

  async start(caller: Caller, args: ResumeArgs, { prompt, callerFolder, callerSettings, stillWanted }: ResumeCall) {
    const { deps } = this;
    const source = this.sourceOf(caller, args);
    this.checkFolder(source.folder, callerFolder);
    const settings = deps.settingsFor(source.folder);
    if (!settings.agentSessions) deps.refuse(TURNED_OFF);
    this.refuseIf(deps.limits.refusalFor(caller.id, callerSettings, !!source.member));
    // Claude's Worktree option would give a fork a folder where its conversation is not found.
    const options = { ...deps.launchOptions(source.cli, settings, args), ...(source.cli === 'claude' && { worktree: false }) };
    const { project } = deps.placeOf(source.id, source.folder);
    this.refuseIf(await deps.limits.quotaRefusal(source.cli, project?.id ?? null, callerSettings));
    stillWanted();
    const callerWas = caller.id;
    const { link, hadSquad } = this.linkFor(callerWas, source, args.name);
    if (source.cli === 'claude') await carryAnswers(deps.carryClaudeAnswers, callerFolder, source.folder, deps.log);
    const sessionId = await this.launch(source, prompt, options, link);
    deps.squadLinks.join(caller.id, { sessionId, link, callerWas, hadSquad });
    return { sessionId, name: link.squadName, projectId: project?.id ?? null, projectName: project?.name ?? null, folder: source.folder, cli: source.cli };
  }

  /** The id the call names, when it says one way to go on and nothing that would place the session elsewhere. */
  private named(caller: Caller, args: ResumeArgs): { id: string; forks: boolean } {
    const { reads, refuse } = this.deps;
    if (args.resume !== undefined && args.forkFrom !== undefined) refuse(BOTH);
    const extra = PLACE.find((key) => args[key] !== undefined);
    if (extra) refuse(`"${extra}" does not go with "resume" or "forkFrom": the session keeps its own folder and CLI.`);
    const id = reads.readableId(caller, String(args.forkFrom ?? args.resume));
    this.deps.agents?.checkGoOn(caller.id, id);
    return { id, forks: args.forkFrom !== undefined };
  }

  /** The session the call names, when it can be gone on from. */
  private sourceOf(caller: Caller, args: ResumeArgs): Source {
    const { db, live, refuse } = this.deps;
    const { id, forks } = this.named(caller, args);
    if (db.getMeta(id)?.archived) refuse(ARCHIVED);
    if (live.stateOf(id) === 'starting') refuse(STARTING);
    if (!forks && live.isRunning(id)) refuse(OPEN);
    const row = db.getCachedSessionInfo(id);
    const folder = row?.projectPath || refuse(NO_CONVERSATION);
    const cli = this.cliOf(row?.runtime, forks);
    return { id, forks, cli, folder, member: forks ? null : this.memberOf(caller.id, id, args.name) };
  }

  private cliOf(runtime: string | null | undefined, forks: boolean): Cli {
    const { isCliEnabled, cliNames, refuse } = this.deps;
    // A row from before the CLI was recorded is Claude's.
    const cli: Cli = isCli(runtime) ? runtime : 'claude';
    if (forks && cli === 'opencode') refuse(NO_FORK);
    if (!isCliEnabled(cli)) refuse(`${cliNames[cli]} is turned off in Axiboard's settings.`);
    return cli;
  }

  /** The caller's squad member that resume names, or null for a session that becomes a new one of the caller's. */
  private memberOf(callerId: string, id: string, name: string | undefined): SessionMeta | null {
    const { db, limits, refuse } = this.deps;
    if (limits.launchersOf(callerId).includes(id)) refuse(STARTED_YOU);
    const meta = db.getMeta(id);
    if (!meta?.squadId) return null;
    if (meta.squadId !== db.getMeta(callerId)?.squadId) refuse(OTHER_SQUAD);
    if (name !== undefined) refuse(KEEPS_NAME);
    return meta;
  }

  /** The folder must still be one of a project that is open, or the caller's own. */
  private checkFolder(folder: string, callerFolder: string): void {
    const { projects, hasFolder, refuse } = this.deps;
    const owned = folder === callerFolder || projects.listProjects().some((project) => project.status !== 'done' && hasFolder(project, folder));
    if (!owned) refuse(`The folder of that session, ${folder}, is not in a project any more.`);
  }

  private refuseIf(why: string | null): void {
    if (why) this.deps.refuse(why);
  }

  /** A member keeps its link, but one that only the user started is the caller's from now on; any other session, and a fork, becomes a child of the caller. */
  private linkFor(callerId: string, { member, cli }: Source, wanted: string | undefined): { link: LaunchLink; hadSquad: boolean } {
    const { db, squadLinks, newId } = this.deps;
    if (member?.squadId) {
      return { link: { launchedBy: starterIdOf(member.launchedBy) ?? callerId, squadId: member.squadId, squadName: String(member.squadName) }, hadSquad: true };
    }
    const squadId = db.getMeta(callerId)?.squadId || null;
    const squadName = squadLinks.chooseName(wanted, cli, squadId);
    return { link: { launchedBy: callerId, squadId: squadId || newId(), squadName }, hadSquad: !!squadId };
  }

  private async launch({ id, forks }: Source, prompt: string, options: Record<string, unknown>, link: LaunchLink): Promise<string> {
    const { launcher, live, refuse } = this.deps;
    const launched = await launcher.launch(
      {
        mode: forks ? 'fork' : 'resume',
        sessionId: id,
        initialPrompt: startingPrompt(prompt),
        options,
      },
      { launch: link, renewTrust: true },
    );
    if (launched.error) refuse(launched.error);
    if (launched.alreadyRunning) refuse(OPENED_MEANWHILE);
    // Either id may have changed during the launch.
    return live.noteStarted(launched.sessionId);
  }
}
