// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { router } from 'expo-router';
import { useState, type RefObject } from 'react';

import type { CodeEditorHandle } from '@/components/files/CodeEditor';
import type { CodeAction, FileSymbol, SymbolAt } from '@/editor/bridge';
import type { FileSource } from '@/files/file-source';
import { request, useCapability } from '@/store/connection';
import { DEVICE } from '@/shell/words';
import type { CodePlace, CodePlaces, CodeRenameAnswer, CodeSymbolAnswer } from '@axiboard/shared/remote/dto-code';

/** What is over the editor: the sheet of a name, a list, a field or a word of why not. */
export type CodePanel =
  | { kind: 'symbol'; at: SymbolAt; answer: CodeSymbolAnswer | null }
  | { kind: 'places'; title: string; found: CodePlaces }
  | { kind: 'symbols'; symbols: FileSymbol[] }
  | { kind: 'line' }
  | { kind: 'rename'; at: SymbolAt }
  | { kind: 'files'; at: SymbolAt; name: string; answer: CodeRenameAnswer }
  | { kind: 'message'; title: string; text: string };

export type CodeFile = {
  source: FileSource;
  editor: RefObject<CodeEditorHandle | null>;
  /** The editor holds text that is not saved. */
  dirty: boolean;
  /** The version of the saved file shown. */
  version?: string;
  /** The file was written on the computer: read it again. */
  reload: () => void;
};

const NEEDS_NAME = { kind: 'message', title: 'No name chosen', text: 'Press and hold a name, or put the cursor on one, then try again.' } as const;
const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Why the computer cannot be asked about this file; '' when it can. */
function whyNot(source: FileSource, supported: boolean): string {
  if (source.kind !== 'project') return 'Definitions and usages are for the files of a project.';
  return supported ? '' : `Update Axiboard on the computer to find definitions and usages from this ${DEVICE}.`;
}

/**
 * Code intelligence over the editor: what a pressed name is (from the computer's language server, or its code
 * graph), where it is defined and used, its rename; and the file's symbols and Go to line, which the page does.
 */
export function useCodeIntel({ source, editor, dirty, version, reload }: CodeFile) {
  const [panel, setPanel] = useState<CodePanel | null>(null);
  const supported = useCapability('get-code-symbol');
  // A computer of this version shows the files outside the projects too, and makes them on a yes.
  const showsAll = useCapability('set-file-line-ends');
  const refused = whyNot(source, supported);
  const root = source.kind === 'project' ? source.root : '';
  const path = source.kind === 'project' ? source.path : '';
  const fail = (title: string, text: string) => setPanel({ kind: 'message', title, text });

  const look = async (at: SymbolAt): Promise<CodeSymbolAnswer> => {
    if (refused) return { ok: true, note: refused };
    const text = dirty ? await editor.current?.getText() : undefined;
    return request('get-code-symbol', [root, path, { ...at, text }]);
  };

  /** A place: in this file the cursor goes there, another file opens at its line. */
  const open = (place: CodePlace) => {
    setPanel(null);
    if (place.root === root && place.relativePath === path) editor.current?.goTo(place.line, place.character);
    else router.push({ pathname: '/file', params: { root: place.root, path: place.relativePath, line: String(place.line + 1) } });
  };

  const places = (title: string, found: CodePlaces) => {
    const [only] = found.places;
    if (found.places.length === 1 && !found.outside && title === 'Definition') open(only!);
    else setPanel({ kind: 'places', title, found });
  };

  /** Asks about `at`, then shows the sheet or goes straight to what `action` names. */
  const ask = async (action: 'menu' | 'definition' | 'usages', at: SymbolAt) => {
    if (action === 'menu') setPanel({ kind: 'symbol', at, answer: null });
    try {
      const answer = await look(at);
      if (!answer.ok) return fail(at.word, answer.error || 'The computer could not say.');
      const found = action === 'definition' ? answer.definitions : answer.usages;
      if (action === 'menu') setPanel((now) => (now?.kind === 'symbol' && now.at === at ? { kind: 'symbol', at, answer } : now));
      else if (found && found.places.length + found.outside > 0) places(action === 'definition' ? 'Definition' : `Usages of ${at.word}`, found);
      else fail(at.word, answer.note || (action === 'definition' ? 'No definition found.' : 'No usages found.'));
    } catch (error) {
      fail(at.word, reason(error));
    }
  };

  const startRename = (at: SymbolAt) => {
    if (refused) fail('Rename symbol', refused);
    else if (dirty) fail('Save the file first', 'A rename is made on the computer, on the saved files. Save this one, then rename.');
    else setPanel({ kind: 'rename', at });
  };

  /** Without a token: the list of files to confirm. With it: the rename made. */
  const rename = async (at: SymbolAt, name: string, token?: string) => {
    if (!name || name === at.word || !version) return;
    try {
      const answer = await request('rename-code-symbol', [root, path, { line: at.line, character: at.character, name, version, token, ...(showsAll ? { outside: true } : {}) }]);
      if (!answer.ok) fail('Rename failed', answer.error || 'The computer could not rename.');
      else if (!answer.applied) setPanel({ kind: 'files', at, name, answer });
      else {
        setPanel(null);
        reload();
      }
    } catch (error) {
      fail('Rename failed', reason(error));
    }
  };

  const symbols = async () => {
    try {
      const list = (await editor.current?.symbols()) ?? [];
      if (list.length) setPanel({ kind: 'symbols', symbols: list });
      else fail('Go to symbol', 'No symbols in this file.');
    } catch (error) {
      fail('Go to symbol', reason(error));
    }
  };

  /** A command: a key or a press in the editor, or the palette (with no name yet). */
  const run = async (action: CodeAction, at?: SymbolAt | null) => {
    if (action === 'symbols') return symbols();
    if (action === 'line') return setPanel({ kind: 'line' });
    const name = at === undefined ? await editor.current?.symbolAt().catch(() => null) : at;
    if (!name) return setPanel(NEEDS_NAME);
    if (action === 'rename') return startRename(name);
    return ask(action, name);
  };

  const goToLine = (line: number) => editor.current?.goTo(line - 1);

  return { panel, run, close: () => setPanel(null), open, places, startRename, rename, goToLine };
}

export type CodeIntel = ReturnType<typeof useCodeIntel>;
