// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the language server says beside the text, as the desktop editor's tooltips: signature help while a call is written,
// and what a symbol is (hover) on a key. Both go when there is nothing more to say.
import { isList, isRecord } from '@axiboard/shared/is-record';
import { positionAt } from '@axiboard/shared/text-edits';
import { useEffect, useRef, useState } from 'react';
import { messageOf } from '../../ui/hooks';
import type { Caret } from './code-caret';
import { useCodeDialogs } from './code-dialogs';
import { hoverOf, signatureOf, type Signature } from './code-help';
import type { Joined } from './code-server';

interface AssistOn {
  readonly caret: Caret;
  readonly joined: Joined | null;
  readonly flush: (text: string) => void;
}

const MOVE_PAUSE_MS = 250;
/** As LSP numbers why signature help is asked for. */
const INVOKED = 1;
const TYPED = 2;
const MOVED = 3;

/** The joined server when it does this, else null. */
const serving = (joined: Joined | null, capability: string): Joined | null => (joined?.client.capabilities()[capability] ? joined : null);

function charactersOf(joined: Joined | null, name: 'triggerCharacters' | 'retriggerCharacters'): readonly unknown[] {
  const provider = joined?.client.capabilities()['signatureHelpProvider'];
  const list = isRecord(provider) ? provider[name] : [];
  return isList(list) ? list : [];
}

/** A question about the place of the cursor, to the joined server. */
function askAt({ caret, flush }: AssistOn, joined: Joined, method: string, extra: Record<string, unknown> = {}): Promise<unknown> {
  flush(caret.text);
  return joined.client.request(method, { textDocument: { uri: joined.uri }, position: positionAt(caret.text, caret.cursor), ...extra });
}

export interface SignatureHelp {
  readonly signature: Signature | null;
  readonly ask: () => void;
  readonly close: () => void;
  /** To the next of several signatures, or the one before. */
  readonly step: (by: 1 | -1) => void;
}

export function useSignature(on: AssistOn): SignatureHelp {
  const dialogs = useCodeDialogs();
  const [answer, setAnswer] = useState<unknown>(null);
  const [chosen, setChosen] = useState<number | null>(null);
  const turn = useRef(0);
  const signature = signatureOf(answer, chosen);
  const close = (): void => {
    turn.current += 1;
    setAnswer(null);
    setChosen(null);
  };
  const request = (triggerKind: number, failed: (error: unknown) => void): void => {
    const joined = serving(on.joined, 'signatureHelpProvider');
    if (!joined) return;
    const mine = ++turn.current;
    const context = { triggerKind, isRetrigger: signature !== null, ...(triggerKind === TYPED ? { triggerCharacter: on.caret.typed } : {}) };
    const take = (next: unknown): void => {
      if (mine === turn.current) setAnswer(next);
    };
    askAt(on, joined, 'textDocument/signatureHelp', { context }).then(take, failed);
  };
  // Run once for each move of the caret, with what is then there.
  const moved = useRef(() => {});
  const later = useRef<ReturnType<typeof setTimeout>>(undefined);
  moved.current = () => {
    clearTimeout(later.current);
    const { typed } = on.caret;
    const starts = charactersOf(on.joined, 'triggerCharacters').includes(typed) || (signature !== null && charactersOf(on.joined, 'retriggerCharacters').includes(typed));
    if (typed && starts) request(TYPED, () => undefined);
    else if (signature) later.current = setTimeout(() => request(MOVED, () => undefined), MOVE_PAUSE_MS);
  };
  useEffect(() => moved.current(), [on.caret]);
  useEffect(() => () => clearTimeout(later.current), []);
  const step = (by: 1 | -1): void => {
    if (signature) setChosen((signature.index - 1 + by + signature.count) % signature.count);
  };
  return { signature, ask: () => request(INVOKED, (error) => dialogs.notice(`Signature request failed: ${messageOf(error)}`, 'error')), close, step };
}

export interface Hover {
  /** Markdown; '' while there is none. */
  readonly text: string;
  readonly ask: () => void;
  readonly close: () => void;
}

export function useHover(on: AssistOn): Hover {
  const dialogs = useCodeDialogs();
  const [said, setSaid] = useState<{ text: string; at: Caret } | null>(null);
  const latest = useRef(on.caret);
  latest.current = on.caret;
  const ask = (): void => {
    const at = on.caret;
    const joined = serving(on.joined, 'hoverProvider');
    if (!joined) {
      dialogs.notice('No language server says anything here');
      return;
    }
    askAt(on, joined, 'textDocument/hover').then(
      (answer) => {
        const text = hoverOf(answer);
        if (latest.current !== at) return;
        if (text) setSaid({ text, at });
        else dialogs.notice('Nothing to say about this');
      },
      (error: unknown) => dialogs.notice(messageOf(error), 'error'),
    );
  };
  // It goes once the cursor moves.
  return { text: said && said.at === on.caret ? said.text : '', ask, close: () => setSaid(null) };
}
