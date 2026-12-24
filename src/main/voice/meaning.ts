// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a sentence of the grammar means, by what there is with the names in it:
// the things it may stand for, and whether the only one may be done without
// asking. A page is shown by a part of its name; a session starts only where
// the words name the place in full, and ask for it.

import type { AppCommand } from '../../common/shortcuts/app-commands';
import { CLI_NAMES } from '../session-starts';
import type { Finder, Thing } from './find';
import { read, type Kind, type Reading, type Said } from './grammar';
import { TABS } from './places';
import type { VoiceSessions } from './voice-sessions';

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
const once = (doables: readonly Doable[]): Doable[] => [...new Map(doables.map(doable => [keyOf(doable), doable])).values()];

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

async function meantBy(deps: MeaningDeps, reading: Reading, here: string | null): Promise<Meant> {
  switch (reading.do) {
    case 'place': return sure({ action: `Open ${reading.place.label}`, name: '', where: '', opens: reading.place.command });
    case 'start': return inProject(deps, reading.project, here, ({ id, name }) => ({
      action: ['New', ...(reading.cli ? [CLI_NAMES[reading.cli]] : []), 'session in'].join(' '), name, where: '', starts: { project: id, ...(reading.cli && { cli: reading.cli }) },
    }));
    case 'tab': return inProject(deps, reading.project, here, ({ id, name }) => ({
      action: `Open ${TABS[reading.tab].label} of`, name, where: '', opens: { kind: 'project', projectId: id, tab: reading.tab },
    }));
    case 'go': return named(deps, reading, here);
  }
}

/** Why nothing was found, by the readings with the fewest words around them. */
function whyNone(tries: readonly (readonly Reading[])[]): string {
  if (tries.flat().some(reading => (reading.do === 'start' || reading.do === 'tab') && !reading.project)) return 'There is no project to do it in.';
  // The name that was said, where the words say that it is one.
  const said = tries.toReversed().flat().map(reading => (reading.do === 'go' ? reading.name : reading.project)).find(name => name && !name.isExact);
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
  const all = await Promise.all(tries.map(async (readings) => {
    const meant = await Promise.all(readings.map(reading => meantBy(deps, reading, here)));
    return { sure: meant.flatMap(each => each.sure), likely: meant.flatMap(each => each.likely), near: meant.flatMap(each => each.near) };
  }));
  const { found, isWhole } = foundIn(all);
  const starts = found.some(doable => 'starts' in doable);
  return { found, isClear: !starts || (isWhole && !isQuestion), near: once(all.findLast(({ near }) => near.length > 0)?.near ?? []), why: whyNone(tries) };
}
