// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the agents remember and know (agents.knowledge): their memory, their skills and their actions, what a launch
// reads of them (AgentKnowledge) and what their sessions propose. Every change is told to the windows; the first
// proposal that waits for the user, and a skill file changed by hand, to the notification centre.

import type { AgentMemory, AgentSkill } from '../../../shared/src/agent-knowledge';
import { AGENT_PROPOSALS_MAX } from '../../../shared/src/agent-knowledge';
import type { AgentProfile } from '../../../shared/src/agent-profile';
import type { NotificationCenterLike } from '../notification-center-types';
import { Refusal } from '../session-control-messages';
import { AgentActionBook, type ActionDeps } from './agent-actions';
import type { AgentKnowledge } from './agent-launch-types';
import { AgentMemoryBook, type MemoryProposal } from './agent-memory';
import { AgentSkillBook } from './agent-skills';
import { SkillImports, type ImportDeps } from './import-skills';
import { materialize, sweepSkillFolders } from './materialize';
import type { LearningDeps } from './learnings';
import { MemoryChecks } from './memory-check';
import type { MemoryMoveDeps } from './memory-move';
import { recentLines } from './recent-work';
import type { ReportDeps } from './reference-report';
import { Repositories } from './repository-key';
import { skillsWithFacts } from './skill-facts';
import type { AgentStore } from './store';

export interface KnowledgeDeps extends ImportDeps, Omit<ActionDeps, 'newId'> {
  projectIds(): string[];
  /** A session's name; '' when it has none. */
  titleOf(sessionId: string): string;
  /** Whether the code graphs of a project have a symbol; null when that cannot be told. */
  hasSymbol(projectId: string, name: string): Promise<boolean | null>;
  store: AgentStore;
  /** Where the folders of the skills are made. */
  skillsRoot: string;
  projectExists(projectId: string): boolean;
  changed(profileId: string): void;
  notify: NotificationCenterLike['send'];
  log: { error(...args: unknown[]): void };
  now(): string;
  newId(): string;
}

export class AgentKnowledgeHub implements AgentKnowledge {
  readonly memories: AgentMemoryBook;
  readonly skillBook: AgentSkillBook;
  readonly actions: AgentActionBook;
  readonly imports: SkillImports;
  readonly repositories: Repositories;
  readonly checks: MemoryChecks;
  readonly #deps: KnowledgeDeps;

  constructor(deps: KnowledgeDeps) {
    this.#deps = deps;
    this.repositories = new Repositories(deps);
    this.memories = new AgentMemoryBook({ ...deps, repositories: this.repositories });
    this.checks = new MemoryChecks({
      memories: this.memories,
      foldersOf: (projectId) => deps.foldersOf(projectId),
      repositoryFolders: (key) => this.repositories.foldersOfKey(key),
      projectsOfRepository: (key) => this.repositories.all().find((one) => one.key === key)?.projectIds ?? [],
      hasSymbol: (projectId, name) => deps.hasSymbol(projectId, name),
      log: deps.log,
      nowMs: () => Date.now(),
    });
    this.skillBook = new AgentSkillBook(deps);
    this.actions = new AgentActionBook(deps);
    this.imports = new SkillImports(deps);
    try {
      sweepSkillFolders(deps.skillsRoot, new Set(deps.store.list().map((profile) => profile.id)));
    } catch (err) {
      deps.log.error('[agents] the folders of deleted agents could not be removed', err);
    }
  }

  memory(profileId: string, projectId: string | null): readonly AgentMemory[] {
    if (projectId !== null) this.#checkMemory(profileId, projectId);
    return this.memories.inUse(profileId, projectId);
  }

  recent(profileId: string, projectId: string | null, sessionId: string): readonly string[] {
    if (projectId === null) return [];
    try {
      return recentLines(this.#deps, profileId, projectId, sessionId);
    } catch (err) {
      this.#deps.log.error(`[agents] the recent work of ${profileId} could not be read`, err);
      return [];
    }
  }

  /** Its skills with how often they were used and the steps that are no longer valid. */
  skillList(profileId: string): AgentSkill[] {
    const facts = { db: this.#deps.db, foldersOf: (projectId: string) => this.#deps.foldersOf(projectId), nowMs: () => Date.now() };
    return skillsWithFacts(facts, this.profile(profileId), this.skillBook.list(profileId));
  }

  get moves(): MemoryMoveDeps {
    return { memories: this.memories, foldersOf: (projectId) => this.#deps.foldersOf(projectId), projectIds: () => this.#deps.projectIds(), repositoryFolders: (key) => this.repositories.foldersOfKey(key) };
  }

  get learning(): LearningDeps {
    return { db: this.#deps.db, memories: this.memories, waiting: (profileId) => this.#waiting(profileId), nowMs: () => Date.now() };
  }

  get report(): ReportDeps {
    return { db: this.#deps.db, foldersOf: (projectId) => this.#deps.foldersOf(projectId), repositoryKeys: (projectId) => this.repositories.keysOf(projectId) };
  }

  /** The files are looked at before the session gets the entries; the symbols take longer and count from then on. */
  #checkMemory(profileId: string, projectId: string): void {
    this.checks.files(profileId, projectId);
    void this.checks.all(profileId, projectId).then(
      (changed) => {
        if (changed) this.changed(profileId);
      },
      (err: unknown) => this.#deps.log.error(`[agents] the memory of ${profileId} could not be checked`, err),
    );
  }

  skills(profileId: string): readonly AgentSkill[] {
    return this.skillBook.inUse(profileId);
  }

  skillFolder({ id, slug }: { id: string; slug: string }): string | null {
    const skills = this.skillBook.written(id);
    if (skills.length === 0) return null;
    try {
      const { dir, isChanged } = materialize(this.#deps.skillsRoot, { id, slug }, skills);
      if (isChanged) this.#warnChanged(id);
      return dir;
    } catch (err) {
      // A session still starts: it has no skill of the agent, and the log says why.
      this.#deps.log.error(`[agents] the skills of ${id} could not be written`, err);
      return null;
    }
  }

  /** The agent, or a refusal. */
  profile(profileId: string): AgentProfile {
    const profile = this.#deps.store.get(profileId);
    if (!profile) throw new Refusal('There is no such agent.');
    return profile;
  }

  /** Something of an agent's knowledge changed. */
  changed(profileId: string): void {
    this.#deps.changed(profileId);
  }

  /**
   * One proposal of a session, made by `make`; null when it adds nothing. It is refused when the agent takes none or
   * too many wait, and the user is told of the first that waits.
   */
  propose<T>({ profileId, sessionId }: Pick<MemoryProposal, 'profileId' | 'sessionId'>, tab: 'memory' | 'skills', make: () => T | null): T | null {
    const profile = this.profile(profileId);
    if (!profile.proposes) throw new Refusal('This agent takes no proposals from its sessions.');
    const waiting = this.#waiting(profileId);
    if (waiting >= AGENT_PROPOSALS_MAX) throw new Refusal(`${AGENT_PROPOSALS_MAX} proposals of this agent wait for the user. Propose no more until they have answered.`);
    const made = make();
    if (made === null) return null;
    this.changed(profileId);
    if (waiting === 0) this.#tell(sessionId, `${profile.name}: something to review`, `A session proposes a change to its ${tab}. Nothing is used until you accept it.`, `${profileId}/${tab}`);
    return made;
  }

  #waiting(profileId: string): number {
    return this.#deps.store.knowledgeCounts().get(profileId)?.proposals ?? 0;
  }

  #warnChanged(profileId: string): void {
    const { name } = this.profile(profileId);
    this.#deps.log.error(`[agents] a file of the skills of ${profileId} was changed by hand: written again`);
    this.#tell('', `${name}: a skill file was changed`, 'A file in its skills folder was not the approved text. Axiboard wrote the approved skills again.', `${profileId}/skills`);
  }

  /** Never fails what it tells of. */
  #tell(sessionId: string, title: string, body: string, agent: string): void {
    try {
      // What the user chose about notifications of agents holds; what was changed by hand is told anyway.
      this.#deps.notify(sessionId, { kind: 'agent', title, body, agent }, { always: sessionId === '' });
    } catch (err) {
      this.#deps.log.error('[agents] the notification could not be made', err);
    }
  }
}
