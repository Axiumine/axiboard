// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the user says to have a task thought through before anything is done, or
// to have its plan otherwise, in Italian and in English. Unlike a decision
// (vocabulary.ts) the rest of the sentence is free: it is the task, or the
// change, and goes to whoever thinks as it was said. None of it is a yes.

import type { WorkChoice } from '../../../shared/src/settings-work';
import { AROUND, BEFORE, hasAny, past, phrases, plain, skip, without, type Words } from './words';

export type PlanWords =
  /** `hasTask`: it was said what to think about: "how is it best done?" does not. */
  | { wants: 'think'; hasTask: boolean }
  | { wants: 'think-with'; provider: WorkChoice['provider'] }
  | { wants: 'change' }
  /** It may be for the plan on the board or for the one of the project: only the user knows. */
  | { wants: 'which-plan' };

/** A plan on the screen that can still change: what it asks the user, and the projects there are, by name. */
export interface OnBoard { questions: readonly string[]; projects: readonly string[] }

/** Wherever they are in the sentence: they are said to who listens, and to nobody else. */
const ANYWHERE = phrases(
  'aiutami a ragionare', 'aiutami a ragionarci', 'aiutami a pensare', 'aiutami a pensarci', 'aiutami a pianificare', 'ragioniamo', 'ragioniamoci', 'ragiona con me',
  'help me think', 'help me reason', 'help me plan', 'let\'s think', 'think it through with me',
);
/** What is said to someone else, or was: a wish to think after any form of these is no wish of the user's. */
const SAYING = new Set([
  'dire dico dici dice diciamo dite dicono dica dicano dicendo dicevo dicevi diceva dicevano diro dirai dira diremo diranno direi direbbe disse dissi dissero detto detta detti dette',
  'dirgli dirglielo dirle dirlo dirmi dirti dirci dirvi digli diglielo dille dillo dilla dimmi dimmelo dicci ditegli ditele ditelo',
  'chiesto chiesta chiesti chieste tell tells telling told ask asks asked asking say says saying said',
].join(' ').split(' '));
const ASKING = /^chied/u;
/** These are of any task ("devo scrivere i test"): they say something only with whom, or what, after them; and the others only with whom. */
const WRITING = /^(?:scriv|scritto|rispond|risposto|mand|invi|comunic|writ|wrote|repl[yi]|send|sent$)/u;
const WITH_WHOM = new Set(['di', 'sapere', 'messaggio', 'message']);
const TO_WHOM = new Set('a ad al allo alla all ai agli alle to'.split(' '));
const WHAT = new Set(['che', 'that']);
/** "Di'" and "dì" lose their sign as words, and are then the "di" of any sentence: this is said for them. */
const SAY = /(?<!\p{L})d(?:i['’]|ì)(?!\p{L})/giu;
function isSaying(words: Words): boolean {
  return words.some((word, at) => {
    const isFollowedBy = (these: ReadonlySet<string>): boolean => words.slice(at + 1, at + 2).some(next => these.has(next));
    if (SAYING.has(word) || ASKING.test(word)) return true;
    return isFollowedBy(TO_WHOM) ? WITH_WHOM.has(word) || WRITING.test(word) : WRITING.test(word) && isFollowedBy(WHAT);
  });
}

/** Only as the beginning: "di' alla sessione di fare un piano" is for the session. */
const FIRST = phrases(
  'ragiona', 'ragiona prima', 'prima ragiona', 'ragionaci', 'prima di agire', 'prima di fare qualsiasi cosa', 'pensaci', 'pensaci bene', 'fai un piano', 'fammi un piano', 'prepara un piano', 'preparami un piano',
  'think first', 'think about', 'think through', 'think it through', 'before you act', 'before acting', 'before doing anything', 'before you do anything', 'make a plan', 'make me a plan', 'prepare a plan', 'draw up a plan',
);
const ASKED = phrases(...AROUND, ...BEFORE, 'puoi', 'vorrei che', 'adesso', 'ora', 'can you', 'could you', 'now');
/** Between the wish and the task: "un piano per rifare la pagina". */
const LINKS = phrases('per', 'su', 'di', 'come', 'e', 'to', 'for', 'about', 'on', 'how to', 'and', 'it', 'through', 'with', 'con me');

const CHANGE = phrases('cambia', 'modifica', 'correggi', 'change', 'modify', 'adjust');
/** These are said of many things: of the plan, when its words are there too. */
const MAYBE_CHANGE = phrases('aggiungi', 'usa', 'metti', 'sostituisci', 'sposta', 'unisci', 'dividi', 'fai', 'add', 'use', 'put', 'replace', 'move', 'merge', 'split', 'swap');
const OF_ANY_PLAN = phrases('piano', 'plan', 'invece', 'instead');
/** Only a plan on the board has these, and only the plan of a project has the others. */
const OF_THE_BOARD = phrases('passo', 'passi', 'passaggio', 'passaggi', 'step', 'steps', 'lavagna', 'board');
const OF_A_PROJECT = phrases('todo', 'todos', 'a to do', 'the to do', 'to dos', 'fase', 'fasi', 'phase', 'phases', 'progetto', 'progetti', 'project', 'projects');

/** They answer what the board asks: the first always, the others with a word of the question. */
const ANSWER = phrases('rispondo', 'la risposta è', 'la mia risposta è', 'alla domanda', 'alla prima domanda', 'alla seconda domanda', 'the answer is', 'my answer is', 'to the question');
const USE = phrases('usa', 'usiamo', 'use', 'let\'s use');
/** As short as this a word is in any question. */
const LEAST = 4;

const AGAIN_WITH = phrases(
  'rifallo con', 'rifai il piano con', 'rifai il ragionamento con', 'ragiona con', 'ragionaci con', 'fallo ragionare a', 'fai ragionare',
  'think again with', 'think it through with', 'think with', 'redo it with', 'redo the plan with', 'make the plan with',
);
const PROVIDERS: readonly (readonly [provider: WorkChoice['provider'], names: readonly Words[]])[] = [
  ['local', phrases('il modello locale', 'modello locale', 'the local model', 'local model')],
  ['claude', phrases('Claude Code', 'Claude', 'Cloud Code')], ['codex', phrases('Codex', 'Codecs')], ['opencode', phrases('OpenCode', 'Open Code')],
];

/** Words that only ask how, or point at what was said before: with nothing else, nobody knows what the task is. */
const POINTS = new Set([
  'come cosa che qual quale e il lo la l un una di a da per mi ci ti te secondo modo maniera strada migliore miglior meglio conviene converrebbe si puo posso possiamo potremmo potrei devo dovrei dobbiamo dovremmo sarebbe',
  'fare farlo farla farli faccio facciamo faresti faremmo fai tu io noi questo questa questi quello quella cio cosi consigli consiglieresti suggerisci proponi procedere procediamo procederesti affrontarlo affrontarla dove iniziare cominciare partire prima poi ora adesso',
  'how what which where is s the a best better right good way to do does done doing it this that these those should would could can i we you go going about approach proceed start begin from handle tackle be of suggest recommend first now',
].join(' ').split(' '));

/** The words before a wish to think, wherever it is, and after it; null with none, or one that was told to someone. */
function aroundWish(words: Words): Words | null {
  for (let at = 0; at < words.length; at += 1) {
    const after = past(words.slice(at), ANYWHERE);
    const before = words.slice(0, at);
    if (after) return isSaying(before) ? null : [...before, ...after];
  }
  return null;
}

function providerIn(words: Words): WorkChoice['provider'] | null {
  const named = past(words, AGAIN_WITH);
  if (!named) return null;
  return PROVIDERS.find(([, names]) => {
    const after = past(named, names);
    return after !== null && skip(after, phrases(...AROUND)).length === 0;
  })?.[0] ?? null;
}

/** What is left once every wish to think is taken out. */
function taskIn(words: Words): Words | null {
  const rest = aroundWish(words) ?? past(words, FIRST);
  if (!rest) return null;
  const left = without(rest, [...ASKED, ...LINKS]);
  return taskIn(left) ?? left;
}

/** Whether it answers one of the questions of the board. */
function isAnswer(words: Words, questions: readonly string[]): boolean {
  if (questions.length > 0 && past(words, ANSWER)) return true;
  const asked = new Set(questions.flatMap(question => plain(question).split(' ')).filter(word => word.length >= LEAST && !POINTS.has(word)));
  return past(words, USE)?.some(word => asked.has(word)) === true;
}

/** Which plan is to change; null when it is not the one on the board. That one is written again whole: never by guess. */
function changeOf(words: Words, { questions, projects }: OnBoard): PlanWords | null {
  const isForBoard = isAnswer(words, questions) || hasAny(words, OF_THE_BOARD);
  const isChange = past(words, CHANGE)?.length || (past(words, MAYBE_CHANGE) && hasAny(words, OF_ANY_PLAN));
  if (!isChange && !(isForBoard && past(words, [...MAYBE_CHANGE, ...ANSWER, ...USE]))) return null;
  const isForProject = hasAny(words, [...OF_A_PROJECT, ...phrases(...projects)]);
  if (isForBoard === isForProject) return { wants: 'which-plan' };
  return isForBoard ? { wants: 'change' } : null;
}

/** `onBoard`: null with no plan there, or one that cannot change any more. */
export function planWordsIn(said: string, onBoard: OnBoard | null): PlanWords | null {
  const words = without(plain(said.replace(SAY, ' dire ')).split(' '), ASKED);
  const provider = providerIn(words);
  if (provider) return { wants: 'think-with', provider };
  const task = taskIn(words);
  if (task) return { wants: 'think', hasTask: task.some(word => !POINTS.has(word)) };
  return onBoard && changeOf(words, onBoard);
}
