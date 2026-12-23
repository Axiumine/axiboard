// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The parts of read_axiboard about the app: the notifications, what the
// sessions and the tasks cost the computer, how much of the plans is used, the
// CLIs, and the scheduled tasks. Nothing here is changed by reading it.

import { CLAUDE_EFFORTS, fieldsFor } from '../../../shared/src/session-config';
import * as scheduleTime from '../../common/schedule-timing';
import type { Caller, SessionReads } from '../session-control-read';
import type { Project, Track } from '../session-control-types';
import type { ManageSources, PlanUsage, ProcessUsage, ScheduleInfo } from './manage-types';
import type { ScopeRules } from './read-scope';
import { isList, isObject } from '../../common/unknown-values';
import { narrowed } from '../../common/narrow';

export interface AppPartsDeps {
  app: ManageSources;
  projects: { listProjects(): Project[]; listTracks(projectId: string): Track[] };
  reads: SessionReads;
  scope: ScopeRules;
  /** A session in few words, as far as the caller may know it. */
  named: (caller: Caller, sessionId: string) => { sessionId: string; title?: string; project?: string };
}

const MAX_NOTIFICATIONS = 20;
const MAX_OWNERS = 15;
const CODEX_MAX_AGE_MS = 60 * 1000;
const MB = 1024 ** 2;
const GB = 1024 ** 3;

const cut = (text: string, max: number): string => (text.length > max ? `${text.slice(0, max)}…` : text);

// What the window's own handlers answer, checked for what is read of it here (manage-types.ts).
const isProcessUsage = (value: unknown): value is ProcessUsage => isObject(value) && isList(value.owners) && isObject(value.axiboard);
const isAccounts = (value: unknown): value is { accounts: { id: string; label: string }[]; current: string } => isObject(value) && isList(value.accounts) && typeof value.current === 'string';
const isPlanUsage = (value: unknown): value is PlanUsage | null | undefined => value === null || value === undefined || isObject(value);
const isHarnesses = (value: unknown): value is { id: string; enabled: boolean }[] => isList(value) && value.every(isObject);
const isModels = (value: unknown): value is { slug: string; efforts: string[]; visible: boolean }[] => isList(value) && value.every(isObject);

/** How much of each limit is used, or why that is not known. */
function usedOf(answer: PlanUsage | null | undefined) {
  if (answer?._rateLimited) return { problem: `It was asked too often. Try again in ${answer.retryAfterSeconds ?? 60} seconds.` };
  if (answer?._error) return { problem: answer.message ?? 'It could not be read.' };
  if (!answer?.limits?.length) return { problem: 'Nothing is known: the CLI is turned off, or not signed in.' };
  return { limits: answer.limits.map(({ label, percent, reset }) => ({ what: label, usedPercent: percent, ...(reset ? { resets: reset } : {}) })) };
}

export class AppParts {
  private readonly deps: AppPartsDeps;
  private codex: { at: number; answer: Promise<PlanUsage | null | undefined> } | null = null;

  constructor(deps: AppPartsDeps) {
    this.deps = deps;
  }

  notifications({ id: callerId }: Caller) {
    const { app, scope } = this.deps;
    const all = app.notifications().filter(({ kind }) => kind !== 'sent'); // what the user sent between their devices
    // The app's own say only that a session waits or finished, as list_sessions does; the others are what an agent wrote.
    const shown = all.filter(({ kind, sessionId }) => (kind === 'attention' || kind === 'finished' ? scope.mayName(callerId, sessionId) : scope.mayRead(callerId, sessionId)));
    const items = shown.slice(0, MAX_NOTIFICATIONS).map(({ title, body, kind, sessionId, session, project, lastAt }) => ({
      title, body: cut(body, 500), kind, sessionId, session, project, at: new Date(lastAt).toISOString(),
    }));
    return { items, notShown: all.length - items.length };
  }

  async resources(caller: Caller) {
    const { app, named, reads } = this.deps;
    const usage = narrowed(await app.ask('get-process-usage'), isProcessUsage, 'the usage of the processes');
    // Never a process's command line: a session's has its first prompt.
    const heaviest = usage.owners.slice(0, MAX_OWNERS).map(({ kind, id = '', label, projectPath, rssBytes, cpu }) => {
      const project = kind === 'task' && projectPath ? reads.projectHolding(projectPath)?.name : undefined;
      return {
        ...(kind === 'task' ? { task: label, ...(project ? { project } : {}) } : named(caller, id)),
        memoryMB: Math.round(rssBytes / MB),
        ...(typeof cpu === 'number' ? { cpuPercent: Math.round(cpu * 10) / 10 } : {}),
      };
    });
    return {
      computer: { memoryGB: Math.round(usage.totalMemBytes / GB), usedGB: Math.round(usage.usedMemBytes / GB) },
      axiboardMB: Math.round(usage.axiboard.rssBytes / MB),
      heaviest,
    };
  }

  async quota({ id }: Caller) {
    const { app } = this.deps;
    const { accounts, current } = narrowed(await app.ask('get-claude-accounts', id), isAccounts, 'the Claude accounts');
    // Always with the account's id: without one, the API is asked at every call.
    const [claude, codex] = await Promise.all([this.usage('get-usage', current), this.codexUsage()]);
    const label = accounts.length > 1 ? accounts.find(account => account.id === current)?.label : undefined;
    return { claude: { ...(label ? { account: label } : {}), ...usedOf(claude) }, codex: usedOf(codex) };
  }

  /** How much of a CLI's plan is used, as the window's handler of `channel` answers it. */
  private async usage(channel: string, ...args: unknown[]): Promise<PlanUsage | null | undefined> {
    return narrowed(await this.deps.app.ask(channel, ...args), isPlanUsage, 'the use of a plan');
  }

  /** Kept for a minute: nothing else keeps it, and several agents may ask. */
  private codexUsage(): Promise<PlanUsage | null | undefined> {
    if (!this.codex || this.deps.app.now() - this.codex.at >= CODEX_MAX_AGE_MS) {
      this.codex = { at: this.deps.app.now(), answer: this.usage('get-codex-usage') };
    }
    return this.codex.answer;
  }

  async clis() {
    const { app } = this.deps;
    const harnesses = narrowed(await app.ask('get-harnesses'), isHarnesses, 'the CLIs');
    const codexModels = narrowed(await app.ask('get-codex-models'), isModels, 'the models of Codex');
    const choices: Record<string, object> = {
      claude: { models: fieldsFor('claude').flatMap(({ key, suggestions = [] }) => (key === 'model' ? suggestions : [])), efforts: CLAUDE_EFFORTS.map(({ value }) => value).filter(Boolean) },
      codex: { models: codexModels.filter(({ visible }) => visible).map(({ slug, efforts }) => ({ model: slug, efforts })) },
    };
    return harnesses.map(({ id, enabled }) => ({ cli: id, on: enabled, ...(enabled ? choices[id] : {}) }));
  }

  schedules(caller: Caller) {
    const { app, reads, scope } = this.deps;
    const all = app.schedules();
    // One of a folder has no project of its own: it is in the one that holds the folder.
    const projectOf = ({ projectId, cwd }: ScheduleInfo): string | null => projectId ?? (cwd ? reads.projectHolding(cwd)?.id ?? null : null);
    const own = all.filter(schedule => scope.mayLookInto(caller.id, projectOf(schedule)));
    return { items: own.map(schedule => this.schedule(schedule)), inOtherProjects: all.length - own.length };
  }

  private schedule(schedule: ScheduleInfo) {
    const { id, name, cwd, paused, lastRunAt, cli, prompt, sessionConfig, sourceFile } = schedule;
    const next = paused ? null : scheduleTime.nextDueAt(schedule, this.deps.app.now());
    return {
      id, name, ...this.placeOf(schedule), ...(cwd ? { folder: cwd } : {}),
      runs: scheduleTime.describeTiming(schedule),
      ...(paused ? { paused } : {}),
      ...(next ? { next: new Date(next).toISOString() } : {}),
      ...(lastRunAt ? { lastRun: lastRunAt } : {}),
      ...(cli ? { cli } : {}),
      prompt: cut(prompt, 300),
      // Not which: they may hold commands and secrets.
      ...(Object.keys(sessionConfig).length ? { ownOptions: true } : {}),
      ...(sourceFile ? { fromFile: sourceFile } : {}),
    };
  }

  private placeOf({ projectId, trackId }: ScheduleInfo): { project?: string; track?: string } {
    const { projects } = this.deps;
    const project = projects.listProjects().find(row => row.id === projectId);
    if (!project) return {};
    const track = projects.listTracks(project.id).find(row => row.id === trackId);
    return { project: project.name, ...(track ? { track: track.name } : {}) };
  }
}
