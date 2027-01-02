// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What writing an agent or a squad in a repository would change in its working copy: the files with what they say now,
// what stops it, and who follows what from then on. Nothing is written here. A squad brings the agents and the squads of
// the user's that it is made of, when the repository has not got them from here. A file that somebody else shared is
// never written over: one with the same name goes beside it.

import { createHash } from 'node:crypto';
import { slugOf, type AgentProfile } from '../../../../shared/src/agent-profile';
import { isSquadMember, type AgentSquad, type SquadMember } from '../../../../shared/src/agent-squads';
import type { AgentPackageFile } from '../../../common/ipc/agents-package-api';
import type { RepositoryFinding, RepositoryItemKind, RepositoryWritePreview } from '../../../common/ipc/agents-repository-api';
import { Refusal } from '../../session-control-messages';
import type { KnownFolder } from '../agent-package-mask';
import { shippedTexts } from '../agents-file/entry';
import { repositoryName } from '../repository-key';
import { agentPieces, checkPieces, squadPieces, type Checked } from './check';
import { agentFolder, isTeamId, NOTICE, noticeText, overLimits, placeOf, printsOf, squadText, teamEntries, type TeamChange, type TeamEntry } from './disk';
import type { TeamHere } from './here';
import { agentFiles, agentIn, hashOf, squadFile, squadIn, strictestOnly, type TeamAgent } from './layout';
import type { RepositoryLink } from './links';
import type { TeamPlace } from './look';

/** What a folder or a file of the repository says now; no texts when there is none. */
interface There {
  hash: string;
  texts: ReadonlyMap<string, string>;
  /** What its skills have beside those texts, as a picture. */
  others: readonly string[];
  /** An agent as its folder has it. */
  agent: TeamAgent | null;
}

interface Wanted {
  kind: RepositoryItemKind;
  localId: string;
  name: string;
  /** What it is called where nobody has its name. */
  id: string;
  /** What the file will say, and what the one here says. */
  hash: string;
  localHash: string;
}

const NOTHING_THERE: There = { hash: '', texts: new Map(), others: [], agent: null };

/** Whether two texts of a file say the same: how the JSON of an agent or of a squad is laid out is not what it says. That of a skill is a text as any. */
function isSaid(path: string, before: string | undefined, text: string): boolean {
  if (before === undefined) return false;
  const isOfSkill = path.split('/')[3] === 'skills';
  const said = (one: string): string => (path.endsWith('.json') && !isOfSkill ? JSON.stringify(JSON.parse(one)) : one);
  return said(before) === said(text);
}

export class TeamWriting {
  readonly #here: TeamHere;
  readonly #place: TeamPlace;
  readonly #folders: readonly KnownFolder[];
  readonly #entries: readonly TeamEntry[];
  /** The ids that are somebody's in the repository. */
  readonly #taken: Set<string>;
  /** What is written now, by `kind id`, with what the repository will call it. */
  readonly #given = new Map<string, string>();
  readonly #files: RepositoryWritePreview['files'] = [];
  readonly #removed: string[] = [];
  readonly #emptied: string[] = [];
  readonly #stops: RepositoryFinding[] = [];
  readonly #warnings: RepositoryFinding[] = [];
  readonly #notes: string[] = [];
  readonly #links: RepositoryLink[] = [];

  constructor(here: TeamHere, place: TeamPlace, folders: readonly KnownFolder[]) {
    this.#here = here;
    this.#place = place;
    this.#folders = folders;
    this.#entries = teamEntries(place.root);
    this.#taken = new Set([...this.#entries.map(({ id }) => id), ...[...here.following(place.repository).values()].map(({ fileId }) => fileId)]);
  }

  get shown(): Omit<RepositoryWritePreview, 'token'> {
    const { root, branch } = this.#place;
    return { folder: root, branch, files: this.#files, removed: this.#removed, stops: this.#stops, warnings: this.#warnings, notes: this.#notes };
  }

  get change(): TeamChange {
    return { files: this.#files, removed: this.#removed, emptied: this.#emptied };
  }

  /** What the preview says and what the disk has of it: a write is of the same, or is not made. */
  get print(): string {
    return createHash('sha256')
      .update(JSON.stringify([this.shown, printsOf(this.#place.root, this.change)]))
      .digest('hex');
  }

  /** Who follows what once it is written. */
  get links(): readonly RepositoryLink[] {
    return this.#links;
  }

  agent(profile: AgentProfile): void {
    const { catalog, store } = this.#here.agents;
    const { repository } = this.#place;
    const link = this.#here.links.of('agent', profile.id);
    const { agent, localHash, waiting } = this.#here.shared(profile, link?.repository === repository ? this.#there('agent', link.fileId).agent : null);
    const bad = agent.skills.find((skill) => !isTeamId(skill.name));
    if (bad) throw new Refusal(`${bad.name}, a skill of ${profile.name}, cannot be the name of a folder on every computer. Give it another name.`);
    const textsFrom = store.textsFrom(profile.id);
    const wanted: Wanted = { kind: 'agent', localId: profile.id, name: profile.name, id: this.#here.known.fileIdOfProfile(profile), hash: hashOf(agent), localHash };
    const { fileId, there } = this.#target(wanted);
    const folder = placeOf('agent', fileId);
    const files = agentFiles(agent, catalog.notice(textsFrom)).map(({ path, text }) => ({ path: `${folder}/${path}`, text }));
    this.#compare(files, there);
    // What the list would refuse to read is not written.
    this.#stops.push(...overLimits(folder, files));
    const names = catalog.texts(
      null,
      agent.skills.map(({ name }) => name),
    );
    this.#found(checkPieces(agentPieces(agent, folder), this.#folders, new Set([...shippedTexts(catalog, textsFrom), ...names])));
    this.#tellWhatStays(profile, waiting);
  }

  squad(squad: AgentSquad): void {
    for (const member of squad.members) this.#bring(squad, member);
    const fields = this.#here.squad(squad, this.#place.repository, this.#given);
    const hash = hashOf(fields);
    const { fileId, there } = this.#target({ kind: 'squad', localId: squad.id, name: squad.name, id: squad.id, hash, localHash: hash });
    const file = placeOf('squad', fileId);
    this.#compare([squadFile(file, fields)], there);
    this.#found(checkPieces(squadPieces(fields, file), this.#folders, new Set()));
  }

  /** A member of the user's goes with the squad, unless its file is there already. Those of Axiboard are on every computer. */
  #bring({ name }: AgentSquad, member: SquadMember): void {
    const isHere = isSquadMember(member) ? this.#bringSquad(member.squad) : this.#bringAgent(member.agent);
    if (!isHere) throw new Refusal(`${name} has a member that is not here any more. Take it out of the squad first.`);
  }

  #bringSquad(id: string): boolean {
    const squad = this.#here.agents.squads.store.get(id);
    if (squad && squad.origin !== 'default' && !this.#isThere('squad', id)) this.squad(squad);
    return squad !== null;
  }

  #bringAgent(ref: string): boolean {
    const { agents, known } = this.#here;
    const profile = known.profileOf(ref);
    if (!profile) return agents.catalog.has(ref);
    const fileId = known.fileIdOfProfile(profile);
    const isOfCatalog = fileId === profile.catalogId && agents.catalog.has(fileId);
    if (this.#isThere('agent', profile.id)) return true;
    if (!isOfCatalog) this.agent(profile);
    else if (this.#entries.some(({ what, id }) => what === 'agent' && id === fileId)) this.#notes.push(`The repository has a ${fileId} of its own: for the others the squad uses that one.`);
    return true;
  }

  /** Whether the repository has it from here, or gets it now. */
  #isThere(kind: RepositoryItemKind, localId: string): boolean {
    const link = this.#here.links.of(kind, localId);
    const isFollowed = link?.repository === this.#place.repository && this.#entries.some(({ what, id }) => what === kind && id === link.fileId);
    return isFollowed || this.#given.has(`${kind} ${localId}`);
  }

  /** The place of one in the repository, with what is there now. */
  #target(wanted: Wanted): { fileId: string; there: There } {
    const { kind, localId, name, hash, localHash } = wanted;
    const { repository } = this.#place;
    const link = this.#here.links.of(kind, localId);
    const fileId = link?.repository === repository ? link.fileId : this.#freeId(wanted);
    if (link && link.repository !== repository) this.#notes.push(`${name} follows ${repositoryName(link.repository)}: once this is written it follows this repository.`);
    const there = this.#there(kind, fileId);
    if (link?.repository === repository && there.hash && there.hash !== link.fileHash && there.hash !== hash) this.#notes.push(`${fileId} changed in the repository since you last took it: this puts what you have here in its place.`);
    this.#given.set(`${kind} ${localId}`, fileId);
    this.#taken.add(fileId);
    this.#links.push({ kind, localId, repository, fileId, fileHash: hash, localHash });
    return { fileId, there };
  }

  /** Its own name when nobody has it there, or when what is there says the same and nobody here follows it. */
  #freeId({ kind, id, hash, name }: Wanted): string {
    if (!isTeamId(id)) throw new Refusal(`${id} cannot be the name of a folder on every computer. Give ${name} another name.`);
    if (!this.#taken.has(id)) return id;
    const isFollowed = this.#here.following(this.#place.repository).has(`${kind} ${id}`);
    if (!isFollowed && this.#there(kind, id).hash === hash) return id;
    const free = slugOf(id, [...this.#taken]);
    this.#notes.push(`The repository has another ${id}, which stays as it is: this one is written as ${free}.`);
    return free;
  }

  #there(kind: RepositoryItemKind, fileId: string): There {
    const entry = this.#entries.find(({ what, id }) => what === kind && id === fileId);
    if (!entry) return NOTHING_THERE;
    if (entry.reason) throw new Refusal(`${placeOf(kind, fileId)}: ${entry.reason}`);
    return kind === 'agent' ? this.#agentThere(fileId) : this.#squadThere(fileId);
  }

  #squadThere(fileId: string): There {
    const text = squadText(this.#place.root, fileId);
    return { hash: hashOf(squadIn(text).squad), texts: new Map([[placeOf('squad', fileId), text]]), others: [], agent: null };
  }

  #agentThere(fileId: string): There {
    const read = agentFolder(this.#place.root, fileId);
    const folder = placeOf('agent', fileId);
    const skills = read.skills.flatMap(({ name, text, files }) => [{ path: `skills/${name}/SKILL.md`, text }, ...files.map((file) => ({ path: `skills/${name}/${file.path}`, text: file.text }))]);
    const notice = noticeText(this.#place.root, fileId).map((text) => ({ path: NOTICE, text }));
    const texts = [{ path: 'agent.json', text: read.manifest }, { path: 'INSTRUCTIONS.md', text: read.instructions }, ...notice, ...skills];
    const { agent } = agentIn(read);
    return { agent, hash: hashOf(agent), texts: new Map(texts.map(({ path, text }) => [`${folder}/${path}`, text])), others: read.ignored.map((path) => `${folder}/${path}`) };
  }

  /**
   * What is new or changes, and what goes: the files of a skill that stays, and all of the folder of one that does not.
   * The notice of a licence never goes: whose words they are may not be known here.
   */
  #compare(files: readonly AgentPackageFile[], { texts, others }: There): void {
    const paths = new Set(files.map(({ path }) => path));
    this.#files.push(...files.filter(({ path, text }) => !isSaid(path, texts.get(path), text)).map(({ path, text }) => ({ path, text, before: texts.get(path) ?? null })));
    const gone = [...texts.keys()].filter((path) => !paths.has(path) && path.split('/')[3] !== NOTICE);
    // Of a skill, and not of a folder in it that has a SKILL.md too.
    const emptied = gone.map((path) => path.split('/')).flatMap((names) => (names.length === 6 && names[5] === 'SKILL.md' ? [names.slice(0, -1).join('/')] : []));
    const covered = others.filter((path) => paths.has(path));
    if (covered.length > 0) this.#notes.push(`These files are in the folder and are no text that can be shown. They are written over: ${covered.join(', ')}.`);
    this.#emptied.push(...emptied);
    this.#removed.push(...gone, ...others.filter((path) => emptied.some((folder) => path.startsWith(`${folder}/`))));
  }

  #found({ stops, warnings }: Checked): void {
    this.#stops.push(...stops);
    this.#warnings.push(...warnings);
  }

  /** What of an agent the user may think goes with it. */
  #tellWhatStays({ name, permissions }: AgentProfile, waiting: number): void {
    const { left } = strictestOnly(permissions);
    if (left.length > 0) this.#notes.push(`${name}: only the strictest permissions are shared. These stay here: ${left.join(', ')}.`);
    if (waiting > 0) this.#notes.push(`${name}: what waits for your approval in its skills is not shared: ${waiting}.`);
  }
}
