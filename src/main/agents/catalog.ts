// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The catalog of ready agents that comes with the app, read from its files (templates/agent-catalog, checked by
// test/agent-catalog-files.test.js). It is only read: an agent of it is used through the profile the service makes of it
// (service.ts, adopt).

import fs from 'node:fs';
import path from 'node:path';
import type { AgentCatalogList, CatalogAgent, CatalogAgentRow, CatalogSkill } from '../../../shared/src/agent-catalog';
import { asset } from '../app-paths';
import { readFrontmatter } from '../claude-local-commands';
import { Refusal } from '../session-control-messages';
import type { SkillWords } from './agent-skills';
import { shownFiles, type SkillText } from './skill-files';

/** catalog.json. The texts are beside it: agents/<id>.md and skills/<name>/. */
interface CatalogFile {
  upstream: { repository: string; commit: string; license: string };
  areas: AgentCatalogList['areas'];
  skills: { name: string; source: string; license: string }[];
  /** `from`: the file of the upstream repository, or null for one written for Axiboard. */
  agents: (CatalogAgentRow & { from: string | null })[];
}

/** A skill with its texts, as an agent is given it. */
export interface CatalogSkillTexts extends CatalogSkill {
  words: SkillWords & { files: readonly SkillText[] };
}

const NOTHING: CatalogFile = { upstream: { repository: '', commit: '', license: '' }, areas: [], skills: [], agents: [] };
const OWN_LICENSE = 'GPL-3.0-only';

const catalogFolder = (): string => asset('templates', 'agent-catalog');

/**
 * The files under `dir` but its SKILL.md and the hidden ones, which no skill may have. Folder by folder: app.asar does
 * not list what is inside at once.
 */
function filesUnder(dir: string, under = ''): SkillText[] {
  return fs.readdirSync(path.join(dir, under), { withFileTypes: true }).flatMap((entry) => {
    if (entry.name.startsWith('.')) return [];
    const at = under ? `${under}/${entry.name}` : entry.name;
    if (entry.isDirectory()) return filesUnder(dir, at);
    return at === 'SKILL.md' ? [] : [{ path: at, text: fs.readFileSync(path.join(dir, at), 'utf8') }];
  });
}

const rowOf = ({ id, name, role, area, icon, color, skills }: CatalogAgentRow): CatalogAgentRow => ({ id, name, role, area, icon, color, skills });

const wordsIn = (text: string): string[] => text.toLowerCase().split(/\s+/).filter(Boolean);

export class AgentCatalog {
  readonly #folder: string;
  #read: CatalogFile | null = null;
  readonly #skills = new Map<string, CatalogSkillTexts>();

  constructor(folder: string = catalogFolder()) {
    this.#folder = folder;
  }

  /** Every agent, in the order of the areas and, in one, of the file. */
  list(): AgentCatalogList {
    const { areas, agents } = this.#file();
    return { areas, agents: agents.map(rowOf) };
  }

  has(id: string): boolean {
    return this.#file().agents.some((agent) => agent.id === id);
  }

  agent(id: string): CatalogAgent {
    const { agents, upstream } = this.#file();
    const found = agents.find((agent) => agent.id === id);
    if (!found) throw new Refusal('There is no such agent in the catalog.');
    const instructions = fs.readFileSync(path.join(this.#folder, 'agents', `${id}.md`), 'utf8').trim();
    const { from } = found;
    return {
      ...rowOf(found),
      instructions,
      skillDetails: found.skills.map((name) => this.#shown(name)),
      source: from === null ? '' : `${upstream.repository}/blob/${upstream.commit}/${from}`,
      license: from === null ? OWN_LICENSE : upstream.license,
    };
  }

  /**
   * What the licence of its texts asks to go with a copy of them; '' for an agent written for Axiboard. One that only
   * another version of the app has is taken to be of the repository, as most are.
   */
  notice(id: string | null): string {
    const file = path.join(this.#folder, 'NOTICE.txt');
    const isOurs = this.#file().agents.some((agent) => agent.id === id && agent.from === null);
    return id === null || isOurs || !fs.existsSync(file) ? '' : fs.readFileSync(file, 'utf8');
  }

  /** A skill of the catalog with its texts. */
  skill(name: string): CatalogSkillTexts {
    const kept = this.#skills.get(name);
    if (kept) return kept;
    const found = this.#file().skills.find((skill) => skill.name === name);
    if (!found) throw new Refusal('There is no such skill in the catalog.');
    const dir = path.join(this.#folder, 'skills', name);
    const { data, body } = readFrontmatter(fs.readFileSync(path.join(dir, 'SKILL.md'), 'utf8'));
    const files = filesUnder(dir);
    const words = { name, description: String(data.description), body: body.trim(), files };
    const skill = { ...found, description: words.description, files: shownFiles(files), words };
    this.#skills.set(name, skill);
    return skill;
  }

  /** The texts of an agent and of some skills as the app ships them; one it does not have adds none. */
  texts(agentId: string | null, skills: readonly string[]): ReadonlySet<string> {
    const { skills: known } = this.#file();
    const own = agentId !== null && this.has(agentId) ? [this.agent(agentId).instructions] : [];
    const words = skills.filter((name) => known.some((skill) => skill.name === name)).map((name) => this.skill(name).words);
    return new Set([...own, ...words.flatMap(({ description, body, files }) => [description, body, ...files.map((file) => file.text)])]);
  }

  fileText(name: string, file: string): string {
    const found = this.skill(name).words.files.find((one) => one.path === file);
    if (!found) throw new Refusal('This skill has no such file.');
    return found.text;
  }

  /** The agents that have every word of `query` in their name, role or area. */
  search(query: string, most: number): CatalogAgentRow[] {
    const words = wordsIn(query);
    const { areas, agents } = this.#file();
    const nameOf = new Map(areas.map((area) => [area.id, area.name]));
    const matches = ({ id, name, role, area }: CatalogAgentRow): boolean => {
      const text = `${id} ${name} ${role} ${nameOf.get(area) ?? ''}`.toLowerCase();
      return words.every((word) => text.includes(word));
    };
    return agents.filter(matches).slice(0, most).map(rowOf);
  }

  #shown(name: string): CatalogSkill {
    const { description, source, license, files } = this.skill(name);
    return { name, description, source, license, files };
  }

  /** Read once: it changes only with the app. A build without the folder has no catalog. */
  #file(): CatalogFile {
    this.#read ??= this.#readFile();
    return this.#read;
  }

  #readFile(): CatalogFile {
    const file = path.join(this.#folder, 'catalog.json');
    return fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, 'utf8')) as CatalogFile) : NOTHING;
  }
}
