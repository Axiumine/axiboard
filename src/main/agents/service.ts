// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The agent profiles as the app changes them. Every change is told to the windows with 'agent-profiles-changed'.
// What a window or a phone sends is checked here; a refusal is thrown, with the words the user reads.

import { permissionsOn, agentEffortFits, readAgentDraft, slugOf, type AgentDraft, type AgentProfile, type AgentProfileRow, type AgentRevision, type AgentStatus } from '../../../shared/src/agent-profile';
import { AGENT_TEMPLATES, type AgentTemplate } from '../../../shared/src/agent-templates';
import type { AgentDefaults, AgentDefaultScope } from '../../common/ipc/agents-api';
import { fieldsOf } from '../../common/unknown-values';
import { profileRows, sessionRows, type OpenSession, type SessionPage } from './figures';
import { copyOfProfile, newProfile, templateOf, type CliPick, type NewProfile } from './new-profile';
import type { AgentKnowledgeHub } from './knowledge';
import type { AgentStore } from './store';
import type { AgentTrials } from './trials/service';

export const CHANGED = 'agent-profiles-changed';
const NO_AGENT = 'There is no such agent.';

export interface AgentProfilesDeps extends CliPick {
  store: AgentStore;
  isClaudeAccount(id: string): boolean;
  openSessions(): readonly OpenSession[];
  /** A session's name; '' when it has none. */
  titleOf(sessionId: string): string;
  projectExists(projectId: string): boolean;
  /** The project of a track, or null when there is no such track. */
  projectOfTrack(trackId: string): string | null;
  emit(channel: string, ...args: unknown[]): void;
  /** Scheduled tasks were paused. */
  schedulesChanged(): void;
  now(): string;
  newId(): string;
}

export class AgentProfiles {
  readonly #deps: AgentProfilesDeps;
  /** What they remember and know: set by app/agents-wiring.ts, which makes both. */
  knowledge!: AgentKnowledgeHub;
  /** Their trials and the changes of instructions that wait: set by app/agent-trials-wiring.ts. */
  trials!: AgentTrials;

  constructor(deps: AgentProfilesDeps) {
    this.#deps = deps;
  }

  get store(): AgentStore {
    return this.#deps.store;
  }

  /** Something of an agent changed, or of all with null. */
  changed(profileId: string | null): void {
    this.#deps.emit(CHANGED, profileId);
  }

  rows(): AgentProfileRow[] {
    return profileRows(this.store, this.#deps.openSessions());
  }

  create(input: unknown): AgentProfile {
    const { templateId, ...given } = fieldsOf(input);
    const draft = readAgentDraft(given);
    const profile = newProfile(draft, templateOf(templateId), this.#deps, this.#fresh());
    this.#check(profile, draft);
    this.store.insert(profile, profile.origin);
    return this.#tell(profile);
  }

  /** One a session wrote (update_agent): made only after the user's yes to its whole text, which approves it. */
  createBySession(draft: AgentDraft, toolGroups: AgentProfile['toolGroups']): AgentProfile {
    const profile: AgentProfile = { ...newProfile(draft, null, this.#deps, this.#fresh()), origin: 'session', toolGroups };
    this.store.insert(profile, 'session');
    return this.#tell(profile);
  }

  /**
   * The instructions make a new revision only when they change. A change of CLI leaves the old one's model and effort,
   * and the bypass given for it: the change says it again, or the new CLI has none.
   */
  update(id: string, change: unknown, by: 'user' | 'session' = 'user'): AgentProfile {
    const before = this.#existing(id);
    const draft = readAgentDraft(change);
    const cli = draft.cli ?? before.cli;
    const left = cli !== before.cli && { model: '', effort: '', permissions: permissionsOn(before, cli) };
    const after: AgentProfile = { ...before, ...left, ...draft, updatedAt: this.#deps.now() };
    this.#check(after, draft);
    if (after.name !== before.name) after.slug = slugOf(after.name, this.#otherSlugs(id));
    if (after.instructions === before.instructions) this.store.save(after);
    else this.#revise(after, by);
    return this.#tell(after);
  }

  approve(id: string): AgentProfile {
    const profile = { ...this.#existing(id), approved: true, updatedAt: this.#deps.now() };
    this.store.save(profile);
    return this.#tell(profile);
  }

  duplicate(id: string): AgentProfile {
    const copy = copyOfProfile(this.#existing(id), this.#fresh());
    this.store.insert(copy, 'user');
    return this.#tell(copy);
  }

  setStatus(id: string, status: AgentStatus): AgentProfile {
    const profile = { ...this.#existing(id), status, updatedAt: this.#deps.now() };
    this.store.save(profile);
    return this.#tell(profile);
  }

  /** Puts it at `toIndex` among those of its status; the others keep their places. */
  move(id: string, toIndex: number): void {
    const { status } = this.#existing(id);
    const all = this.store.list();
    const group = all.filter((profile) => profile.status === status).map((profile) => profile.id);
    const moved = group.filter((other) => other !== id);
    moved.splice(toIndex, 0, id);
    let next = 0;
    this.store.setOrder(all.map((profile) => (profile.status === status ? String(moved[next++]) : profile.id)));
    this.changed(id);
  }

  /** How many scheduled tasks were paused. */
  remove(id: string): number {
    this.#existing(id);
    const paused = this.store.delete(id);
    if (paused > 0) this.#deps.schedulesChanged();
    this.changed(id);
    return paused;
  }

  revisions(id: string): AgentRevision[] {
    return this.store.revisions(id);
  }

  /** The instructions of an earlier revision, as a new one. */
  restore(id: string, revision: number): AgentProfile {
    const before = this.#existing(id);
    const old = this.store.revisions(id).find((one) => one.revision === revision);
    if (!old) throw new Error('There is no such revision.');
    if (old.instructions === before.instructions) return before;
    const after = { ...before, instructions: old.instructions, updatedAt: this.#deps.now() };
    this.#revise(after);
    return this.#tell(after);
  }

  sessions(id: string, offset: number): SessionPage {
    return sessionRows(this.store, id, offset, { open: this.#deps.openSessions(), titleOf: (sessionId) => this.#deps.titleOf(sessionId) });
  }

  templates(): AgentTemplate[] {
    return [...AGENT_TEMPLATES];
  }

  defaults(projectId: string): AgentDefaults {
    return this.store.defaults.of(projectId);
  }

  setDefault(scope: AgentDefaultScope, scopeId: string, profileId: string | null): void {
    const projectId = this.#projectOf(scope, scopeId);
    if (profileId !== null && this.#existing(profileId).status !== 'active') throw new Error('This agent is archived.');
    this.store.defaults.set({ scope, scopeId, projectId }, profileId);
    this.changed(profileId);
  }

  /** The project a default agent is set in. */
  #projectOf(scope: AgentDefaultScope, scopeId: string): string {
    if (scope === 'project') {
      if (!this.#deps.projectExists(scopeId)) throw new Error('There is no such project.');
      return scopeId;
    }
    const projectId = this.#deps.projectOfTrack(scopeId);
    if (projectId === null) throw new Error('There is no such track.');
    return projectId;
  }

  #existing(id: string): AgentProfile {
    const profile = this.store.get(id);
    if (!profile) throw new Error(NO_AGENT);
    return profile;
  }

  #fresh(): NewProfile {
    return { id: this.#deps.newId(), now: this.#deps.now(), others: this.store.list() };
  }

  #otherSlugs(id: string): string[] {
    return this.store
      .list()
      .filter((profile) => profile.id !== id)
      .map((profile) => profile.slug);
  }

  /** What one field alone cannot say: the effort is of the CLI, and the account is one the computer has. */
  #check(profile: AgentProfile, draft: AgentDraft): void {
    if (!agentEffortFits(profile.cli, profile.effort)) throw new Error('Invalid effort');
    // Only one that is being chosen: a folder forgotten since must not stop another change.
    if (draft.claudeConfigDir && !this.#deps.isClaudeAccount(draft.claudeConfigDir)) throw new Error('This Claude folder is not known. Add it first.');
  }

  #revise(profile: AgentProfile, by = 'user'): void {
    profile.revision += 1;
    this.store.save(profile, by);
  }

  #tell(profile: AgentProfile): AgentProfile {
    this.changed(profile.id);
    return profile;
  }
}
