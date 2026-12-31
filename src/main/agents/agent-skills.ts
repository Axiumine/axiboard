// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The skills of the agents. The database is their source: a skill is given to a session only while it is on and its
// text is the one the user approved (approvedHash), with the files it brings. What a session writes waits as a proposal.

import { createHash } from 'node:crypto';
import type Database from 'better-sqlite3';
import { AGENT_SKILL_BODY_MAX, AGENT_SKILL_DESCRIPTION_MAX, isAgentSkillName, type AgentSkill } from '../../../shared/src/agent-knowledge';
import { fieldsOf } from '../../common/unknown-values';
import { Refusal } from '../session-control-messages';
import { manyLines, maskSecrets, oneLine, seenText, textOf } from './knowledge-text';
import { checkFiles, checkSkill } from './skill-check';
import { filesHashOf, readSkillFiles, shownFiles, type SkillText } from './skill-files';

const NO_SKILL = 'There is no such skill.';
const NOT_WHAT_WAITS = 'This change is not the one you saw any more. Read it again.';
const COLUMNS = ['id', 'profileId', 'name', 'description', 'body', 'files', 'on', 'approvedHash', 'proposal', 'used', 'lastUsedAt', 'source', 'createdAt', 'updatedAt'];
const NAMES = COLUMNS.map((column) => `"${column}"`).join(', ');

/** The words of a skill: what is approved, with its files when it has any. */
export type SkillWords = Pick<AgentSkill, 'name' | 'description' | 'body'> & { files?: readonly SkillText[] };
/** What waits, as it is kept: `files` only when it brings its own. */
export type WaitingSkill = SkillWords & Pick<NonNullable<AgentSkill['proposal']>, 'sourceSessionId' | 'at' | 'quote'>;
/** A skill as the database has it, with the texts of its files. */
export type StoredSkill = Omit<AgentSkill, 'warnings' | 'files' | 'filesHash' | 'proposal'> & { files: readonly SkillText[]; proposal: WaitingSkill | null };
type Row = Omit<StoredSkill, 'on' | 'proposal' | 'files'> & { on: number; proposal: string | null; files: string };
/** What an installed skill was before, when it comes from another computer. */
export type SkillPast = Partial<Pick<StoredSkill, 'on' | 'used' | 'lastUsedAt' | 'proposal'>>;

export interface SkillDeps {
  db: Database.Database;
  now(): string;
  newId(): string;
}

/** The hash the user's yes is kept as. The files are in it only where there are some. */
function skillHash({ name, description, body, files = [] }: SkillWords): string {
  const filesHash = filesHashOf(files);
  return createHash('sha256')
    .update(JSON.stringify([name, description, body, ...(filesHash ? [filesHash] : [])]))
    .digest('hex');
}

export const isApproved = (skill: StoredSkill): boolean => skill.approvedHash === skillHash(skill);

const storedOf = ({ on, proposal, files, ...row }: Row): StoredSkill => ({
  ...row,
  files: JSON.parse(files) as SkillText[],
  on: on === 1,
  proposal: proposal === null ? null : (JSON.parse(proposal) as WaitingSkill),
});

/** As the windows get it: the files by their names, their texts apart. */
function skillOf(stored: StoredSkill): AgentSkill {
  const { files, proposal } = stored;
  const words = [stored, ...(proposal ? [proposal] : [])];
  const warnings = [...checkSkill(...words.flatMap(({ description, body }) => [description, body])), ...checkFiles(words.flatMap((one) => one.files ?? []))];
  return { ...stored, files: shownFiles(files), filesHash: filesHashOf(files), proposal: proposal && waitingOf(proposal), warnings };
}

const waitingOf = ({ files, ...words }: WaitingSkill): NonNullable<AgentSkill['proposal']> => ({ ...words, ...(files && { files: shownFiles(files), filesHash: filesHashOf(files) }) });

const sameWords = (a: SkillWords, b: SkillWords): boolean => a.name === b.name && a.description === b.description && a.body === b.body;

/** Whether `seen` is what waits, as the user was shown it: its words. */
function isWhatWaits({ name, description, body }: WaitingSkill, seen: unknown): boolean {
  const read = fieldsOf(seen);
  return read.name === name && read.description === description && read.body === body;
}

/** The yes is for its files too, by their hash. An app that does not know of them can still refuse, and says nothing of them. */
function checkFilesSeen({ files = [] }: WaitingSkill, seen: unknown): void {
  const { filesHash } = fieldsOf(seen);
  if ((filesHash ?? '') === filesHashOf(files)) return;
  throw new Refusal(filesHash === undefined ? 'This skill brings files, which this version of the app does not show. Accept it on the computer.' : NOT_WHAT_WAITS);
}

/** The words as a window or a session gives them; `clean` is how the body is read. */
export function readSkillWords(input: unknown, clean: (body: string) => string = manyLines): SkillWords {
  const { name, description, body, files } = fieldsOf(input);
  if (typeof name !== 'string' || !isAgentSkillName(name)) throw new Refusal('The name of a skill is in lower case letters, digits and dashes, 64 at most.');
  return {
    ...(files !== undefined && { files: readSkillFiles(files) }),
    name,
    description: textOf(description, 'description of a skill', { max: AGENT_SKILL_DESCRIPTION_MAX, clean: (text) => oneLine(maskSecrets(text)) }),
    body: textOf(body, 'text of a skill', { max: AGENT_SKILL_BODY_MAX, clean }),
  };
}

/** Where a proposal comes from: a session, or the passage a question of the user quoted (learn.ts). */
const writtenFrom = (sessionId: string, quote: string) => ({ sourceSessionId: sessionId || null, ...(quote && { quote }) });

export class AgentSkillBook {
  readonly #deps: SkillDeps;

  constructor(deps: SkillDeps) {
    this.#deps = deps;
  }

  list(profileId: string): AgentSkill[] {
    return this.stored(profileId).map(skillOf);
  }

  /** With the texts of their files. */
  stored(profileId: string): StoredSkill[] {
    return this.#select('profileId = ? ORDER BY name', profileId);
  }

  get(id: string): AgentSkill {
    return skillOf(this.#stored(id));
  }

  /** The text of a file of a skill, or of the change that waits with files of its own. */
  fileText(id: string, path: string, isWaiting = false): string {
    const skill = this.#stored(id);
    const files = (isWaiting ? skill.proposal?.files : skill.files) ?? [];
    const file = files.find((one) => one.path === path);
    if (!file) throw new Refusal('This skill has no such file.');
    return file.text;
  }

  named(profileId: string, name: string): AgentSkill | null {
    const stored = this.#named(profileId, name);
    return stored && skillOf(stored);
  }

  /** Those a session is given: on, with the text the user approved. */
  inUse(profileId: string): AgentSkill[] {
    return this.written(profileId).map(skillOf);
  }

  /** The same, with the texts of their files. */
  written(profileId: string): StoredSkill[] {
    return this.stored(profileId).filter((skill) => skill.on && isApproved(skill));
  }

  /** What the user writes is approved by writing it. With an id it changes that skill, whose files stay. */
  save(profileId: string, input: unknown): AgentSkill {
    const { id, name, description, body } = fieldsOf(input);
    const before = typeof id === 'string' && id ? this.#ownedBy(profileId, id) : null;
    const words = { ...readSkillWords({ name, description, body }), files: before?.files ?? [] };
    const other = this.#named(profileId, words.name);
    if (other && other.id !== before?.id) throw new Refusal('The agent has a skill with this name already.');
    const approved = { ...words, approvedHash: skillHash(words), updatedAt: this.#deps.now() };
    if (!before) return this.#insert({ ...this.#blank(profileId), ...approved, on: true });
    return this.#update({ ...before, ...approved });
  }

  /** A skill that comes approved: one of the catalog, or one the user brings back as it was. A taken name gets a number. */
  install(profileId: string, words: SkillWords, source: string, past: SkillPast = {}): AgentSkill {
    const own = { files: [], ...words, name: this.#freeName(profileId, words.name) };
    return this.#insert({ ...this.#blank(profileId), on: true, ...past, ...own, approvedHash: skillHash(own), source });
  }

  /** A skill that is copied from somewhere else: it waits for the user, as a new one does. A taken name gets a number. */
  importOne(profileId: string, words: SkillWords & Partial<Pick<WaitingSkill, 'at' | 'quote'>>, source: string): AgentSkill {
    const name = this.#freeName(profileId, words.name);
    const proposal = { at: this.#deps.now(), ...words, name, sourceSessionId: null };
    return this.#insert({ ...this.#blank(profileId), name, description: words.description, proposal, source });
  }

  /** Words that come from a file: a new skill, or a change of the agent's own of that name. Either waits for the user. */
  offer(profileId: string, words: SkillWords, source: string): AgentSkill {
    const before = this.#named(profileId, words.name);
    return before ? this.#update({ ...before, proposal: { at: this.#deps.now(), ...words, sourceSessionId: null } }) : this.importOne(profileId, words, source);
  }

  /** A skill of the catalog as the catalog has it, in the place of the agent's own of that name. A change that waits goes on waiting. */
  restore(profileId: string, words: SkillWords, source: string): AgentSkill {
    const before = this.#named(profileId, words.name);
    if (!before) return this.install(profileId, words, source);
    const own = { files: [], ...words };
    return this.#update({ ...before, ...own, on: true, approvedHash: skillHash(own), updatedAt: this.#deps.now() });
  }

  /** Whether the agent has it in use with these very words. */
  isInUse(profileId: string, words: SkillWords): boolean {
    const skill = this.#named(profileId, words.name);
    return skill !== null && skill.on && skill.approvedHash === skillHash(words);
  }

  #freeName(profileId: string, wanted: string): string {
    const taken = new Set(this.list(profileId).map((skill) => skill.name));
    if (!taken.has(wanted)) return wanted;
    let number = 2;
    while (taken.has(`${wanted.slice(0, 60)}-${number}`)) number += 1;
    return `${wanted.slice(0, 60)}-${number}`;
  }

  /**
   * The user's answer to what waits. `seen` is the words they read: a session may have put others in their place since.
   * One that is new and accepted is on; refused, it leaves nothing.
   */
  decide(id: string, accept: boolean, seen: unknown): AgentSkill {
    const skill = this.#stored(id);
    const { proposal } = skill;
    if (!proposal) throw new Refusal('No change of this skill waits.');
    if (!isWhatWaits(proposal, seen)) throw new Refusal(NOT_WHAT_WAITS);
    if (accept) {
      checkFilesSeen(proposal, seen);
      // A change that brings no file of its own is of the text alone.
      const words = { name: proposal.name, description: proposal.description, body: proposal.body, files: proposal.files ?? skill.files };
      const on = skill.approvedHash ? skill.on : true;
      this.#update({ ...skill, ...words, approvedHash: skillHash(words), on, proposal: null, updatedAt: this.#deps.now() });
    } else if (skill.approvedHash) this.#update({ ...skill, proposal: null });
    else this.remove(id);
    return skillOf(skill);
  }

  setOn(id: string, on: boolean): AgentSkill {
    const skill = this.#stored(id);
    if (on && !isApproved(skill)) throw new Refusal('Approve this skill first.');
    this.#update({ ...skill, on, updatedAt: this.#deps.now() });
    return skillOf(skill);
  }

  /** A session read it with the agent_skills tool; the other uses are counted by the activity index. */
  noteRead(id: string): void {
    this.#deps.db.prepare<[string, string]>('UPDATE agent_profile_skills SET used = used + 1, lastUsedAt = ? WHERE id = ?').run(this.#deps.now(), id);
  }

  remove(id: string): AgentSkill {
    const skill = this.get(id);
    this.#deps.db.prepare<[string]>('DELETE FROM agent_profile_skills WHERE id = ?').run(id);
    return skill;
  }

  /** A change of a skill, or a new one, that a session proposes; null when it says what the agent has already. */
  propose(profileId: string, sessionId: string, input: unknown, quote = ''): AgentSkill | null {
    const { name, description, body } = fieldsOf(input);
    const words = readSkillWords({ name, description, body }, (text) => maskSecrets(seenText(text)));
    const before = this.#named(profileId, words.name);
    if (before && sameWords(before, words)) return null;
    const waiting = before?.proposal;
    if (waiting && sameWords(waiting, words)) return null;
    if (waiting && waiting.sourceSessionId !== sessionId) throw new Refusal('A change of this skill already waits for the user.');
    const proposal = { ...words, ...writtenFrom(sessionId, quote), at: this.#deps.now() };
    if (!before) return this.#insert({ ...this.#blank(profileId), name: words.name, description: words.description, proposal, source: 'session' });
    return this.#update({ ...before, proposal });
  }

  #blank(profileId: string): StoredSkill {
    const at = this.#deps.now();
    return { id: this.#deps.newId(), profileId, name: '', description: '', body: '', files: [], on: false, approvedHash: '', proposal: null, used: 0, lastUsedAt: null, source: '', createdAt: at, updatedAt: at };
  }

  #stored(id: string): StoredSkill {
    const [skill] = this.#select('id = ?', id);
    if (!skill) throw new Refusal(NO_SKILL);
    return skill;
  }

  #ownedBy(profileId: string, id: string): StoredSkill {
    const skill = this.#stored(id);
    if (skill.profileId !== profileId) throw new Refusal(NO_SKILL);
    return skill;
  }

  #named(profileId: string, name: string): StoredSkill | null {
    return this.#select('profileId = ? AND name = ?', profileId, name)[0] ?? null;
  }

  #select(where: string, ...args: string[]): StoredSkill[] {
    return this.#deps.db
      .prepare<string[], Row>(`SELECT ${NAMES} FROM agent_profile_skills WHERE ${where}`)
      .all(...args)
      .map(storedOf);
  }

  #insert(skill: StoredSkill): AgentSkill {
    const values = COLUMNS.map((column) => `@${column}`).join(', ');
    this.#deps.db.prepare<[Row]>(`INSERT INTO agent_profile_skills (${NAMES}) VALUES (${values})`).run(this.#row(skill));
    return this.get(skill.id);
  }

  #update(skill: StoredSkill): AgentSkill {
    const set = COLUMNS.filter((column) => column !== 'id')
      .map((column) => `"${column}" = @${column}`)
      .join(', ');
    this.#deps.db.prepare<[Row]>(`UPDATE agent_profile_skills SET ${set} WHERE id = @id`).run(this.#row(skill));
    return this.get(skill.id);
  }

  #row(skill: StoredSkill): Row {
    return { ...skill, on: Number(skill.on), files: JSON.stringify(skill.files), proposal: skill.proposal === null ? null : JSON.stringify(skill.proposal) };
  }
}
