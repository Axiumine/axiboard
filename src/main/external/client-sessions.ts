// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sessions an app outside Axiboard starts, waits for and stops. Each one
// starts only after the user has read the whole of it and said yes, with the
// permissions of the project's folder. It never gets Axiboard's own tools
// (app/session-tools-server.ts), and its dangerous commands are always held
// back (app/open-terminal-launch.ts). Only those it started are its own.

import { agentNamed } from '../agents/agent-tools';
import { askedStart, CHANGED, detailsOf, sealOf, titleOf, type AskedStart } from '../manage/asked-start';
import { createSquadLinks, type LaunchLink } from '../manage/squad-link';
import { CANCELLED, TURNED_OFF, refuse } from '../session-control-messages';
import { startingPrompt } from '../session-control-worktree';
import { checkedPrompt } from '../session-starts';
import { agentStart, type AgentStart } from './agent-start';
import { clientIdOf } from './client-id';
import type { ClientRequests } from './client-requests';
import type { ClientView, ExternalSources } from './client-view';
import { startableAgents } from './offered-agents';
import { LONGEST_WAIT_SECONDS } from './tool-list';

/** How many sessions of one app may run at once. */
export const MAX_RUNNING = 3;

const CLI = 'claude';
const FULL = 'As many sessions as the user allows are already running in Axiboard. Try again when some have ended.';
const NOT_YOURS = 'You can only wait for the sessions you started, and stop them. There is none with this id.';

export interface StartArgs {
  project: string;
  prompt: string;
  name?: string;
  model?: string;
  effort?: string;
  /** The slug of an agent that may be called (list_agents). */
  agent?: string;
}

/** Where it would run and with what; `agent`: what a session of one is shown and started with. */
type Plan = AskedStart & { agent?: AgentStart };

const sealed = (plan: Plan): string => plan.agent?.seal ?? sealOf(plan);
const detailsFor = (plan: Plan, prompt: string, name: string | undefined) => plan.agent?.details(prompt, name) ?? detailsOf(plan, prompt, name);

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
    this.links.chooseName(args.name, plan.cli, client.id);
    await this.room(view, plan);
    if (signal?.aborted) refuse(CANCELLED);
    const shown = sealed(plan);
    const id = this.requests.ask(client, { projectId: plan.project.id, tool: 'start_session', title: titleOf(plan), details: detailsFor(plan, prompt, args.name) }, () =>
      this.sources.core.inTurn(async () => {
        const now = viewNow();
        const planNow = this.planOf(now, args);
        if (sealed(planNow) !== shown) refuse(CHANGED);
        await this.room(now, planNow);
        return this.launch(now, planNow, { name: args.name, prompt });
      }),
    );
    return this.requests.stateOf(client.id, id, { seconds: LONGEST_WAIT_SECONDS, signal });
  }

  async stop(view: ClientView, { sessionId }: { sessionId: string }) {
    return this.sources.core.stop(this.own(view, sessionId));
  }

  async wait(view: ClientView, { sessionIds, until, timeoutSeconds }: { sessionIds: string[]; until: string; timeoutSeconds: number }, signal?: AbortSignal) {
    const ids = sessionIds.map((id) => this.own(view, id));
    const result = await this.sources.core.live.waitFor(ids, { until, seconds: timeoutSeconds, ...(signal ? { signal } : {}) });
    return result ?? refuse(CANCELLED);
  }

  /** The current id of a session this app started, in a project it still sees. */
  private own({ client, scope, caller }: ClientView, givenId: string): string {
    const { core, host } = this.sources;
    const id = core.live.currentId(givenId);
    return host.db.getMeta(id)?.launchedBy === clientIdOf(client.id) && scope.mayName(caller.id, id) ? id : refuse(NOT_YOURS);
  }

  /** Where it would run and with what, or the call ends. An agent runs on its CLI. */
  private planOf(view: ClientView, { project, model, effort, agent }: StartArgs): Plan {
    const profile = agent === undefined ? null : agentNamed(startableAgents(), agent);
    const plan = askedStart(this.sources.host, {
      project: view.project(project),
      model,
      effort,
      choose: (settings) => (settings.agentSessions ? { cli: profile?.cli ?? CLI, settings } : refuse(TURNED_OFF)),
    });
    if (!profile) return plan;
    const started = agentStart(plan, profile, { model, effort }, clientIdOf(view.client.id));
    return { ...started.shown, agent: started };
  }

  /** Whether one more may run now, or the call ends. */
  private async room({ client }: ClientView, { project, folder, cli }: Plan): Promise<void> {
    const {
      core: { limits },
      host,
    } = this.sources;
    const own = clientIdOf(client.id);
    const running = host.liveStates().filter(({ sessionId, exited }) => !exited && host.db.getMeta(sessionId)?.launchedBy === own).length;
    if (running >= MAX_RUNNING) refuse(`${running} sessions you started are already running (limit ${MAX_RUNNING}). Wait for one to end, or stop it.`);
    const settings = host.settingsFor(folder);
    // Without how many: some may be in projects it does not see.
    if (limits.runningNow(settings.agentSessionsMaxRunning).refusal !== null) refuse(FULL);
    const refusal = await limits.quotaRefusal(cli, project.id, settings);
    if (refusal) refuse(refusal);
  }

  private async launch({ client }: ClientView, { project, folder, cli, options, agent }: Plan, { name: wanted, prompt }: { name: string | undefined; prompt: string }) {
    const { core, host } = this.sources;
    const name = this.links.chooseName(wanted, cli, client.id);
    // The sessions of an app are a squad of their own, whose lead is no session.
    const launch: LaunchLink = { launchedBy: clientIdOf(client.id), squadId: client.id, squadName: name };
    const launched = await host.launcher.launch(
      {
        mode: 'new',
        projectPath: folder,
        projectId: project.id,
        trackId: null,
        runtime: cli,
        initialPrompt: startingPrompt(prompt),
        options: agent?.options ?? options,
      },
      { launch },
    );
    if (launched.error) refuse(launched.error);
    return { sessionId: core.live.noteStarted(launched.sessionId), name, project: project.name, folder };
  }
}
