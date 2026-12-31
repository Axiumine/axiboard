// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The commands that are done at once, without a model: a new session, a place
// of the app, a project, a session, a file, a phase or a todo by its name. In
// Italian and in English, by tables as the decisions are (vocabulary.ts), and
// for a whole sentence only: one that has a command among other words is for
// the model, and with no model it does nothing.
//
// A sentence may be read in more ways than one, as a project may be called
// "Plan": all of them are given, and what there is by those names says which
// one was meant, or that the user must be asked (meaning.ts).

import { keysOf } from '../../common/unknown-values';
import type { Cli } from '../session-control-types';
import { afterName } from '../speech/wake';
import { agentCuts } from './agent-words';
import { ACTIONS, MADE, PLACES, TABS, type Place, type SaidTab } from './places';
import { AROUND, BEFORE, past, phrases, plain, skip, upTo, type Words } from './words';

/** What is found by its name. */
export type Kind = 'project' | 'session' | 'file' | 'phase' | 'todo';

/** A name as it was said, in each way its words can be cut. */
export interface Said {
  names: readonly string[];
  /** Nothing in the sentence says that it is a name: only something called just this is meant. */
  isExact?: true;
}

export type Reading =
  /** An empty session; without `project`, in the one in front. `agent`: the name of the agent it is a session of. */
  | { do: 'start'; cli?: Cli; project?: Said; agent?: Said }
  | { do: 'place'; place: Place; project?: never }
  /** A tab; without `project`, of the one in front. */
  | { do: 'tab'; tab: SaidTab; project?: Said }
  /** Without a kind, a project or a session. */
  | { do: 'go'; kind?: Kind; name: Said };

export interface Sentence {
  /**
   * The ways to read the words just as they were said, then those without the
   * last thing said around them, and so on: a project may be called "Grazie", so
   * a "grazie" is taken off only when nothing is found with it.
   */
  tries: readonly (readonly Reading[])[];
  /** "A new session?", with no "can you": it asks for nothing, or not surely. */
  isQuestion: boolean;
}

/** Longer than this it is a speech. */
const MAX_CHARS = 160;
const MAX_NAME_WORDS = 12;
const CUT = [/\.{2}/u, /[,\-–—]\s*$/u];
/** A voice that trails off, or was cut. A "?" is none: "can you open Settings?". */
export const wasCut = (text: string): boolean => CUT.some((sign) => sign.test(text));

// --- The words of the tables ---

const each = (first: readonly string[], second: readonly string[]): string[] => first.flatMap((one) => second.map((two) => `${one} ${two}`));

const FIRST = phrases(...AROUND, ...BEFORE, 'adesso', 'ora', 'now');
const LAST = phrases(...AROUND, 'adesso', 'ora', 'subito', 'now', 'right now');
/** A request, for all its question mark. */
const CAN_YOU = ['puoi', 'mi puoi', 'potresti', 'mi potresti', 'can you', 'could you', 'would you'];
const POLITE = phrases(...CAN_YOU, 'vorrei', 'voglio', 'mi', 'I want to', "I'd like to", 'I would like to', "let's");
const OPEN = ['apri', 'aprimi', 'apri pure', 'aprire', 'aprirmi', 'open', 'open up'];
const MAKE = ['crea', 'creami', 'creare', 'avvia', 'avviami', 'avviare', 'inizia', 'iniziare', 'fai', 'fammi', 'lancia', 'start', 'begin', 'create', 'make', 'launch'];
const START = phrases(...OPEN, ...MAKE);
const GO = phrases(
  ...OPEN,
  'vai',
  'vai pure',
  'andiamo',
  'andare',
  'portami',
  'porti',
  'portarmi',
  'passa',
  'passare',
  'torna',
  'tornare',
  'spostati',
  'go',
  'go back',
  'take me',
  'bring me',
  'switch',
  'jump',
  'mostra',
  'mostrami',
  'mostri',
  'mostrare',
  'mostrarmi',
  'fammi vedere',
  'fai vedere',
  'vedere',
  'visualizza',
  'show',
  'show me',
  'let me see',
  'see',
  'display',
);
const ARTICLES = phrases('il', 'lo', 'la', 'l', 'i', 'gli', 'le', 'al', 'allo', 'alla', 'all', 'ai', 'agli', 'alle', 'a', 'ad', 'nel', 'nella', 'nello', 'nei', 'in', 'su', 'sul', 'sulla', 'the', 'to', 'to the', 'into', 'into the', 'on the', 'my', 'to my');
/** Between a noun and the name after it: "la sessione di login", "the project called Girasole". */
const JOINS = phrases('di', 'del', 'dello', 'della', 'dell', 'dei', 'delle', 'chiamato', 'chiamata', 'che si chiama', 'of', 'of the', 'for', 'for the', 'called', 'named', 'about');
const OF = [...JOINS, ...phrases('in', 'nel', 'nello', 'nella', 'in the')];

const NOUNS: Readonly<Record<Kind, readonly Words[]>> = {
  project: phrases('progetto', 'project'),
  session: phrases('sessione', 'session'),
  file: phrases('file'),
  phase: phrases('fase', 'phase'),
  todo: phrases('todo', 'to do'),
};
const TAB = phrases('scheda', 'tab', 'pagina', 'page');
const AGENT = phrases('agente', 'agent');

const CLIS: Readonly<Record<Cli, readonly string[]>> = {
  claude: ['Claude', 'Claude Code', 'Claud', 'Clode', 'Cloud Code'],
  codex: ['Codex', 'Codecs', 'Code X'],
  opencode: ['OpenCode', 'Open Code'],
};
const CLI_SAID = keysOf(CLIS).flatMap((cli) => phrases(...CLIS[cli], ...each(['con', 'di', 'su', 'with', 'using', 'on'], CLIS[cli])).map((said) => ({ cli, said })));
const A = phrases('una', 'un', 'a', 'an');
const NEW = phrases('nuova', 'altra', 'vuota', 'new', 'another', 'empty', 'fresh');
const HERE = phrases('qui', 'here', ...each(['in', 'nel', 'per', 'for'], ['questo progetto', 'this project']));
const WHERE = phrases('in', 'nel', 'nello', 'nella', 'per', 'per il', 'su', 'sul', 'dentro', 'in the', 'on', 'on the', 'for', 'for the', 'inside');

const bySaid = (places: readonly Place[]): ReadonlyMap<string, Place> => new Map(places.flatMap((place) => place.said.map((said) => [plain(said), place] as const)));
const PLACE_SAID = bySaid(PLACES);
/** Whole, with the verb. */
const ACTION_SAID = bySaid([...ACTIONS, ...MADE.map((place) => ({ ...place, said: each(MAKE, place.said) }))]);

/** Without what may be said before a request. */
function begun(words: Words): Words {
  let left = words;
  for (let next = past(left, FIRST); next; next = past(left, FIRST)) left = next;
  return left;
}
/** As they are, then without what may be said after a request, a thing at a time from the last. */
function shorterAndShorter(words: Words): Words[] {
  const next = upTo(words, LAST);
  return [words, ...(next ? shorterAndShorter(next) : [])];
}
const isOneOf = (words: Words, of: readonly Words[]): boolean => past(words, of)?.length === 0;

// --- The words of a name ---

/** The same name with and without an article. */
function namesIn(words: Words): Words[] {
  const all = [words, skip(words, ARTICLES)].filter((name) => name.length > 0 && name.length <= MAX_NAME_WORDS);
  return [...new Map(all.map((name) => [name.join(' '), name])).values()];
}
const said = (names: readonly Words[]): string[] => [...new Set(names.map((name) => name.join(' ')))];

/** What a noun gives the name of, before it ("progetto Girasole") or after it ("the Girasole project"); none when it stands alone. */
function namedBy(noun: readonly Words[], words: Words): Words[] {
  return namesIn(words).flatMap((name) => {
    const [after, before] = [past(name, noun), upTo(name, noun)];
    return [...(after ? [...namesIn(after), ...namesIn(skip(after, JOINS))] : []), ...(before ? namesIn(before) : [])];
  });
}

/** The project that is named, with the noun or without. */
function projectIn(words: Words): Said | null {
  if (namesIn(words).some((name) => isOneOf(name, NOUNS.project))) return null;
  const named = namedBy(NOUNS.project, words);
  const names = said(named.length ? named : namesIn(words));
  return names.length ? { names } : null;
}

// --- A new session ---

interface Piece {
  is: 'a' | 'new' | 'noun' | Cli;
  left: Words;
}

function pieceOf(words: Words): Piece | null {
  const cli = CLI_SAID.find(({ said: named }) => past(words, [named]));
  if (cli) return { is: cli.cli, left: words.slice(cli.said.length) };
  for (const [is, of] of [
    ['a', A],
    ['new', NEW],
    ['noun', NOUNS.session],
  ] as const) {
    const left = past(words, of);
    if (left) return { is, left };
  }
  return null;
}

/** "Una nuova sessione Codex": its CLI, and the words after it. Null for what is no new session: "la sessione Codex" is one there is. */
function newSession(words: Words, hasVerb: boolean): { cli: Cli | undefined; left: Words } | null {
  const pieces: Piece['is'][] = [];
  let left = words;
  for (let piece = pieceOf(left); piece; piece = pieceOf(left)) {
    pieces.push(piece.is);
    left = piece.left;
  }
  const [cli, ...others] = pieces.filter((is) => is !== 'a' && is !== 'new' && is !== 'noun');
  const isNew = pieces.includes('new') || (hasVerb && pieces.includes('a'));
  return isNew && !others.length && pieces.filter((is) => is === 'noun').length === 1 ? { cli, left } : null;
}

/** "In Girasole con Codex": the CLI said last, and the project before it. "In Codex" says which CLI alone. */
function withCliLast(inside: Words, exactly: Pick<Said, 'isExact'>): Reading | null {
  const last = CLI_SAID.find(({ said: named }) => upTo(inside, [named]));
  if (!last) return null;
  if (isOneOf(inside, [last.said])) return { do: 'start', cli: last.cli };
  const project = projectIn(inside.slice(0, -last.said.length));
  return project && { do: 'start', cli: last.cli, project: { ...project, ...exactly } };
}

/** In the project that is named, after which its CLI may still come: but one may be called just what was said, the CLI's name and all. `exactly`: as in "una nuova sessione Girasole", nothing says that it is one. */
function namedAs(start: Reading & { do: 'start' }, words: Words, exactly: Pick<Said, 'isExact'>): Reading[] {
  const project = projectIn(words);
  if (!project) return [];
  const reading = start.cli ? null : withCliLast(words, exactly);
  return reading ? [reading, { ...start, project: { ...project, isExact: true } }] : [{ ...start, project: { ...project, ...exactly } }];
}

/** "Con il Test writer": of an agent, here or in the project that is named. */
function startsAs(start: Reading & { do: 'start' }, left: Words): Reading[] {
  return agentCuts(left, WHERE).flatMap(({ agent, project: where }): Reading[] => {
    const names = said([...namesIn(agent), ...namedBy(AGENT, agent)]);
    // "Con Codex" says which CLI, and no agent's name.
    if (!names.length || CLI_SAID.some(({ said: cli }) => isOneOf(agent, [cli]))) return [];
    if (!where || isOneOf(where.words, HERE)) return [{ ...start, agent: { names } }];
    const project = projectIn(where.words);
    return project ? [{ ...start, agent: { names }, project: { ...project, ...(!where.isSaid && { isExact: true }) } }] : [];
  });
}

/** Where it opens: here, or in the project that is named. */
function startsIn({ cli, left }: { cli: Cli | undefined; left: Words }): Reading[] {
  const start = { do: 'start', ...(cli && { cli }) } as const;
  if (!left.length || isOneOf(left, HERE)) return [start];
  const inside = past(left, WHERE);
  return [...(inside ? namedAs(start, inside, {}) : namedAs(start, left, { isExact: true })), ...startsAs(start, left)];
}

// --- A place, or something by its name ---

function tabsIn(words: Words): Reading[] {
  const names = said(namesIn(words));
  /** After the word "tab", which says that it is one, as it is said with a project too. */
  const called = said(namedBy(TAB, words));
  return keysOf(TABS).flatMap((tab): Reading[] => {
    const { said: alone, saidOf = alone } = TABS[tab];
    const isAlone = alone.some((one) => names.includes(plain(one))) || phrases(...alone, ...saidOf).some((one) => said(namesIn(one)).some((name) => called.includes(name)));
    return [...(isAlone ? [{ do: 'tab', tab } as const] : []), ...projectsOf(words, phrases(...saidOf)).map((project) => ({ do: 'tab', tab, project }) as const)];
  });
}

/** "Il piano di Girasole", "Girasole's plan"; and "il piano Girasole", where nothing says that it is one. */
function projectsOf(words: Words, tab: readonly Words[]): Said[] {
  return namesIn(words).flatMap((name) => {
    // "La scheda Git di Girasole", "the Git tab of Girasole", "Girasole's Git tab".
    const [after, before] = [skip(past(skip(name, TAB), tab) ?? [], TAB), upTo(upTo(name, TAB) ?? name, tab) ?? []];
    const named = [past(after, OF), upTo(before, [['s']])].flatMap((project) => (project && projectIn(project)) ?? []);
    const bare = [after, before].flatMap((project) => projectIn(project) ?? []);
    return [...named, ...bare.map((project) => ({ ...project, isExact: true }) as const)];
  });
}

function goesTo(words: Words): Reading[] {
  // "Vai a": more was coming.
  if (!skip(words, ARTICLES).length) return [];
  const names = said(namesIn(words));
  const place = names.map((name) => PLACE_SAID.get(name)).find((found) => found);
  const named = keysOf(NOUNS)
    .map((kind) => ({ kind, names: said(namedBy(NOUNS[kind], words)) }))
    .filter(({ names: those }) => those.length > 0);
  return [...(place ? [{ do: 'place', place } as const] : []), ...tabsIn(words), ...named.map(({ kind, names: those }) => ({ do: 'go', kind, name: { names: those } }) as const), ...(names.length ? [{ do: 'go', name: { names, isExact: true } } as const] : [])];
}

/** Every way to read these words, all of them, as a command. */
function readingsOfWords(words: Words): Reading[] {
  const start = past(words, START);
  const go = past(words, GO);
  const session = newSession(start ?? words, start !== null);
  const action = ACTION_SAID.get(words.join(' '));
  return [...(action ? [{ do: 'place', place: action } as const] : []), ...(session ? startsIn(session) : []), ...(go ? goesTo(go) : [])];
}

/** Every way to read a whole sentence as a command; none when it is not one. */
export function read(sentence: string): Sentence {
  const text = (afterName(sentence) ?? sentence).normalize('NFKC');
  if (text.length > MAX_CHARS || wasCut(text)) return { tries: [], isQuestion: false };
  const said = begun(plain(text).split(' '));
  const tries = shorterAndShorter(begun(skip(said, POLITE)))
    .map(readingsOfWords)
    .filter((readings) => readings.length > 0);
  return { tries, isQuestion: text.includes('?') && !past(said, phrases(...CAN_YOU)) };
}
