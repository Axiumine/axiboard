// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sessions an app outside Axiboard starts, waits for and stops. Each one
// starts only after the user has read the whole of it and said yes, with the
// permissions of the project's folder. It never gets Axiboard's own tools
// (app/session-tools-server.ts), and its dangerous commands are always held
// back (app/open-terminal-launch.ts). Only those it started are its own.

import { fieldsFor, PERMISSION_MODES } from '../../../shared/src/session-config';
import type { ConfirmationDetail } from '../../common/ipc/confirmations-api';
import { present } from '../../common/present';
import { quoted, visible } from '../manage/confirm-text';
import { createSquadLinks, type LaunchLink } from '../manage/squad-link';
import { checkedPrompt, launchOptions } from '../session-control';
import { CANCELLED, TURNED_OFF, refuse } from '../session-control-messages';
import type { Project } from '../session-control-types';
import { startingPrompt } from '../session-control-worktree';
import { clientIdOf } from './client-id';
import type { ClientRequests } from './client-requests';
import type { ClientView, ExternalSources } from './client-view';
import { LONGEST_WAIT_SECONDS } from './tool-list';

/** How many sessions of one app may run at once. */
export const MAX_RUNNING = 3;

const CLI = 'claude';
const CHANGED = 'The settings of the folder changed after the user was asked, so nothing was started. Ask again to show the user what they are now.';
const FULL = 'As many sessions as the user allows are already running in Axiboard. Try again when some have ended.';
const NOT_YOURS = 'You can only wait for the sessions you started, and stop them. There is none with this id.';
/** Said in a line of their own, or of no use to who reads the question. */
const TOLD_APART = new Set(['model', 'effort', 'permissionMode', 'dangerouslySkipPermissions', 'mcpEmulation']);

export interface StartArgs {
  project: string;
  prompt: string;
  name?: string;
  model?: string;
  effort?: string;
}

/** What would be started. */
interface Plan {
  project: Project;
  folder: string;
  options: Record<string, unknown>;
}

/** What of it the user was shown: it must still be so when it is started. The rest of a project's row (its star, its icon) may change. */
const asShown = ({ project: { id, name }, folder, options }: Plan): string => JSON.stringify([id, name, folder, options]);

const isOn = (value: unknown): boolean => value !== undefined && value !== null && value !== '' && value !== false;
const inWords = (value: unknown): string => (value === true ? 'yes' : visible(String(value)));

/** What the session may do without asking, in the words of the settings. */
function permissionsOf({ dangerouslySkipPermissions, permissionMode }: Record<string, unknown>): string {
  if (dangerouslySkipPermissions === true || permissionMode === 'bypassPermissions') return 'ALL SKIPPED: it runs every command and changes every file without asking';
  const { label, desc } = present(PERMISSION_MODES.find(({ value }) => value === permissionMode), 'permission mode');
  return `${label}: ${desc}`;
}

/** All of a session that is to be started, for the user to read before the yes. */
function detailsOf({ project, folder, options }: Plan, { name, prompt }: { name: string | undefined; prompt: string }): ConfirmationDetail[] {
  const others = fieldsFor(CLI).filter(({ key }) => !TOLD_APART.has(key) && isOn(options[key]));
  return [
    { label: 'Project', value: quoted(project.name) },
    { label: 'Folder', value: visible(folder) },
    ...(name === undefined ? [] : [{ label: 'Name', value: name }]),
    { label: 'Model', value: isOn(options.model) ? inWords(options.model) : 'Claude\'s default' },
    ...(isOn(options.effort) ? [{ label: 'Effort', value: inWords(options.effort) }] : []),
    { label: 'Permissions', value: permissionsOf(options) },
    ...others.map(({ key, label = key }) => ({ label, value: inWords(options[key]) })),
    { label: 'Prompt', value: visible(prompt) },
  ];
}

export class ClientSessions {
  private readonly sources: ExternalSources;
  private readonly requests: ClientRequests;
  private readonly links: ReturnType<typeof createSquadLinks>;

  constructor(sources: ExternalSources, requests: ClientRequests) {
    this.sources = sources;
    this.requests = requests;
    this.links = createSquadLinks({ db: sources.host.db, refuse });
  }

  /** Asks the user. `viewNow` is what the app may do when they answer, or the call's end. */
  async start(view: ClientView, args: StartArgs, viewNow: () => ClientView, signal?: AbortSignal) {
    const { client } = view;
    const prompt = checkedPrompt(args.prompt);
    const plan = this.planOf(view, args);
    this.links.chooseName(args.name, CLI, client.id);
    await this.room(view, plan);
    if (signal?.aborted) refuse(CANCELLED);
    const shown = asShown(plan);
    const id = this.requests.ask(client, { projectId: plan.project.id, tool: 'start_session', title: 'Start a Claude session', details: detailsOf(plan, { name: args.name, prompt }) }, () => (
      this.sources.core.inTurn(async () => {
        const now = viewNow();
        const planNow = this.planOf(now, args);
        if (asShown(planNow) !== shown) refuse(CHANGED);
        await this.room(now, planNow);
        return this.launch(now, planNow, { name: args.name, prompt });
      })
    ));
    return this.requests.stateOf(client.id, id, { seconds: LONGEST_WAIT_SECONDS, signal });
  }

  async stop(view: ClientView, { sessionId }: { sessionId: string }) {
    return this.sources.core.stop(this.own(view, sessionId));
  }

  async wait(view: ClientView, { sessionIds, until, timeoutSeconds }: { sessionIds: string[]; until: string; timeoutSeconds: number }, signal?: AbortSignal) {
    const ids = sessionIds.map(id => this.own(view, id));
    const result = await this.sources.core.live.waitFor(ids, { until, seconds: timeoutSeconds, ...(signal ? { signal } : {}) });
    return result ?? refuse(CANCELLED);
  }

  /** The current id of a session this app started, in a project it still sees. */
  private own({ client, scope, caller }: ClientView, givenId: string): string {
    const { core, host } = this.sources;
    const id = core.live.currentId(givenId);
    return host.db.getMeta(id)?.launchedBy === clientIdOf(client.id) && scope.mayName(caller.id, id) ? id : refuse(NOT_YOURS);
  }

  /** Where it would run and with what, or the call ends. */
  private planOf(view: ClientView, { project: given, model, effort }: StartArgs): Plan {
    const { host } = this.sources;
    const project = view.project(given);
    if (project.status === 'done') refuse('This project is closed: only the user can open it again.');
    if (!host.isCliEnabled(CLI)) refuse('Claude is turned off in Axiboard\'s settings.');
    const { target, error } = host.projects.resolveScheduleContext({ projectId: project.id, trackId: null });
    if (error) refuse(error);
    const settings = host.settingsFor(target.projectPath);
    if (!settings.agentSessions) refuse(TURNED_OFF);
    return { project, folder: target.projectPath, options: launchOptions(CLI, settings, { ...(model === undefined ? {} : { model }), ...(effort === undefined ? {} : { effort }) }) };
  }

  /** Whether one more may run now, or the call ends. */
  private async room({ client }: ClientView, { project, folder }: Plan): Promise<void> {
    const { core: { limits }, host } = this.sources;
    const own = clientIdOf(client.id);
    const running = host.liveStates().filter(({ sessionId, exited }) => !exited && host.db.getMeta(sessionId)?.launchedBy === own).length;
    if (running >= MAX_RUNNING) refuse(`${running} sessions you started are already running (limit ${MAX_RUNNING}). Wait for one to end, or stop it.`);
    const settings = host.settingsFor(folder);
    // Without how many: some may be in projects it does not see.
    if (limits.runningNow(settings.agentSessionsMaxRunning).refusal !== null) refuse(FULL);
    const refusal = await limits.quotaRefusal(CLI, project.id, settings);
    if (refusal) refuse(refusal);
  }

  private async launch({ client }: ClientView, { project, folder, options }: Plan, { name: wanted, prompt }: { name: string | undefined; prompt: string }) {
    const { core, host } = this.sources;
    const name = this.links.chooseName(wanted, CLI, client.id);
    // The sessions of an app are a squad of their own, whose lead is no session.
    const launch: LaunchLink = { launchedBy: clientIdOf(client.id), squadId: client.id, squadName: name };
    const launched = await host.launcher.launch({
      mode: 'new', projectPath: folder, projectId: project.id, trackId: null, runtime: CLI, initialPrompt: startingPrompt(prompt), options,
    }, { launch });
    if (launched.error) refuse(launched.error);
    return { sessionId: core.live.noteStarted(launched.sessionId), name, project: project.name, folder };
  }
}
