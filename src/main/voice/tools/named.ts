// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the model names, found by the code: it gives the words the user said, or
// a reference it was given, and never sees a list of names to choose from, as
// others write them. One thing alone is taken; among several the user chooses.

import path from 'node:path';
import { shortName } from '../../manage/confirm-text';
import { refuse } from '../../session-control-messages';
import type { Found as Known, VoiceConversation } from '../conversation';
import type { Finder, Found, Thing } from '../find';
import type { Kind } from '../grammar';
import { plain } from '../words';
import { Several, type Candidate } from './kit';

/** Where the user is. */
export interface InFront {
  projectId: string | null;
  sessionId: string | null;
}

export interface NamedDeps {
  finder: Pick<Finder, 'find' | 'projects'>;
  inFront: () => Promise<InFront>;
  /** What a project or a session is called, as the user knows it. */
  nameOf: (known: Known) => string;
}

/** A name in a call: the argument that has it, and the arguments with another in its place. */
export interface Asked {
  given: string | undefined;
  conversation: VoiceConversation;
  withChosen: (ref: string) => object;
}

/** `isSure`: all of its name was said, or it is what is in front. `isElsewhere`: it is what is in front, and the user named another project. */
export interface NamedThing {
  id: string;
  name: string;
  isSure: boolean;
  isElsewhere: boolean;
}

const NONE_IN_FRONT = {
  project: 'No project is in front, and none was named: which one?',
  session: 'No session is in front, and none was named: which one?',
} as const;

/** Words in the place of a name, the user's or the model's: what is in front of them is meant, where nothing is called so. */
const HERE: ReadonlySet<string> = new Set([
  'this',
  'here',
  'current',
  'questo',
  'questa',
  'qui',
  ...['project', 'session'].flatMap((noun) => [noun, `this ${noun}`, `the ${noun}`, `current ${noun}`, `the current ${noun}`]),
  ...['progetto', 'sessione'].flatMap((noun) => [noun, `questo ${noun}`, `questa ${noun}`, `${noun} corrente`, `${noun} attuale`]),
]);

/** How many the user can choose from: there is a number for each. */
export const MOST = 9;

/** The only thing a name can be, or the call ends: with the ones to choose from, or with none. */
export function theOne<T extends Thing>({ same, part, near }: Record<keyof Found, T[]>, { given = '', conversation, withChosen }: Asked): { thing: T; isSure: boolean } {
  const likely = same.length > 0 ? same : part;
  const only = likely.length === 1 ? likely.at(0) : undefined;
  if (only) return { thing: only, isSure: same.length > 0 };
  const candidates = (likely.length > 0 ? likely : near).slice(0, MOST).map((thing): Candidate => ({
    name: thing.name,
    where: thing.where,
    ...(thing.at !== undefined && { at: thing.at }),
    ref: conversation.refOf(thing),
  }));
  if (candidates.length === 0) refuse(`Nothing is called "${given}".`);
  throw new Several(candidates, withChosen);
}

/** What a reference stands for, when it is one of this kind. */
function idOf(conversation: VoiceConversation, kind: Known['kind'], given: string): string | null {
  const found = conversation.resolve(given);
  return found?.kind === kind ? found.id : null;
}

export class Named {
  readonly #deps: NamedDeps;

  constructor(deps: NamedDeps) {
    this.#deps = deps;
  }

  /** The project that is named, or the one in front. */
  project(asked: Asked): Promise<NamedThing> {
    return this.#one('project', asked, ({ projectId }) => projectId);
  }

  session(asked: Asked): Promise<NamedThing> {
    return this.#one('session', asked, ({ sessionId }) => sessionId);
  }

  /** A file of a project; `isFound`: it was found before, in whatever project, and is given by its reference. */
  async file(asked: Asked & { given: string }, projectId: string): Promise<{ path: string; name: string; isFound: boolean }> {
    const known = idOf(asked.conversation, 'file', asked.given);
    if (known !== null) return { path: known, name: shortName(path.basename(known)), isFound: true };
    const { id, name } = theOne(await this.#find('file', asked.given, projectId), asked).thing;
    return { path: id, name, isFound: false };
  }

  /** The things with a name; of the project the user is in, where the kind is of one alone. */
  async things(query: string, kinds: readonly Kind[], projectId: string | null): Promise<Thing[]> {
    const { same, part, near } = await this.#deps.finder.find({ names: [plain(query)], kinds, projectId });
    const likely = [...same, ...part];
    return likely.length > 0 ? likely : near;
  }

  async projectInFront(): Promise<string | null> {
    return (await this.#deps.inFront()).projectId;
  }

  async #one(kind: 'project' | 'session', asked: Asked, inFront: (place: InFront) => string | null): Promise<NamedThing> {
    const { given, conversation } = asked;
    if (given === undefined) return this.#here(kind, conversation, inFront);
    const known = idOf(conversation, kind, given);
    if (known !== null) return { id: known, name: this.#deps.nameOf({ kind, id: known }), isSure: true, isElsewhere: false };
    const found = await this.#find(kind, given, null);
    if (found.same.length === 0 && HERE.has(plain(given))) return this.#here(kind, conversation, inFront);
    const {
      thing: { id, name },
      isSure,
    } = theOne(found, asked);
    return { id, name, isSure, isElsewhere: false };
  }

  async #here(kind: 'project' | 'session', { said }: VoiceConversation, inFront: (place: InFront) => string | null): Promise<NamedThing> {
    const place = await this.#deps.inFront();
    const id = inFront(place) ?? refuse(NONE_IN_FRONT[kind]);
    const isElsewhere = this.#deps.finder.projects().some((project) => project.id !== place.projectId && said.has(project.name));
    return { id, name: this.#deps.nameOf({ kind, id }), isSure: true, isElsewhere };
  }

  #find(kind: Kind, given: string, projectId: string | null): Promise<Found> {
    return this.#deps.finder.find({ names: [plain(given)], kinds: [kind], projectId });
  }
}
