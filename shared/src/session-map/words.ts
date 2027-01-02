// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the cards of the session map say, the same in the three apps and in what is exported.
import { ROW_STATE_WORDS } from '../session-state-word';
import type { SeenRoot } from './filters';
import type { MapOrigin, MapQuestion, MapSession, MapThing } from './types';

/** The words only an app has: how long ago, the name of a CLI, a size. */
interface MapWords {
  ago(at: number): string;
  cli(cli: string): string;
  bytes(bytes: number): string;
}

const VEILED = 'Hidden by the filters';
const LOST = 'Deleted session';
const OUTCOMES: Readonly<Record<MapQuestion['outcome'], string>> = { waiting: 'waiting', answered: 'answered', failed: 'no answer' };
const ORIGINS: Readonly<Record<Exclude<MapOrigin['kind'], 'schedule' | 'app'>, string>> = { user: 'You', phone: 'You, by phone', voice: 'You, by voice', terminal: 'You, in the terminal' };

/** Who started the first session of a tree, on its left. */
function originName({ seen, isLost }: SeenRoot): string {
  const { origin, from } = seen.node.owner;
  if (isLost) return from?.title ?? LOST;
  const { kind, name } = origin;
  return kind === 'schedule' || kind === 'app' ? name : ORIGINS[kind];
}

/** The same in a sentence. */
function originSentence(root: SeenRoot): string {
  const name = originName(root);
  if (root.isLost) return root.seen.node.owner.from?.title ? `Started by ${name}, which is in no list any more` : 'Started by a session that was deleted';
  const { kind } = root.seen.node.owner.origin;
  if (kind === 'schedule') return `Started by the schedule ${name}`;
  return kind === 'app' ? `Started by ${name}` : `Started by ${name.replace('You', 'you')}`;
}

const counted = (count: number, one: string): string => `${count} ${one}${count === 1 ? '' : 's'}`;
const tokens = (context: number): string => `${Math.round(context / 1000)}k`;
const isSaid = (text: string | null | undefined | false): text is string => !!text;

/** Its agent, its track and its squad. */
const belongs = ({ agent, track, squad }: MapSession): string[] => [agent?.name ?? 'No agent', track, squad].filter(isSaid);

/** The last line of a session's card. */
function figures({ at, messages, context, pullRequest }: MapSession, words: MapWords): string[] {
  return [at !== null && words.ago(at), messages > 0 && counted(messages, 'msg'), context !== null && tokens(context), pullRequest !== null && `#${pullRequest}`].filter(isSaid);
}

/** All of a session in one line, as the exported list and who reads with their ears have it. */
function sessionFacts(session: MapSession, words: MapWords): string[] {
  const { state, cli, model, memory } = session;
  return [ROW_STATE_WORDS[state], ...belongs(session), [words.cli(cli), model].filter(isSaid).join(', '), ...figures(session, words), memory !== null && words.bytes(memory)].filter(isSaid);
}

const questionFacts = ({ outcome, at, cli }: MapQuestion, words: MapWords): string[] => [OUTCOMES[outcome], words.ago(at), words.cli(cli)];
const thingFacts = ({ note, at }: MapThing, words: MapWords): string[] => [note, at !== null && words.ago(at)].filter(isSaid);

export { VEILED, belongs, counted, figures, originName, originSentence, questionFacts, sessionFacts, thingFacts };
export type { MapWords };
