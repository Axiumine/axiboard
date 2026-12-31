// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Takes an agent out of the app and brings one in. An export writes the files the user was shown, in a folder of its
// own, and an import makes what was shown: an agent that is not approved, with no permissions, its skills off and its
// memories as proposals.

import fs from 'node:fs';
import path from 'node:path';
import type { AgentExportPreview, AgentImportableSubagent, AgentImportPreview } from '../../common/ipc/agents-package-api';
import { Refusal } from '../session-control-messages';
import { buildPackage, folderName } from './agent-package';
import type { KnownFolder } from './agent-package-mask';
import { parsePackage } from './agent-package-parse';
import { previewOf, type ImportPlan, type Runners } from './agent-package-plan';
import { readPackageFolder } from './agent-package-read';
import { listSubagents, readSubagent, readSubagentText } from './agent-package-subagent';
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

export class AgentPackages {
  readonly #deps: PackageDeps;
  readonly #plans = new Map<string, ImportPlan>();
  /** The subagents the lists showed: only these are read by their path. */
  readonly #listed = new Set<string>();

  constructor(deps: PackageDeps) {
    this.#deps = deps;
  }

  preview(id: string, includeMemory: boolean): AgentExportPreview {
    const { agents } = this.#deps;
    const profile = agents.store.get(id);
    if (!profile) throw new Refusal('There is no such agent.');
    const { actions, skillBook, memories } = agents.knowledge;
    return buildPackage({ profile, includeMemory, actions: actions.list(id), skills: skillBook.list(id), memory: memories.list(id), folders: this.#deps.knownFolders() });
  }

  /** The preview the user was shown, made again: the files are written only when they are still those. */
  shown(id: string, includeMemory: boolean, seen: string): AgentExportPreview {
    const preview = this.preview(id, includeMemory);
    if (preview.hash !== seen) throw new Refusal('The agent changed since this preview. Look at it again.');
    return preview;
  }

  /** Writes the previewed files in a new folder of `parent`, and says which. Nothing is written over. */
  save(parent: string, preview: AgentExportPreview): string {
    const dir = makeFolder(parent, folderName(preview));
    for (const { path: name, text } of preview.files) {
      const file = path.join(dir, ...name.split('/'));
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, text, { flag: 'wx' });
    }
    return dir;
  }

  subagents(projectId: string): AgentImportableSubagent[] {
    const found = listSubagents(this.#deps.foldersOf(projectId));
    for (const one of found) this.#listed.add(one.path);
    return found;
  }

  /** What the user chose in the system's dialog. */
  readChosen(kind: 'folder' | 'file', chosen: string): AgentImportPreview {
    return this.#shown(kind === 'folder' ? parsePackage(readPackageFolder(chosen), this.#deps) : readSubagent(chosen, this.#deps));
  }

  /** A subagent file that is not on this computer. */
  readText(name: string, text: string): AgentImportPreview {
    return this.#shown(readSubagentText(name, text, this.#deps));
  }

  readListed(file: string): AgentImportPreview {
    if (!this.#listed.has(file)) throw new Refusal('This subagent cannot be read any more. Open the list again.');
    return this.#shown(readSubagent(file, this.#deps));
  }

  import(token: string): { id: string } {
    const plan = this.#plans.get(token);
    if (!plan) throw new Refusal('Choose the agent again: what was shown is not kept any more.');
    this.#plans.delete(token);
    const { agents } = this.#deps;
    const profile = newProfile(plan.draft, null, this.#deps, { id: this.#deps.newId(), now: this.#deps.now(), others: agents.store.list() });
    agents.store.insert({ ...profile, origin: 'import', approved: false }, 'import');
    this.#know(profile.id, plan);
    agents.changed(profile.id);
    return { id: profile.id };
  }

  #know(profileId: string, { actions, skills, memory }: ImportPlan): void {
    const { knowledge } = this.#deps.agents;
    for (const action of actions) knowledge.actions.save(profileId, action);
    for (const words of skills) knowledge.skillBook.importOne(profileId, words, SOURCE);
    for (const entry of memory) knowledge.memories.offer(profileId, entry);
  }

  #shown(plan: ImportPlan): AgentImportPreview {
    const token = this.#deps.newId();
    this.#plans.set(token, plan);
    const oldest = this.#plans.keys().next().value;
    if (this.#plans.size > KEPT_PLANS && oldest !== undefined) this.#plans.delete(oldest);
    return previewOf(plan, token);
  }
}
