// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the user says to have a task thought through before anything is done, or
// to have its plan otherwise, in Italian and in English. Unlike a decision
// (vocabulary.ts) the rest of the sentence is free: it is the task, or the
// change, and goes to whoever thinks as it was said. None of it is a yes.

import { keysOf } from '../../common/unknown-values';
import type { WorkChoice } from '../../../shared/src/settings-work';
import { AROUND, BEFORE, past, phrases, plain, skip, type Words } from './words';

export type PlanWords =
  /** `hasTask`: something was said besides the wish to think. */
  | { wants: 'think'; hasTask: boolean }
  | { wants: 'think-with'; provider: WorkChoice['provider'] }
  | { wants: 'change' };

/** Wherever they are in the sentence: they are said to who listens, and to nobody else. */
const ANYWHERE = phrases(
  'aiutami a ragionare', 'aiutami a ragionarci', 'aiutami a pensare', 'aiutami a pensarci', 'aiutami a pianificare', 'ragioniamo', 'ragioniamoci', 'ragiona con me',
  'help me think', 'help me reason', 'help me plan', 'let\'s think', 'think it through with me',
);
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
const OF_A_PLAN = new Set('piano passo passi passaggio passaggi plan step steps invece instead'.split(' '));

const AGAIN_WITH = phrases(
  'rifallo con', 'rifai il piano con', 'rifai il ragionamento con', 'ragiona con', 'ragionaci con', 'fallo ragionare a', 'fai ragionare',
  'think again with', 'think it through with', 'think with', 'redo it with', 'redo the plan with', 'make the plan with',
);
const PROVIDERS: Readonly<Record<WorkChoice['provider'], readonly Words[]>> = {
  local: phrases('il modello locale', 'modello locale', 'the local model', 'local model'),
  claude: phrases('Claude Code', 'Claude', 'Cloud Code'), codex: phrases('Codex', 'Codecs'), opencode: phrases('OpenCode', 'Open Code'),
};

/** Without any of these before it. */
function without(words: Words, of: readonly Words[]): Words {
  const next = past(words, of);
  return next?.length ? without(next, of) : next ?? words;
}

/** The words before one of the phrases, wherever it is, and after it. */
function around(words: Words, of: readonly Words[]): Words | null {
  for (let at = 0; at < words.length; at += 1) {
    const after = past(words.slice(at), of);
    if (after) return [...words.slice(0, at), ...after];
  }
  return null;
}

function providerIn(words: Words): WorkChoice['provider'] | null {
  const named = past(words, AGAIN_WITH);
  if (!named) return null;
  return keysOf(PROVIDERS).find((provider) => {
    const after = past(named, PROVIDERS[provider]);
    return after !== null && skip(after, phrases(...AROUND)).length === 0;
  }) ?? null;
}

/** What is left once every wish to think is taken out. */
function taskIn(words: Words): Words | null {
  const rest = around(words, ANYWHERE) ?? past(words, FIRST);
  if (!rest) return null;
  const left = without(rest, [...ASKED, ...LINKS]);
  return taskIn(left) ?? left;
}

/** `hasPlan`: there is a plan on the screen that can still change. */
export function planWordsIn(said: string, hasPlan: boolean): PlanWords | null {
  const words = without(plain(said).split(' '), ASKED);
  const provider = providerIn(words);
  if (provider) return { wants: 'think-with', provider };
  const task = taskIn(words);
  if (task) return { wants: 'think', hasTask: task.length > 0 };
  const isChange = past(words, CHANGE)?.length || (past(words, MAYBE_CHANGE) && words.some(word => OF_A_PLAN.has(word)));
  return hasPlan && isChange ? { wants: 'change' } : null;
}
