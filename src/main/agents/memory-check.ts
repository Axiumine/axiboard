// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Whether what the memories cite is still there. An entry whose file, script or symbol is gone is marked stale: it is
// not given to sessions as a fact until the user looks at it. Only an entry of a project or of a repository is looked
// at (one that holds everywhere has no folders to look in). The files are looked at as a session starts, within a time
// limit; the symbols are asked to the code graph, which takes longer, and count from then on.

import type { AgentMemory } from '../../../shared/src/agent-knowledge';
import type { AgentMemoryBook } from './agent-memory';
import { diskFs, goneOf, goneText, referenceKey, referenceOf, referencesIn, scriptNames, unique, type Reference, type RefFs } from './references';

/** How long a start may spend looking; the entries left are looked at the next time. */
export const FILE_CHECK_MS = 150;
/** How long the symbols of a check may take. */
export const SYMBOL_CHECK_MS = 8000;

export interface MemoryCheckDeps {
  memories: Pick<AgentMemoryBook, 'list' | 'get' | 'setStale' | 'ignoredOf' | 'setIgnored'>;
  foldersOf(projectId: string): readonly string[];
  repositoryFolders(key: string): string[];
  /** Whether the code graphs of a project have a symbol; null when that cannot be told. */
  hasSymbol(projectId: string, name: string): Promise<boolean | null>;
  projectsOfRepository(key: string): string[];
  log: { error(...args: unknown[]): void };
  nowMs(): number;
  fs?: RefFs;
}

const SYMBOL = 'symbol ';

export class MemoryChecks {
  readonly #deps: MemoryCheckDeps;

  constructor(deps: MemoryCheckDeps) {
    this.#deps = deps;
  }

  /** Looks at the files of the entries a session would get. Never fails a start. */
  files(profileId: string, projectId: string | null): void {
    const until = this.#deps.nowMs() + FILE_CHECK_MS;
    try {
      for (const entry of this.#checkable(profileId, projectId)) {
        if (this.#deps.nowMs() >= until) return;
        const reason = this.#goneFiles(entry);
        // A symbol that was not found stays so until the graph says otherwise.
        if (reason || !entry.staleReason.startsWith(SYMBOL)) this.#mark(entry, reason);
      }
    } catch (err) {
      this.#deps.log.error(`[agents] the memory of ${profileId} could not be checked`, err);
    }
  }

  /** Looks at the files and then at the symbols; how many entries changed. */
  async all(profileId: string, projectId: string | null = null): Promise<number> {
    const until = this.#deps.nowMs() + SYMBOL_CHECK_MS;
    let changed = 0;
    for (const entry of this.#checkable(profileId, projectId)) {
      const reason = await this.#reasonOf(entry, until);
      // null: it could not be told, and the entry stays as it is.
      if (reason !== null) changed += Number(this.#mark(entry, reason));
    }
    return changed;
  }

  /** The user's "Verify": looks again at one entry; with `keep`, what is still missing is passed over from now on. */
  async verify(id: string, keep: boolean): Promise<string> {
    const entry = this.#deps.memories.get(id);
    if (keep) {
      const missing = [...this.#missingFiles(entry), ...(await this.#missingSymbols(entry, this.#deps.nowMs() + SYMBOL_CHECK_MS)).missing];
      this.#deps.memories.setIgnored(id, [...new Set([...this.#deps.memories.ignoredOf(id), ...missing.map(referenceKey)])]);
      this.#deps.memories.setStale(id, '');
      return '';
    }
    const reason = (await this.#reasonOf(entry, this.#deps.nowMs() + SYMBOL_CHECK_MS)) ?? entry.staleReason;
    this.#deps.memories.setStale(id, reason);
    return reason;
  }

  /** The entries in use of a project or of a repository; with a project, only what its sessions get. */
  #checkable(profileId: string, projectId: string | null): AgentMemory[] {
    const scoped = this.#deps.memories.list(profileId).filter((entry) => entry.state === 'active' && (entry.projectId !== null || entry.repository !== null));
    if (projectId === null) return scoped;
    return scoped.filter((entry) => entry.projectId === projectId || (entry.repository !== null && this.#deps.projectsOfRepository(entry.repository).includes(projectId)));
  }

  #mark(entry: AgentMemory, reason: string): boolean {
    if (reason === entry.staleReason) return false;
    this.#deps.memories.setStale(entry.id, reason);
    return true;
  }

  #cited(entry: AgentMemory): { references: Reference[]; evidence: Set<string> } {
    const given = entry.evidence.flatMap((one) => referenceOf(one) ?? []);
    const ignored = new Set(this.#deps.memories.ignoredOf(entry.id));
    const references = unique([...given, ...referencesIn(entry.text)]).filter((one) => !ignored.has(referenceKey(one)));
    return { references, evidence: new Set(given.map(referenceKey)) };
  }

  #foldersFor({ projectId, repository }: AgentMemory): readonly string[] {
    if (projectId !== null) return this.#deps.foldersOf(projectId);
    return repository === null ? [] : this.#deps.repositoryFolders(repository);
  }

  #missingFiles(entry: AgentMemory): Reference[] {
    const { references, evidence } = this.#cited(entry);
    const folders = this.#foldersFor(entry);
    const fs = this.#deps.fs ?? diskFs;
    return goneOf(references, { evidence, place: { folders }, scripts: () => scriptNames(folders, fs) }, fs);
  }

  #goneFiles(entry: AgentMemory): string {
    const [first] = this.#missingFiles(entry);
    return first ? goneText(first) : '';
  }

  /** The symbols no graph has, and whether every one could be told. */
  async #missingSymbols(entry: AgentMemory, until: number): Promise<{ missing: Reference[]; isTold: boolean }> {
    const projectId = entry.projectId ?? (entry.repository === null ? undefined : this.#deps.projectsOfRepository(entry.repository)[0]);
    const symbols = this.#cited(entry).references.filter((one) => one.kind === 'symbol');
    const missing: Reference[] = [];
    let isTold = true;
    for (const symbol of symbols) {
      const found = projectId === undefined ? null : await this.#ask(projectId, symbol.value.slice(symbol.value.lastIndexOf('.') + 1), until);
      if (found === false) missing.push(symbol);
      isTold &&= found !== null;
    }
    return { missing, isTold };
  }

  /** The graph's answer, or null when it does not come within the time left. */
  async #ask(projectId: string, name: string, until: number): Promise<boolean | null> {
    const left = until - this.#deps.nowMs();
    if (left <= 0) return null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<null>((resolve) => {
      timer = setTimeout(resolve, left, null);
    });
    try {
      return await Promise.race([this.#deps.hasSymbol(projectId, name), late]);
    } finally {
      clearTimeout(timer);
    }
  }

  /** Why the entry is stale, '' when it is not, null when that cannot be told now. */
  async #reasonOf(entry: AgentMemory, until: number): Promise<string | null> {
    const files = this.#goneFiles(entry);
    if (files) return files;
    const { missing, isTold } = await this.#missingSymbols(entry, until);
    if (missing[0]) return goneText(missing[0]);
    return isTold || !entry.staleReason.startsWith(SYMBOL) ? '' : null;
  }
}
