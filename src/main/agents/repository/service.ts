// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The agents and the squads that the repositories of the projects have in their .axiboard-team folder. A file never
// commands: it is what somebody proposes, the app shows it, and a session uses what is in the database alone. So a
// repository that is opened, attached or updated does nothing by itself; an import writes what was shown, and an agent it
// brings or changes waits for the user's approval. A write goes in the working copy, and git is the user's.

import path from 'node:path';
import type { RepositoryAgents, RepositoryImported, RepositoryItem, RepositoryItemKind, RepositoryItemState, RepositoryLook, RepositoryWritePreview, RepositoryWritten } from '../../../common/ipc/agents-repository-api';
import { messageOf } from '../../../common/unknown-values';
import { Refusal } from '../../session-control-messages';
import type { KnownFolder } from '../agent-package-mask';
import type { Runners } from '../agent-package-plan';
import { readAgentsFile } from '../agents-file/read';
import { AgentsFiles } from '../agents-file/service';
import { KeptPlans } from '../kept-plans';
import { Repositories, workingCopyOf } from '../repository-key';
import type { AgentProfiles } from '../service';
import { agentFolder, budget, putTeam, squadText, teamEntries, type Budget, type TeamEntry } from './disk';
import { TeamHere } from './here';
import { agentIn, entryOf, hashOf, squadIn } from './layout';
import type { RepositoryLink, RepositoryLinks } from './links';
import { TeamLooks, type Asked, type TeamPlace } from './look';
import { TeamWriting } from './write';

interface RepositoryTeamsDeps extends Runners {
  agents: AgentProfiles;
  links: RepositoryLinks;
  projectIds(): string[];
  /** A project's own folder and its attached ones. */
  foldersOf(projectId: string): readonly string[];
  /** The home folder and those of every project: none of them leaves the computer. */
  knownFolders(): KnownFolder[];
  /** Whether a folder answers, asked off the main thread: one on a disk that is gone would stop the app. */
  answers(folder: string): Promise<boolean>;
  newId(): string;
}

interface AskedToWrite {
  repository: string;
  what: RepositoryItemKind;
  id: string;
}

/** What a file says, or why it cannot be read. */
type Read = { hash: string; name: string } | { reason: string };

const NO_ANSWER = 'This folder does not answer. Is its disk connected?';

/** Who changed since the two last met. Two that say the same are the same, whoever changed. */
function stateOf(fileHash: string, hashes: readonly string[], link: RepositoryLink): RepositoryItemState {
  if (hashes.includes(fileHash)) return 'same';
  const isHere = !hashes.includes(link.localHash);
  if (fileHash === link.fileHash) return isHere ? 'changedHere' : 'same';
  return isHere ? 'changedBoth' : 'changedThere';
}

export class RepositoryTeams {
  readonly #deps: RepositoryTeamsDeps;
  readonly #looks: TeamLooks;
  readonly #writes: KeptPlans<AskedToWrite & Pick<TeamWriting, 'print'>>;
  /** The working copies the last list had: only these are read and written. */
  #roots = new Map<string, string>();

  constructor(deps: RepositoryTeamsDeps) {
    this.#deps = deps;
    this.#looks = new TeamLooks({ agents: deps.agents, links: deps.links, files: new AgentsFiles(deps), newId: () => deps.newId() });
    this.#writes = new KeptPlans(() => deps.newId());
  }

  /** The repositories of the projects with what their folders have. Nothing is written. */
  async list(): Promise<RepositoryAgents[]> {
    const projects = this.#deps.projectIds().map((id) => ({ id, folders: this.#deps.foldersOf(id) }));
    const folders = [...new Set(projects.flatMap((project) => project.folders))];
    const answers = await Promise.all(folders.map((folder) => this.#deps.answers(folder)));
    const silent = folders.filter((_folder, index) => !answers[index]);
    const foldersOf = (projectId: string): string[] => projects.flatMap((project) => (project.id === projectId ? project.folders.filter((folder) => !silent.includes(folder)) : []));
    const found = new Repositories({ projectIds: () => projects.map(({ id }) => id), foldersOf }).all();
    const here = new TeamHere(this.#deps.agents, this.#deps.links);
    const read = found.map(({ key, name, projectIds, folders: copies }) => ({ name, projectIds, ...this.#read(here, this.#copyOf(key, copies)) }));
    this.#roots = new Map(read.map(({ repository, folder }) => [repository, folder]));
    const unread = silent.map((folder) => ({ repository: folder, name: path.basename(folder), folder, branch: '', projectIds: projects.filter((one) => one.folders.includes(folder)).map(({ id }) => id), items: [], problem: NO_ANSWER }));
    return [...read, ...unread];
  }

  /** What an import of one of them would bring. Nothing is written. */
  async look(repository: string, asked: Asked): Promise<RepositoryLook> {
    return this.#looks.look(await this.#placeOf(repository), asked);
  }

  import(token: string): RepositoryImported {
    return this.#looks.import(token);
  }

  /** What a write would change. Nothing is written. */
  async preview(repository: string, what: RepositoryItemKind, id: string): Promise<RepositoryWritePreview> {
    const asked = { repository, what, id };
    const { shown, print } = this.#writing(await this.#placeOf(repository), asked);
    return { ...shown, token: shown.stops.length > 0 ? null : this.#writes.keep({ ...asked, print }) };
  }

  /** The change is made again and must be the one that was shown: it is written whole, or nothing is. */
  async write(token: string): Promise<RepositoryWritten> {
    const { print, ...asked } = this.#writes.take(token);
    const place = await this.#placeOf(asked.repository);
    const writing = this.#writing(place, asked);
    const { change, links } = writing;
    if (writing.print !== print) throw new Refusal('Something changed here or in the repository since this was shown. Look at it again.');
    this.#deps.agents.store.atOnce(() => {
      for (const link of links) this.#deps.links.save(link);
      putTeam(place.root, change);
    });
    const projectId = this.#deps.projectIds().find((one) => this.#deps.foldersOf(one).includes(place.root)) ?? null;
    return { folder: place.root, files: change.files.length + change.removed.length, projectId };
  }

  /** It stays here as it is, and its files stay in the repository. */
  stop(what: RepositoryItemKind, id: string): void {
    this.#deps.links.forget(what, id);
  }

  /** The main checkout when it is one of the folders, else the first. */
  #copyOf(repository: string, folders: readonly string[]): TeamPlace {
    const [{ root, branch } = { root: '', branch: '' }] = folders.map(workingCopyOf).toSorted((a, b) => Number(b.isMain) - Number(a.isMain));
    return { repository, root, branch };
  }

  async #placeOf(repository: string): Promise<TeamPlace> {
    const root = this.#roots.get(repository);
    if (root === undefined) throw new Refusal('This repository is not in the list any more. Open the list again.');
    if (!(await this.#deps.answers(root))) throw new Refusal(NO_ANSWER);
    return { repository, root, branch: workingCopyOf(root).branch };
  }

  #read(here: TeamHere, place: TeamPlace): Pick<RepositoryAgents, 'repository' | 'folder' | 'branch' | 'items' | 'problem'> {
    const { repository, root: folder, branch } = place;
    try {
      return { repository, folder, branch, items: this.#itemsOf(here, place), problem: '' };
    } catch (err) {
      return { repository, folder, branch, items: [], problem: messageOf(err) };
    }
  }

  #itemsOf(here: TeamHere, { repository, root }: TeamPlace): RepositoryItem[] {
    const links = here.following(repository);
    const left = budget();
    const items = teamEntries(root).map((entry): RepositoryItem => {
      const { what, id } = entry;
      const link = links.get(`${what} ${id}`);
      links.delete(`${what} ${id}`);
      const read = this.#readOne(root, entry, left);
      const called = 'reason' in read ? '' : read.name;
      const mine = link ? link.mine : here.namesake(what, id, called);
      if ('reason' in read) return { what, id, name: mine?.name ?? id, state: 'unreadable', reason: read.reason, here: link ? mine : null };
      const unlinked = mine ? 'another' : 'new';
      return { what, id, name: read.name, state: link ? stateOf(read.hash, here.hashes(what, link.localId, repository), link) : unlinked, reason: '', here: mine };
    });
    const gone = [...links.values()].map(({ kind, fileId, mine }): RepositoryItem => ({ what: kind, id: fileId, name: mine.name, state: 'gone', reason: '', here: mine }));
    return [...items, ...gone];
  }

  /** Read by what would import it, so that the list says already what an import would refuse. */
  #readOne(root: string, { what, id, reason }: TeamEntry, left: Budget): Read {
    if (reason) return { reason };
    try {
      if (what === 'squad') {
        const { squad } = squadIn(squadText(root, id, left));
        return { hash: hashOf(squad), name: squad.name };
      }
      const { agent } = agentIn(agentFolder(root, id, left));
      const { agents, wrong } = readAgentsFile(JSON.stringify({ version: 1, agents: [entryOf(id, agent)] }), { ...this.#deps, catalog: this.#deps.agents.catalog });
      const [read = { reason: '' }] = [...wrong, ...agents.map(({ entry }) => ({ hash: hashOf(agent), name: entry.name }))];
      return read;
    } catch (err) {
      return { reason: messageOf(err) };
    }
  }

  #writing(place: TeamPlace, { what, id }: AskedToWrite): TeamWriting {
    const { agents, links } = this.#deps;
    const writing = new TeamWriting(new TeamHere(agents, links), place, this.#deps.knownFolders());
    if (what === 'agent') {
      const profile = agents.store.get(id);
      if (!profile) throw new Refusal('There is no such agent.');
      writing.agent(profile);
    } else {
      const squad = agents.squads.store.get(id);
      if (!squad) throw new Refusal('This squad is not in the list any more.');
      writing.squad(squad);
    }
    return writing;
  }
}
