// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The trials of the agents as the user changes them and starts them. A run starts only when asked, one at a time, and
// can be stopped. What a window sends is checked here; a refusal is thrown, with the words the user reads.

import type { AgentProfile } from '../../../../shared/src/agent-profile';
import { AGENT_INSTRUCTIONS_MAX } from '../../../../shared/src/agent-profile';
import { calibrationScore, readTrialCase, TRIAL_CASES_MAX, trialScore, type InstructionProposal, type TrialCase, type TrialCaseDraft, type TrialExpectation, type TrialOverview, type TrialPlan, type TrialRun, type VersionResults } from '../../../../shared/src/agent-trials';
import type { TrialDraftRequest } from '../../../common/ipc/agents-trials-api';
import { messageOf } from '../../../common/unknown-values';
import { effectiveCheck } from '../../factory/folder-detect';
import type { AgentProfiles } from '../service';
import { runCalibration } from './calibration';
import { versionResults } from './results';
import { runTrials, type RunDeps, type RunJob } from './runner';
import { samplesOf } from './samples';
import type { CalibrationHead, TrialRunHead } from './store';
import { commitAt } from './worktree';

export interface TrialsDeps extends Omit<RunDeps, 'agent' | 'memory' | 'changed'> {
  db: Parameters<typeof versionResults>[0];
  agents: Pick<AgentProfiles, 'store' | 'update' | 'restore' | 'changed' | 'knowledge'>;
  /** The project's own folder and its attached ones. */
  foldersOf: (projectId: string) => string[];
  isCliEnabled: (cli: string) => boolean;
  /** A run ended: told in the notification centre, which opens `target` of the Agents tab. */
  notify: (title: string, body: string, target: string) => void;
  now: () => string;
  newId: () => string;
}

interface Going {
  profileId: string;
  abort: AbortController;
}

export class AgentTrials {
  readonly #deps: TrialsDeps;
  /** One at a time on this computer. */
  #going: Going | null = null;

  constructor(deps: TrialsDeps) {
    this.#deps = deps;
  }

  overview(profileId: string): TrialOverview {
    const { store } = this.#deps;
    return { cases: store.cases(profileId), proposal: store.proposal(profileId), run: store.latestRun(profileId), calibration: store.latestCalibration(profileId), busyWith: this.#going?.profileId ?? null };
  }

  folders(projectId: string): string[] {
    return this.#deps.foldersOf(projectId);
  }

  results(profileId: string): VersionResults[] {
    return versionResults(this.#deps.db, profileId);
  }

  async save(profileId: string, input: unknown): Promise<void> {
    this.#agent(profileId);
    const draft = readTrialCase(input);
    const { store, git, now, newId } = this.#deps;
    this.#ownFolder(draft.projectId, draft.folder);
    const commit = await commitAt(git, draft.folder, draft.commit);
    // Looked up once git has answered: two saves at once must not pass the limit, nor one bring back a case just removed.
    this.#agent(profileId);
    const before = this.#replaced(profileId, draft.id);
    store.saveCase({ ...draft, commit, id: before?.id ?? newId(), profileId, createdAt: before?.createdAt ?? now() });
    this.#deps.agents.changed(profileId);
  }

  /** The case a save changes; null for a new one, while there is room for it. */
  #replaced(profileId: string, id: string | undefined): TrialCase | null {
    const { store } = this.#deps;
    if (!id) {
      if (store.cases(profileId).length >= TRIAL_CASES_MAX) throw new Error(`An agent has at most ${TRIAL_CASES_MAX} cases: every run costs two sessions for each.`);
      return null;
    }
    const before = store.caseOf(id);
    if (before?.profileId !== profileId) throw new Error('There is no such case.');
    return before;
  }

  remove(caseId: string): void {
    const one = this.#deps.store.caseOf(caseId);
    if (!one) return;
    this.#deps.store.removeCase(caseId);
    this.#deps.agents.changed(one.profileId);
  }

  /** A case filled in from work that was turned down: it starts where that work started. */
  async draft({ projectId, folder, head, base, title }: TrialDraftRequest): Promise<TrialCaseDraft> {
    this.#ownFolder(projectId, folder);
    const { git } = this.#deps;
    const tip = await commitAt(git, folder, head);
    const commit = base ? await git(['merge-base', tip, await commitAt(git, folder, `origin/${base}`)], folder) : await commitAt(git, folder, `${tip}^`);
    const check = effectiveCheck('', folder).command;
    const expectations: TrialExpectation[] = check ? [{ kind: 'command', command: check, minutes: 10 }] : [{ kind: 'review', criteria: `The work does what was asked: ${title}`, reviewerId: '' }];
    return { name: title.slice(0, 80), request: title, projectId, folder, commit, expectations };
  }

  /** A change of the instructions that waits: the user's (Try it first) or a session's. */
  propose(profileId: string, instructions: unknown, from: Pick<InstructionProposal, 'by' | 'sourceSessionId'> = { by: 'user', sourceSessionId: null }): void {
    const agent = this.#agent(profileId);
    if (typeof instructions !== 'string' || instructions.length > AGENT_INSTRUCTIONS_MAX) throw new Error('This is not a text of instructions.');
    if (instructions === agent.instructions) throw new Error('These are the instructions in use already.');
    this.#deps.store.saveProposal({ profileId, instructions, ...from, at: this.#deps.now() });
    this.#deps.agents.changed(profileId);
  }

  decideProposal(profileId: string, accept: boolean): void {
    const proposal = this.#deps.store.proposal(profileId);
    if (!proposal) throw new Error('No change of the instructions waits.');
    if (accept) this.#deps.agents.update(profileId, { instructions: proposal.instructions });
    this.#deps.store.removeProposal(profileId);
    this.#deps.agents.changed(profileId);
  }

  plan(profileId: string): TrialPlan {
    const { agent, cases, head } = this.#prepare(profileId);
    const expected = cases.flatMap((one) => one.expectations);
    return {
      cli: agent.cli,
      model: agent.model,
      sessions: cases.length * 2,
      questions: expected.filter((one) => one.kind === 'review').length * 2,
      judges: [...new Set(expected.flatMap((one) => (one.kind === 'review' ? [this.#judgeCli(agent, one.reviewerId)] : [])))],
      commands: [...new Set(expected.flatMap((one) => (one.kind === 'command' ? [one.command] : [])))],
      labels: head.labels,
    };
  }

  start(profileId: string): void {
    const job = this.#prepare(profileId);
    const { store } = this.#deps;
    this.#begin(profileId, async (signal) => {
      store.saveRun('trials', job.head);
      const end = await this.#ending(job.head, signal, () => runTrials(this.#runDeps(), job, signal));
      // Nothing is kept of an agent that was deleted meanwhile.
      if (!this.#exists(profileId)) return;
      store.saveRun('trials', end);
      const score = trialScore({ results: store.resultsOf(end.id), cases: end.cases });
      if (end.state === 'done') this.#deps.notify(`${job.agent.name}: ${score}`, `The trials compared ${end.labels[0]} with ${end.labels[1]}. Adopt or discard the change.`, `${profileId}/trials`);
    });
  }

  stop(): void {
    this.#going?.abort.abort();
  }

  /** Adopt keeps the newer version of the two, discard the older one. */
  decide(profileId: string, adopt: boolean): void {
    const run = this.#undecided(profileId);
    if (run.against === 'proposal') this.decideProposal(profileId, adopt);
    else if (!adopt) this.#restorePrevious(profileId);
    const head: TrialRunHead & { results?: unknown } = { ...run, decided: adopt ? 'adopted' : 'discarded' };
    delete head.results;
    this.#deps.store.saveRun('trials', head);
    this.#deps.agents.changed(profileId);
  }

  /** The latest run, while it waits for a yes or a no on instructions that are still the ones it compared. */
  #undecided(profileId: string): TrialRun {
    const run = this.#deps.store.latestRun(profileId);
    if (run?.state !== 'done' || run.decided) throw new Error('No result waits for a decision.');
    const isOtherText = this.#agent(profileId).revision !== run.revision;
    const isOtherProposal = run.against === 'proposal' && this.#deps.store.proposal(profileId)?.at !== run.proposalAt;
    if (isOtherText || isOtherProposal) throw new Error('The instructions changed since this run: run the trials again.');
    return run;
  }

  async calibrationPlan(profileId: string, projectId: string, folder: string): Promise<{ cli: string; model: string; questions: number }> {
    const { cli, model } = this.#startable(profileId);
    this.#ownFolder(projectId, folder);
    const samples = await samplesOf(this.#deps.git, folder);
    return { cli, model, questions: samples.length * 2 };
  }

  async calibrate(profileId: string, projectId: string, folder: string): Promise<void> {
    this.#startable(profileId);
    this.#ownFolder(projectId, folder);
    const { store, git, now, newId } = this.#deps;
    const samples = await samplesOf(git, folder);
    // The agent may have changed or gone, and the folder been detached, while git answered.
    const reviewer = this.#startable(profileId);
    this.#ownFolder(projectId, folder);
    const head: CalibrationHead = { id: newId(), profileId, state: 'running', projectId, folder, done: 0, total: samples.length * 2, error: '', startedAt: now() };
    this.#begin(profileId, async (signal) => {
      store.saveRun('calibration', head);
      const end = await this.#ending(head, signal, () => runCalibration(this.#runDeps(), { head, reviewer, samples }, signal));
      // Nothing is kept either of a project that was deleted: its head went with it (agents/schema.ts).
      if (!this.#exists(profileId) || !this.#deps.foldersOf(projectId).length) return;
      store.saveRun('calibration', end);
      const score = calibrationScore(store.rowsOf(end.id));
      if (end.state === 'done') this.#deps.notify(`${reviewer.name}: ${score.found} of ${score.planted} planted errors found`, `${score.alarms} false alarms on ${score.clean} clean diffs.`, `${profileId}/trials`);
    });
  }

  #runDeps(): RunDeps {
    const { agents } = this.#deps;
    return { ...this.#deps, agent: (id) => agents.store.get(id), memory: (profileId, projectId) => agents.knowledge.memory(profileId, projectId), changed: (id) => agents.changed(id) };
  }

  /** The head of a run that stopped, whatever stopped it. */
  async #ending<T extends TrialRunHead | CalibrationHead>(head: T, signal: AbortSignal, run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (err) {
      return signal.aborted ? { ...head, state: 'cancelled' } : { ...head, state: 'failed', error: messageOf(err).slice(0, 600) };
    }
  }

  #begin(profileId: string, job: (signal: AbortSignal) => Promise<void>): void {
    if (this.#going) throw new Error('A run is going on already. Stop it, or wait for it to end.');
    const abort = new AbortController();
    this.#going = { profileId, abort };
    const { agents, machine } = this.#deps;
    void job(abort.signal)
      .catch((error: unknown) => machine.log.error('[agents] a trial run failed', error))
      .finally(() => {
        this.#going = null;
        // Nothing to tell of an agent that was deleted meanwhile.
        agents.changed(profileId);
      });
    agents.changed(profileId);
  }

  #prepare(profileId: string): RunJob {
    const agent = this.#startable(profileId);
    const { store, newId, now } = this.#deps;
    const cases: TrialCase[] = store.cases(profileId);
    if (!cases.length) throw new Error('Write a case first.');
    for (const one of cases) this.#ownFolder(one.projectId, one.folder);
    // A reviewer a case names is started too: it must be as usable as the agent on trial.
    for (const expected of cases.flatMap((one) => one.expectations)) {
      if (expected.kind === 'review' && expected.reviewerId) this.#startable(expected.reviewerId);
    }
    const { against, proposalAt, labels, instructions } = this.#versionsOf(agent);
    const head: TrialRunHead = {
      ...{ id: newId(), profileId, state: 'running', against, revision: agent.revision, proposalAt },
      ...{ labels, cases: cases.length, done: 0, total: cases.length * 2, error: '', startedAt: now(), decided: '' },
    };
    return { head, agent, cases, instructions };
  }

  /** The two versions of the instructions a run compares: with the proposal that waits, else with the one before. */
  #versionsOf({ id, revision, instructions: today }: AgentProfile): Pick<TrialRunHead, 'against' | 'proposalAt' | 'labels'> & Pick<RunJob, 'instructions'> {
    const proposal = this.#deps.store.proposal(id);
    if (proposal) return { against: 'proposal', proposalAt: proposal.at, labels: [`version ${revision}`, 'the proposal'], instructions: { before: today, after: proposal.instructions } };
    const previous = this.#deps.agents.store.revisions(id).find((one) => one.revision < revision);
    if (!previous) throw new Error('There is one version only: change the instructions, or use Try it first.');
    return { against: 'previous', proposalAt: '', labels: [`version ${previous.revision}`, `version ${revision}`], instructions: { before: previous.instructions, after: today } };
  }

  #judgeCli(agent: AgentProfile, reviewerId: string): AgentProfile['cli'] {
    return reviewerId ? this.#startable(reviewerId).cli : agent.cli;
  }

  #restorePrevious(profileId: string): void {
    const { revision } = this.#agent(profileId);
    const previous = this.#deps.agents.store.revisions(profileId).find((one) => one.revision < revision);
    if (previous) this.#deps.agents.restore(profileId, previous.revision);
  }

  #exists(profileId: string): boolean {
    return this.#deps.agents.store.get(profileId) !== null;
  }

  #agent(profileId: string): AgentProfile {
    const agent = this.#deps.agents.store.get(profileId);
    if (!agent) throw new Error('There is no such agent.');
    return agent;
  }

  #startable(profileId: string): AgentProfile {
    const agent = this.#agent(profileId);
    if (agent.status === 'archived') throw new Error('This agent is archived.');
    if (!agent.approved) throw new Error('Approve this agent before its first session.');
    if (!this.#deps.isCliEnabled(agent.cli)) throw new Error('The CLI of this agent is turned off in Settings › CLIs & sessions.');
    return agent;
  }

  #ownFolder(projectId: string, folder: string): void {
    if (!this.#deps.foldersOf(projectId).includes(folder)) throw new Error('This folder is not one of the project’s.');
  }
}
