// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Takes an agent out of the app and brings one in. An export writes the files the user was shown, in a folder of its
// own, and an import makes what was shown: an agent that is not approved, with no permissions, its skills off and its
// memories as proposals; or, from a complete export and on the user's word, the agent as it was (agent-package-back.ts).

import fs from 'node:fs';
import path from 'node:path';
import type { AgentProfile } from '../../../shared/src/agent-profile';
import type { AgentExportPreview, AgentExportScope, AgentImportableSubagent, AgentImportPreview } from '../../common/ipc/agents-package-api';
import { Refusal } from '../session-control-messages';
import { buildPackage, folderName } from './agent-package';
import { bringBack, placeOf, type Places } from './agent-package-back';
import type { KnownFolder } from './agent-package-mask';
import { parsePackage } from './agent-package-parse';
import { previewOf, type ImportPlan, type Runners } from './agent-package-plan';
import { readPackageFolder } from './agent-package-read';
import { listSubagents, readSubagent, readSubagentText } from './agent-package-subagent';
import { buildWholePackage, type KnownProject } from './agent-package-whole';
import type { WholeAgent } from './agent-package-whole-parse';
import { newProfile } from './new-profile';
import type { AgentProfiles } from './service';

/** The previews that can still be imported: the latest ones. */
const KEPT_PLANS = 5;
const SOURCE = 'an imported agent';

export interface PackageDeps extends Runners {
  agents: AgentProfiles;
  /** The home folder and those of every project: none of them leaves the computer. */
  knownFolders(): KnownFolder[];
  /** A project's own folder and its attached ones; none when there is no such project. */
  foldersOf(projectId: string): readonly string[];
  projects(): { id: string; name: string }[];
  now(): string;
  newId(): string;
}

/** A folder of `parent` that does not exist yet, made now. */
function makeFolder(parent: string, name: string): string {
  for (let number = 1; ; number += 1) {
    const dir = path.join(parent, number === 1 ? name : `${name}-${number}`);
    try {
      fs.mkdirSync(dir);
      return dir;
    } catch (err) {
      if (!(err instanceof Error && 'code' in err && err.code === 'EEXIST')) throw err;
    }
  }
}

/** What a complete export says the agent may not do: less than a new one may, so it holds before the user's yes too. */
function limitsOf({ whole }: ImportPlan): Partial<Pick<AgentProfile, 'permissions' | 'toolGroups' | 'callable' | 'proposes'>> {
  if (!whole) return {};
  const { permissions, toolGroups, callable, proposes } = whole.settings;
  return { permissions, toolGroups, callable, proposes };
}

export class AgentPackages {
  readonly #deps: PackageDeps;
  readonly #plans = new Map<string, ImportPlan>();
  /** The subagents the lists showed: only these are read by their path. */
  readonly #listed = new Set<string>();

  constructor(deps: PackageDeps) {
    this.#deps = deps;
  }

  preview(id: string, scope: AgentExportScope): AgentExportPreview {
    const { agents } = this.#deps;
    const profile = agents.store.get(id);
    if (!profile) throw new Refusal('There is no such agent.');
    const { actions, skillBook, memories } = agents.knowledge;
    const skills = skillBook.stored(id);
    const textsFrom = agents.store.textsFrom(id);
    const revisions = agents.store.revisions(id);
    const names = skills.map(({ name }) => name);
    const shipped = new Set([...agents.catalog.texts(textsFrom, names), ...revisions.filter(({ by }) => by === 'catalog').map(({ instructions }) => instructions)]);
    const input = { profile, actions: actions.list(id), skills, memory: memories.list(id), textsFrom, notice: agents.catalog.notice(textsFrom), shipped };
    if (scope !== 'all') return buildPackage({ ...input, includeMemory: scope, folders: this.#deps.knownFolders() });
    return buildWholePackage({ ...input, revisions, projectOf: (projectId) => this.#knownProject(projectId), ignoredOf: (memoryId) => memories.ignoredOf(memoryId) });
  }

  #knownProject(projectId: string): KnownProject | null {
    const project = this.#deps.projects().find((one) => one.id === projectId);
    return project ? { name: project.name, repositories: this.#deps.agents.knowledge.repositories.keysOf(projectId) } : null;
  }

  /** The preview the user was shown, made again: the files are written only when they are still those. */
  shown(id: string, scope: AgentExportScope, seen: string): AgentExportPreview {
    const preview = this.preview(id, scope);
    if (preview.hash !== seen) throw new Refusal('The agent changed since this preview. Look at it again.');
    return preview;
  }

  /** Writes the previewed files in a new folder of `parent`, and says which. Nothing is written over. */
  save(parent: string, preview: AgentExportPreview): string {
    const dir = makeFolder(parent, folderName(preview));
    try {
      for (const { path: name, text } of preview.files) {
        const file = path.join(dir, ...name.split('/'));
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, text, { flag: 'wx' });
      }
    } catch (error) {
      // Half an agent would be read as a whole one: the folder, made here a moment ago, goes.
      fs.rmSync(dir, { recursive: true, force: true });
      throw error;
    }
    return dir;
  }

  subagents(projectId: string): AgentImportableSubagent[] {
    const found = listSubagents(this.#deps.foldersOf(projectId));
    for (const one of found) this.#listed.add(one.path);
    return found;
  }

  #packageIn(folder: string): ImportPlan {
    const { catalog } = this.#deps.agents;
    return parsePackage(readPackageFolder(folder), this.#deps, (agentId, skills) => catalog.texts(agentId, skills));
  }

  /** What the user chose in the system's dialog. */
  readChosen(kind: 'folder' | 'file', chosen: string): AgentImportPreview {
    return this.#shown(kind === 'folder' ? this.#packageIn(chosen) : readSubagent(chosen, this.#deps));
  }

  /** A subagent file that is not on this computer. */
  readText(name: string, text: string): AgentImportPreview {
    return this.#shown(readSubagentText(name, text, this.#deps));
  }

  readListed(file: string): AgentImportPreview {
    if (!this.#listed.has(file)) throw new Refusal('This subagent cannot be read any more. Open the list again.');
    return this.#shown(readSubagent(file, this.#deps));
  }

  /** With `asItWas`, the agent of a complete export comes back in the state it had: that is the user's yes to all of it. */
  import(token: string, asItWas = false): { id: string } {
    const plan = this.#plans.get(token);
    if (!plan) throw new Refusal('Choose the agent again: what was shown is not kept any more.');
    if (asItWas && !plan.whole) throw new Refusal('This folder does not have all of the agent: it cannot come back as it was.');
    this.#plans.delete(token);
    const { agents } = this.#deps;
    const fresh = newProfile(plan.draft, null, this.#deps, { id: this.#deps.newId(), now: this.#deps.now(), others: agents.store.list() });
    agents.store.atOnce(() => {
      if (asItWas && plan.whole) bringBack(agents, { plan, whole: plan.whole, fresh, places: this.#places() });
      else {
        agents.store.insert({ ...fresh, ...limitsOf(plan), origin: 'import', approved: false }, 'import');
        this.#know(fresh.id, plan);
      }
      agents.store.keepTextsFrom(fresh.id, plan.textsFrom);
    });
    agents.changed(fresh.id);
    return { id: fresh.id };
  }

  #places(): Places {
    return { projects: this.#deps.projects(), repositories: this.#deps.agents.knowledge.repositories.all() };
  }

  #know(profileId: string, { actions, skills, memory }: ImportPlan): void {
    const { knowledge } = this.#deps.agents;
    for (const action of actions) knowledge.actions.save(profileId, action);
    for (const words of skills) knowledge.skillBook.importOne(profileId, words, SOURCE);
    const places = this.#places();
    for (const { text, kind, project = null, repository = null } of memory) knowledge.memories.offer(profileId, { text, kind, ...placeOf({ project, repository }, places) });
  }

  /** What of a complete export this computer has not got. */
  #missing({ actions }: ImportPlan, { memory, shortcuts, settings }: WholeAgent): string[] {
    const { knowledge, store } = this.#deps.agents;
    const places = this.#places();
    const away = memory.filter((entry) => !placeOf(entry, places).isHere).map((entry) => entry.project?.name || placeOf(entry, places).repository);
    const twins = store.list().flatMap(({ name, catalogId }) => (catalogId !== null && catalogId === settings.catalogId ? [name] : []));
    const taken = shortcuts.flatMap((shortcut, index) => (knowledge.actions.isFree(shortcut) ? [] : [String(actions[index]?.name)]));
    return [
      ...(away.length ? [`Memories of a project or a repository that is not here: ${away.length} (${[...new Set(away)].join(', ')}). They are kept, and used once their repository is here or you give them a place.`] : []),
      ...(taken.length ? [`Actions whose shortcut is taken here, and come without it: ${taken.join(', ')}.`] : []),
      ...twins.map((name) => `${name} is here already, made of the same agent of the catalog: you will have both.`),
    ];
  }

  #shown(plan: ImportPlan): AgentImportPreview {
    if (plan.whole) plan.notes.push(...this.#missing(plan, plan.whole));
    const token = this.#deps.newId();
    this.#plans.set(token, plan);
    const oldest = this.#plans.keys().next().value;
    if (this.#plans.size > KEPT_PLANS && oldest !== undefined) this.#plans.delete(oldest);
    return previewOf(plan, token);
  }
}
