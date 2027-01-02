// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The agent profiles as the app changes them. Every change is told to the windows with 'agent-profiles-changed'.
// What a window or a phone sends is checked here; a refusal is thrown, with the words the user reads.

import { permissionsOn, agentEffortFits, readAgentDraft, type AgentDraft, type AgentProfile, type AgentProfileRow, type AgentRevision, type AgentStatus } from '../../../shared/src/agent-profile';
import { AGENT_TEMPLATES, type AgentTemplate } from '../../../shared/src/agent-templates';
import type { AgentDefaults, AgentDefaultScope } from '../../common/ipc/agents-api';
import { fieldsOf } from '../../common/unknown-values';
import { profileRows, sessionRows, type OpenSession, type SessionPage } from './figures';
import type { CatalogAgent } from '../../../shared/src/agent-catalog';
import type { AgentCatalog } from './catalog';
import { copyOfProfile, freeSlug, losesPermissions, newProfile, profileOfCatalog, templateOf, type CliPick, type NewProfile } from './new-profile';
import type { AgentKnowledgeHub } from './knowledge';
import { AgentSquads } from './squads/service';
import type { SquadStore } from './squads/store';
import type { AgentStore } from './store';
import type { AgentTrials } from './trials/service';

export const CHANGED = 'agent-profiles-changed';
const NO_AGENT = 'There is no such agent.';

export interface AgentProfilesDeps extends CliPick {
  store: AgentStore;
  catalog: AgentCatalog;
  squads: SquadStore;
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
  #isQuiet = false;
  readonly squads: AgentSquads;

  constructor(deps: AgentProfilesDeps) {
    this.#deps = deps;
    this.squads = new AgentSquads({ store: deps.squads, agents: this, emit: (channel) => deps.emit(channel), defaultCli: () => deps.defaultCli() });
  }

  get store(): AgentStore {
    return this.#deps.store;
  }

  /** The ready agents that come with the app. */
  get catalog(): AgentCatalog {
    return this.#deps.catalog;
  }

  /** Something of an agent changed, or of all with null. */
  changed(profileId: string | null): void {
    if (!this.#isQuiet) this.#deps.emit(CHANGED, profileId);
  }

  /** Many changes, all of them written or none, told once. */
  atOnce<T>(run: () => T): T {
    this.#isQuiet = true;
    try {
      return this.store.atOnce(run);
    } finally {
      this.#isQuiet = false;
      this.changed(null);
    }
  }

  rows(): AgentProfileRow[] {
    const isGone = ({ catalogId }: AgentProfileRow): boolean => catalogId !== null && !this.catalog.has(catalogId);
    return profileRows(this.store, this.#deps.openSessions()).map((row) => (isGone(row) ? { ...row, catalogGone: true } : row));
  }

  create(input: unknown): AgentProfile {
    const { templateId, ...given } = fieldsOf(input);
    const draft = readAgentDraft(given);
    const profile = newProfile(draft, templateOf(templateId), this.#deps, this.fresh());
    this.#check(profile, draft);
    this.store.insert(profile, profile.origin);
    return this.#tell(profile);
  }

  /**
   * The profile of an agent of the catalog: the one there is, or one made now with its skills. The app ships both, and
   * test/agent-catalog-files.test.js holds them to what was read: they come approved. It is not used by being made.
   */
  adopt(catalogId: string): AgentProfile {
    const known = this.store.ofCatalog(catalogId);
    if (known) return known;
    const agent = this.catalog.agent(catalogId);
    const profile = profileOfCatalog(agent, this.#deps, this.fresh());
    this.store.atOnce(() => {
      this.store.insert(profile, 'catalog');
      this.store.keepTextsFrom(profile.id, catalogId);
      this.#giveSkills(agent, profile.id);
    });
    return this.#tell(profile);
  }

  /** It answered a question or judged some work: a use as a session of its own is. */
  noteUse(id: string): void {
    this.store.links.noteUse(id, this.#deps.now());
    this.changed(id);
  }

  /** Whether it is still the one that was read: neither deleted since, nor started again as new, which gives it another beginning. */
  isSame({ id, createdAt }: Pick<AgentProfile, 'id' | 'createdAt'>): boolean {
    return this.store.get(id)?.createdAt === createdAt;
  }

  /** One a session wrote (update_agent): made only after the user's yes to its whole text, which approves it. */
  createBySession(draft: AgentDraft, toolGroups: AgentProfile['toolGroups']): AgentProfile {
    const profile: AgentProfile = { ...newProfile(draft, null, this.#deps, this.fresh()), origin: 'session', toolGroups };
    this.store.insert(profile, 'session');
    return this.#tell(profile);
  }

  /**
   * The instructions make a new revision only when they change. A change of CLI leaves the old one's model and effort,
   * and the bypass given for it: the change says it again, or the new CLI has none.
   */
  update(id: string, change: unknown, by: 'user' | 'session' | 'import' = 'user'): AgentProfile {
    const before = this.#existing(id);
    const draft = readAgentDraft(change);
    const cli = draft.cli ?? before.cli;
    const left = cli !== before.cli && { model: '', effort: '', permissions: permissionsOn(before, cli) };
    const after: AgentProfile = { ...before, ...left, ...draft, updatedAt: this.#deps.now() };
    this.#check(after, draft);
    if (after.name !== before.name) after.slug = freeSlug(after.name, this.#others(id));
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
    const copy = copyOfProfile(this.#existing(id), this.fresh());
    this.store.atOnce(() => {
      this.store.insert(copy, 'user');
      this.store.keepTextsFrom(copy.id, this.store.textsFrom(id));
    });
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

  /**
   * As new, on the user's word: one of the catalog is as the catalog has it, one of the user's keeps its instructions,
   * skills, actions, trials and settings. The id stays, and with it its tasks and its places in the projects. Its past
   * sessions, which it reads as a memory, are no longer its own, and neither is what is still on its way from before.
   */
  reset(id: string): AgentProfile {
    const before = this.#existing(id);
    if (this.#deps.openSessions().some(({ sessionId }) => this.store.links.linkOf(sessionId)?.profileId === id)) throw new Error('It has a session open. Close it, then reset the agent.');
    if (this.trials.overview(id).busyWith === id) throw new Error('Its trials are running. Stop them, then reset the agent.');
    const { catalogId } = before;
    const [retired, now] = [this.#deps.newId(), this.#deps.now()];
    this.store.atOnce(() => {
      this.store.forget(id, retired);
      if (catalogId !== null && this.catalog.has(catalogId)) this.#startOver(before, this.catalog.agent(catalogId), now);
      else this.store.save({ ...this.#existing(id), createdAt: now, updatedAt: now });
    });
    this.store.links.startedAgain(id, retired, now);
    return this.#tell(this.#existing(id));
  }

  /** What one of the catalog is as the catalog gives it; null when it is not of the catalog. */
  asShipped({ id, catalogId }: AgentProfile): AgentProfile | null {
    if (catalogId === null || !this.catalog.has(catalogId)) return null;
    return profileOfCatalog(this.catalog.agent(catalogId), this.#deps, { id, now: this.#deps.now(), ...this.#others(id) });
  }

  /** One of the catalog with its words, skills and settings of the start. What it remembers, its sessions, its actions and its other skills stay. */
  restoreDefault(id: string): AgentProfile {
    const before = this.#existing(id);
    const shipped = this.asShipped(before);
    if (!shipped) throw new Error('Only an agent of the catalog has something to go back to.');
    const { status, sortOrder, revision, firstUsedAt, createdAt } = before;
    const after = { ...shipped, status, sortOrder, revision, firstUsedAt, createdAt };
    this.store.atOnce(() => {
      if (after.instructions === before.instructions) this.store.save(after);
      else this.#revise(after, 'catalog');
      this.store.keepTextsFrom(id, after.catalogId);
      for (const name of this.catalog.agent(String(after.catalogId)).skills) this.giveSkill(id, name);
    });
    return this.#tell(after);
  }

  /** The words and the settings of a file in the place of its own. Unless they are the catalog's, it waits for the user's yes. */
  takeFile(id: string, draft: AgentDraft, isShipped: boolean): AgentProfile {
    const before = this.#existing(id);
    const after = this.update(id, draft, 'import');
    const isSaid = after.name === before.name && after.role === before.role && after.instructions === before.instructions;
    const approved = !losesPermissions(before, draft) && (isShipped || (before.approved && isSaid));
    if (approved !== after.approved) this.store.save({ ...after, approved });
    return { ...after, approved };
  }

  /** A skill of the catalog, approved as the catalog is. */
  giveSkill(id: string, name: string): void {
    const { words, source } = this.catalog.skill(name);
    this.knowledge.skillBook.restore(id, words, source);
  }

  /** The CLI an agent gets when none is chosen for it. */
  defaultCli(): AgentProfile['cli'] {
    return this.#deps.defaultCli();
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

  /** The revision goes on counting, as a session of before says the one it had; an archived one stays archived. */
  #startOver({ id, sortOrder, revision, status }: AgentProfile, agent: CatalogAgent, now: string): void {
    this.store.startOver({ ...profileOfCatalog(agent, this.#deps, { id, now, ...this.#others(id) }), sortOrder, status, revision: revision + 1 }, 'catalog');
    this.store.keepTextsFrom(id, agent.id);
    this.#giveSkills(agent, id);
  }

  #giveSkills({ skills }: CatalogAgent, id: string): void {
    for (const { words, source } of skills.map((name) => this.catalog.skill(name))) this.knowledge.skillBook.install(id, words, source);
  }

  #existing(id: string): AgentProfile {
    const profile = this.store.get(id);
    if (!profile) throw new Error(NO_AGENT);
    return profile;
  }

  /** What a profile that is made now starts from. */
  fresh(): NewProfile {
    return { id: this.#deps.newId(), now: this.#deps.now(), ...this.#others(null) };
  }

  /** What there is beside this one, whose names it cannot have. */
  #others(id: string | null): Pick<NewProfile, 'others' | 'squadIds'> {
    return { others: this.store.list().filter((profile) => profile.id !== id), squadIds: this.squads.store.ids() };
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
