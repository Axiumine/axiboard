// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a sentence of the grammar means, by what there is with the names in it:
// the things it may stand for, and whether the only one may be done without
// asking. A page is shown by a part of its name; a session starts only where
// the words name the place in full, and ask for it.

import type { AppCommand } from '../../common/shortcuts/app-commands';
import { shortName } from '../manage/confirm-text';
import { CLI_NAMES } from '../session-starts';
import { agentsCalled } from './agent-names';
import type { Finder, Thing } from './find';
import { read, type Kind, type Reading, type Said } from './grammar';
import { TABS } from './places';
import type { VoiceSessions } from './voice-sessions';
import { plain } from './words';

export type Start = Parameters<VoiceSessions['empty']>[0];
/** What a command may have meant, ready to be done: the app's words for it, and the name of what it is done on, which others may have written. */
export type Doable = { action: string; name: string; where: string; at?: number } & ({ opens: AppCommand } | { starts: Start });

export interface Meaning {
  /** What it may mean, the likeliest first; none when nothing is called so. */
  found: readonly Doable[];
  /** The only one found may be done at once. */
  isClear: boolean;
  /** With none found, what is nearly called so. */
  near: readonly Doable[];
  /** More was said than the name of what is near: "a session in Girasole to fix the links". Done as it is, the rest would be lost. */
  saysMore: boolean;
  /** With none at all, why. */
  why: string;
}

export interface MeaningDeps {
  finder: Pick<Finder, 'find' | 'projects'>;
  /** The project the user is in, or the one of the session in front of them. */
  projectInFront: () => Promise<string | null>;
}

/** 'sure': the words say just this. 'likely': a part of its name. 'near': only to ask about. */
type Meant = Record<'sure' | 'likely' | 'near', Doable[]>;

const none = (): Meant => ({ sure: [], likely: [], near: [] });
const sure = (...doables: Doable[]): Meant => ({ ...none(), sure: doables });
const keyOf = (doable: Doable): string => JSON.stringify('opens' in doable ? doable.opens : doable.starts);
const once = (doables: readonly Doable[]): Doable[] => [...new Map(doables.map((doable) => [keyOf(doable), doable])).values()];

export const goTo = ({ name, where, at, opens }: Thing): Doable => ({ action: 'Go to', name, where, ...(at && { at }), opens });

async function named({ finder }: MeaningDeps, { kind, name }: { kind?: Kind; name: Said }, here: string | null): Promise<Meant> {
  const { same, part, near } = await finder.find({ names: name.names, kinds: kind ? [kind] : ['project', 'session'], projectId: here });
  // With nothing that says it is a name, a part of one is only asked about.
  return { sure: same.map(goTo), likely: kind ? part.map(goTo) : [], near: (kind ? near : part).map(goTo) };
}

/** The same thing in the project that is named, or in the one in front of the user; with neither, each project is a choice. */
async function inProject({ finder }: MeaningDeps, project: Said | undefined, here: string | null, of: (project: Thing) => Doable): Promise<Meant> {
  if (!project) {
    const projects = finder.projects();
    const front = projects.find(({ id }) => id === here);
    return sure(...(front ? [front] : projects).map(of));
  }
  const { same, part, near } = await finder.find({ names: project.names, kinds: ['project'], projectId: here });
  return project.isExact ? sure(...same.map(of)) : { sure: same.map(of), likely: part.map(of), near: near.map(of) };
}

/** A new session, of the CLI and the agent that were said. */
function startIn({ cli }: Reading & { do: 'start' }, agent: { id: string; name: string } | null) {
  return ({ id, name }: Thing): Doable => ({
    action: ['New', ...(cli ? [CLI_NAMES[cli]] : []), 'session', ...(agent ? [`with “${shortName(agent.name)}”`] : []), 'in'].join(' '),
    name,
    where: '',
    starts: { project: id, ...(cli && { cli }), ...(agent && { agent: agent.id }) },
  });
}

/** An agent named in part, or nearly, makes what is meant no surer than that. */
async function startOfAgent(deps: MeaningDeps, reading: Reading & { do: 'start' }, names: readonly string[], here: string | null): Promise<Meant> {
  const { same, part, near } = agentsCalled(names);
  const of = async (agents: typeof same): Promise<Meant[]> => Promise.all(agents.map((agent) => inProject(deps, reading.project, here, startIn(reading, agent))));
  const [whole, partly, nearly] = await Promise.all([of(same), of(part), of(near)]);
  return {
    sure: whole.flatMap((meant) => meant.sure),
    likely: [...whole.flatMap((meant) => meant.likely), ...partly.flatMap((meant) => [...meant.sure, ...meant.likely])],
    near: [...[...whole, ...partly].flatMap((meant) => meant.near), ...nearly.flatMap((meant) => [...meant.sure, ...meant.likely, ...meant.near])],
  };
}

async function meantBy(deps: MeaningDeps, reading: Reading, here: string | null): Promise<Meant> {
  switch (reading.do) {
    case 'place':
      return sure({ action: reading.place.isAction ? reading.place.label : `Open ${reading.place.label}`, name: '', where: '', opens: reading.place.command });
    case 'start':
      return reading.agent ? startOfAgent(deps, reading, reading.agent.names, here) : inProject(deps, reading.project, here, startIn(reading, null));
    case 'tab':
      return inProject(deps, reading.project, here, ({ id, name }) => ({
        action: `Open ${TABS[reading.tab].label} of`,
        name,
        where: '',
        opens: { kind: 'project', projectId: id, tab: reading.tab },
      }));
    case 'go':
      return named(deps, reading, here);
  }
}

/** The name a reading is about: an agent's, where one is said. */
function nameIn(reading: Reading): Said | undefined {
  if (reading.do === 'go') return reading.name;
  return reading.do === 'start' && reading.agent ? reading.agent : reading.project;
}

/** Whether the words taken for a name are more than a name nearly said: a word that was heard as two is still one. */
function isMoreThan(near: readonly Doable[], reading: Reading): boolean {
  const { names } = nameIn(reading) ?? { names: [] };
  const fewest = Math.min(...names.map((name) => name.split(' ').length));
  return near.every(({ name }) => fewest > plain(name).split(' ').length + 1);
}

/** Why nothing was found, by the readings with the fewest words around them. */
function whyNone(tries: readonly (readonly Reading[])[]): string {
  if (tries.flat().some((reading) => ((reading.do === 'start' && !reading.agent) || reading.do === 'tab') && !reading.project)) return 'There is no project to do it in.';
  // The name that was said, where the words say that it is one.
  const said = tries
    .toReversed()
    .flat()
    .map(nameIn)
    .find((name) => name && !name.isExact);
  return said ? `Nothing was found by the name "${String(said.names.at(-1))}".` : 'That is no command I know.';
}

/**
 * The words just as they were said come first, and the others only while nothing
 * is called so. When what was said is a part of a name, and with fewer words
 * just the name of something else, both are found.
 */
function foundIn(all: readonly Meant[]): { found: Doable[]; isWhole: boolean } {
  const likely: Doable[] = [];
  for (const meant of all) {
    if (meant.sure.length) return { found: once([...likely, ...meant.sure]), isWhole: true };
    likely.push(...meant.likely);
  }
  return { found: once(likely), isWhole: false };
}

/** What a sentence means; for one that is no command, that it is none. */
export async function meaningOf(text: string, deps: MeaningDeps): Promise<Meaning> {
  const { tries, isQuestion } = read(text);
  const here = tries.length ? await deps.projectInFront() : null;
  const all = await Promise.all(
    tries.map(async (readings) => {
      const meant = await Promise.all(
        readings.map(async (reading) => {
          const by = await meantBy(deps, reading, here);
          return { ...by, saysMore: isMoreThan(by.near, reading) };
        }),
      );
      return {
        sure: meant.flatMap((each) => each.sure),
        likely: meant.flatMap((each) => each.likely),
        near: meant.flatMap((each) => each.near),
        saysMore: meant.every((each) => each.saysMore),
      };
    }),
  );
  const { found, isWhole } = foundIn(all);
  const starts = found.some((doable) => 'starts' in doable);
  const { near, saysMore } = all.findLast((tried) => tried.near.length > 0) ?? { near: [], saysMore: false };
  return { found, isClear: !starts || (isWhole && !isQuestion), near: once(near), saysMore, why: whyNone(tries) };
}
