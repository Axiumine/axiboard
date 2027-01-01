// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the editor knows of its code, as the desktop's editor: the language server (errors and warnings, suggestions,
// signature help, hover, going to symbols, renaming), the code graph where no server answers, the syntax errors of JSON,
// YAML and dotenv files, Format Document, and the counts beside functions and classes. The editor gives it its textarea
// and draws what it answers with CodeFrame and CodeStatus (code-frame.tsx); its keys go with the editor's.
//
//   const code = useCodeIntel({ file, opened, area, live, busy, about, eol, indentation, language, save, jumping });
//   useEditorActions({ …, more: [...tab.commands, ...code.commands] });   // their menu, palette and keys
//   <CodeFrame code={code}><CodeArea … marks={{ ...marks, signs: code.signs(marks.signs) }} /></CodeFrame>
//   <CodeStatus code={code} />
import type { LanguageName } from '@axiboard/shared/code-languages';
import type { IndentationSetting } from '@axiboard/shared/editor-text';
import { positionAt } from '@axiboard/shared/text-edits';
import type { LineSign, ScrollBoxRenderable, TextareaRenderable } from '@opentui/core';
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { useCopy } from '../../ui/clipboard';
import type { ViewTarget } from '../../ui/contract';
import { useShell } from '../../ui/hooks';
import { useTextKeys } from '../../ui/text-keys';
import { useTheme } from '../../ui/theme';
import { codeActions } from './code-actions';
import { useHover, useSignature, type Hover, type SignatureHelp } from './code-assist';
import { useCaret, type Caret } from './code-caret';
import { codeCommands } from './code-commands';
import { useCompletion, type Completion } from './code-complete';
import { declares, hintOf, useUsageHints, type SymbolCount, type UsageHints } from './code-hints';
import { useCodeDialogs } from './code-dialogs';
import { useTakenKeys } from './code-keys';
import { problemAt, problemSigns, serverProblems, syntaxProblems, type Problem } from './code-problems';
import { useLanguageServer, type LanguageServer } from './code-server';
import { refPath, type FileRef } from './document';
import type { EditorCommand } from './editor-commands';

interface CodeIntelOn {
  readonly file: FileRef;
  /** The file as it was read. */
  readonly opened: { readonly content: string };
  readonly area: RefObject<TextareaRenderable | null>;
  /** The textarea has the keyboard. */
  readonly live: boolean;
  /** The find bar, a preview or the comparison stands over the text: nothing here acts on it. */
  readonly busy: boolean;
  readonly about: ViewTarget;
  /** The line endings the file is saved with. */
  readonly eol: string;
  readonly indentation: IndentationSetting;
  /** The editor's language mode, which may be one chosen by hand. */
  readonly language: LanguageName;
  readonly save: () => Promise<unknown>;
  /** Called before the cursor jumps. */
  readonly jumping: () => void;
}

export interface CodeIntel {
  readonly commands: readonly EditorCommand[];
  /** The gutter's signs with the letters of the problems. */
  readonly signs: (marks: ReadonlyMap<number, LineSign>) => Map<number, LineSign>;
  readonly area: RefObject<TextareaRenderable | null>;
  readonly lines: readonly string[];
  readonly hints: readonly SymbolCount[];
  readonly completion: Completion;
  readonly signature: SignatureHelp;
  readonly hover: Hover;
  readonly hoverBox: RefObject<ScrollBoxRenderable | null>;
  readonly server: LanguageServer;
  readonly problems: readonly Problem[];
  /** The worst problem of the cursor's line, and who uses what it declares. */
  readonly problem: Problem | null;
  readonly hint: string;
}

/** As the desktop's editor waits before it checks a file's syntax. */
const CHECK_PAUSE_MS = 500;
const PAGE = 8;

/** The server's diagnostics while one is joined, else the file's syntax errors. */
function useProblems(path: string, language: LanguageName, { text }: Caret, { joined, diagnostics }: LanguageServer): readonly Problem[] {
  const [syntax, setSyntax] = useState<readonly Problem[]>([]);
  const checked = joined === null;
  useEffect(() => {
    if (!checked) return undefined;
    const timer = setTimeout(() => setSyntax(syntaxProblems(path, text, language)), CHECK_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [path, language, text, checked]);
  return useMemo(() => (checked ? syntax : serverProblems(diagnostics)), [checked, diagnostics, syntax]);
}

type State = Omit<CodeIntel, 'commands' | 'signs' | 'problem' | 'hint'> & { readonly caret: Caret; readonly usages: UsageHints };

function useCodeState(on: CodeIntelOn): State {
  const { area, opened, live, language } = on;
  const path = refPath(on.file);
  const caret = useCaret(area, opened.content);
  const server = useLanguageServer(path, caret.text);
  const { joined, flush } = server;
  const completion = useCompletion({ area, caret, path, joined, flush });
  const signature = useSignature({ caret, joined, flush });
  const hover = useHover({ caret, joined, flush });
  const hoverBox = useRef<ScrollBoxRenderable>(null);
  const problems = useProblems(path, language, caret, server);
  const usages = useUsageHints(path);
  const lines = useMemo(() => caret.text.split('\n'), [caret.text]);
  // Nothing floats over an editor that has not the keyboard.
  const floating = { completion: live ? completion : { ...completion, items: [] }, signature: live ? signature : { ...signature, signature: null } };
  return { area, caret, lines, usages, hints: usages.symbols, ...floating, hover, hoverBox, server, problems };
}

/** The keys of what floats over the text; the list of suggestions has them first. */
function useFloatingKeys({ completion, signature, hover, hoverBox }: State, live: boolean): void {
  const scroll = (by: number): void => hoverBox.current?.scrollBy(by, 'viewport');
  const ofHover = hover.text ? { escape: hover.close, pageup: () => scroll(-0.9), pagedown: () => scroll(0.9) } : {};
  const ofSignature = signature.signature ? { escape: signature.close, 'ctrl+shift+up': () => signature.step(-1), 'ctrl+shift+down': () => signature.step(1) } : {};
  const { move, take, close } = completion;
  const up = (): void => move(-1);
  const down = (): void => move(1);
  const ofList = completion.items.length ? { up, down, 'ctrl+p': up, 'ctrl+n': down, pageup: () => move(-PAGE), pagedown: () => move(PAGE), return: take, tab: take, escape: close } : {};
  const taken = { ...ofHover, ...ofSignature, ...ofList };
  useTakenKeys(live && Object.keys(taken).length > 0, taken);
}

/** With no kitty keyboard protocol Alt+Shift+F is ESC F, which OpenTUI reads as Alt+Right: its bytes tell it apart. */
function useLegacyFormatKey(active: boolean, format: () => void): void {
  useTextKeys(active, ({ sequence }) => {
    const pressed = sequence === '\u001BF';
    if (pressed) format();
    return pressed;
  });
}

export function useCodeIntel(on: CodeIntelOn): CodeIntel {
  const { link, navigation } = useShell();
  const dialogs = useCodeDialogs();
  const copy = useCopy();
  const theme = useTheme();
  const state = useCodeState(on);
  const { server, problems, caret, lines, usages, hints, completion, signature, hover } = state;
  const { area, about, eol, indentation, language, save, jumping } = on;
  const commands = codeCommands({ link, dialogs, navigation, area, path: refPath(on.file), about, eol, indentation, language, server, problems, save, jumping });
  useFloatingKeys(state, on.live);
  useLegacyFormatKey(on.live, () => commands.format(false));
  const { line } = positionAt(caret.text, caret.cursor);
  const declared = hints.find((symbol) => symbol.line === line + 1 && declares(String(lines[line]), symbol.name));
  const actions = codeActions({ link, dialogs, navigation, commands, server, usages, lines, copy, suggest: completion.ask, hover: hover.ask, signature: signature.ask });
  return { ...state, commands: on.busy ? [] : actions, signs: (marks) => problemSigns(marks, problems, theme), problem: problemAt(problems, line), hint: declared ? hintOf(declared) : '' };
}
