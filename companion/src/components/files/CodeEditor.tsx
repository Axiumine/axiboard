// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useCallback, useEffect, useId, useImperativeHandle, useRef, useState, type ComponentType, type Ref } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { WebView as RNWebView, type WebViewMessageEvent, type WebViewProps } from 'react-native-webview';

import { editorLook } from '@/app-theme/active';
import { useReloadHold } from '@/app-theme/holds';
import { Microphone } from '@/components/voice-field/Microphone';
import { call, languageScript, parseMessage, type CodeAction, type CursorAction, type EditorPlace, type EditorPrefs, type EditorState, type EditorTool, type FileSymbol, type FindOptions, type FindResult, type Indentation, type LiveQuestion, type SymbolAt, type ToFormat } from '@/editor/bridge';
import { EDITOR_HTML } from '@/editor/editor-html.generated';
import { EDITOR_LANGUAGES } from '@/editor/editor-languages.generated';
import { useEditorFont } from '@/editor/font';
import { colors } from '@/theme';
import type { CodeEdit, CodeFileAnswer, CodeProblem, CodeUsageCounts } from '@axiboard/shared/remote/dto-code';

// react-native-webview types its class as WebView<P = undefined>, which makes
// every prop `never`; give it the shape it actually has.
type WebViewHandle = { injectJavaScript(script: string): void };
const WebView = RNWebView as unknown as ComponentType<WebViewProps & { ref?: Ref<WebViewHandle> }>;

/** How long Save waits for the page to hand over the text. */
const TEXT_TIMEOUT_MS = 10_000;
/** The app theme's colours for the page, sent before it shows a file; nothing for its own. */
const LOOK = editorLook ? call('setLook', editorLook) : '';

const NO_PROBLEMS: CodeProblem[] = [];
const NO_USAGES: CodeUsageCounts['symbols'] = [];

/** What the page tells of the text, or asks of the computer about it. */
export type LiveMessage = { type: 'edited'; edit: CodeEdit } | ({ type: 'ask' } & LiveQuestion);

export type CodeEditorHandle = {
  /** The text as it is now in the editor. */
  getText(): Promise<string>;
  /** The selected text, '' with none. */
  getSelection(): Promise<string>;
  /** An unsaved text in place of the one shown, as an edit: the file stays what it differs from. */
  setText(text: string): void;
  undo(): void;
  redo(): void;
  /** Back to the text it was given, dropping every edit. */
  revert(): void;
  /** A command of the cursor bar: next or all occurrences, a cursor above or below, back to one. */
  cursors(action: CursorAction): void;
  /** `text` (from getText) was saved: the editor is clean unless it changed since, its history kept. */
  saved(text: string): void;
  /** Search `query` (an empty one clears the search); the matches marked, the first from the cursor selected. */
  find(query: string, options: FindOptions): void;
  /** The next match (1) or the previous one (-1), round the end. */
  findNext(direction: 1 | -1): void;
  /** Replace the selected match and go to the next (the first press goes to a match). */
  replace(text: string, options: FindOptions): void;
  replaceAll(text: string, options: FindOptions): void;
  clearFind(): void;
  /** The file's classes, functions, headings and keys, as the page reads them. */
  symbols(): Promise<FileSymbol[]>;
  /** The name at the cursor (read-only: where the file was last pressed), or null. */
  symbolAt(): Promise<SymbolAt | null>;
  /** A command on the lines chosen, or on the folds of the file. */
  tool(name: EditorTool): void;
  /** Another indentation from here on; with `convert` what is there takes it too. */
  setIndentation(to: Indentation, convert: boolean): void;
  /** The file coloured as another language, by its name; null for plain text. */
  setLanguage(name: string | null): void;
  languageNames(): Promise<string[]>;
  /** The whole text is told again (`onLive`): the computer had another one. */
  sendWhole(): void;
  /** The computer's answer to a question of `onLive`; null for none. */
  answer(id: number, value: unknown): void;
  /** The text as it is now, what is selected of it and how it is indented. */
  formatting(): Promise<ToFormat>;
  /** `after` in place of `before`, as one edit; false when the text is another one by now. */
  reformat(before: string, after: string): Promise<boolean>;
  /** The cursor at a line and character from 0, the line marked. */
  goTo(line: number, character?: number): void;
};

/**
 * A file's text in CodeMirror (scripts/editor-page/page.js in a WebView):
 * highlighted by the file's name, with line numbers, read-only or editable.
 * `line` marks a line and opens the file scrolled to it. A new `text` (the
 * saved file read back) shows that text and starts its history again. With
 * `base`, what differs from it is marked in the text as it is edited.
 * With `follows` a new `text` is the file as it is on disk now: shown where the
 * reader is, and with edits in progress only what they differ from.
 * `unsaved` gives the text kept of a file not saved yet, put back over `text`
 * each time the page loads the file, also after the system ended the page.
 * `marksBase` is what the marks beside the line numbers are measured from, as
 * in the desktop's editor: git's copy of the file, or its text as it was opened.
 * `prefs` are how it is drawn, and Vim. `onPlace` hears where the cursor is and
 * what the file is written with; `onSave` and `onFormat` the keys that save and format.
 * `live` is what the file's language server can be asked (src/files/live): while there is one, `onLive` hears what is typed
 * and the page's questions. `problems` and `usages` are marked in the text, and `onProblemHere` hears what is wrong at the cursor.
 * While it is `editable`, the microphone at its foot writes what is said at the cursor.
 * The text size is the one all editors share (useEditorFont), or `fontSize`.
 * `onChange` is called at every edit (not on a load), for autosave's timer:
 * `onState` only hears of the first edit, as dirty does not change after it.
 * `onFind` hears what a search found (and its count as the text changes),
 * `onOpenFind` that Cmd/Ctrl+F was pressed on a hardware keyboard.
 */
export function CodeEditor({
  text,
  filename,
  editable,
  line,
  wrap = false,
  base,
  fontSize,
  follows = false,
  marksBase = null,
  prefs,
  onPlace,
  onSave,
  onFormat,
  live = null,
  problems = NO_PROBLEMS,
  usages = NO_USAGES,
  onLive,
  onProblemHere,
  unsaved,
  onState,
  onChange,
  onFind,
  onOpenFind,
  onCode,
  ref,
}: {
  text: string;
  filename: string;
  editable: boolean;
  line?: number;
  wrap?: boolean;
  base?: string;
  fontSize?: number;
  follows?: boolean;
  marksBase?: string | null;
  prefs?: EditorPrefs;
  onPlace?: (place: EditorPlace) => void;
  onSave?: () => void;
  onFormat?: () => void;
  live?: CodeFileAnswer['can'] | null;
  problems?: CodeProblem[];
  usages?: CodeUsageCounts['symbols'];
  onLive?: (message: LiveMessage) => void;
  onProblemHere?: (text: string) => void;
  unsaved?: () => string | null;
  onState?: (state: EditorState) => void;
  onChange?: () => void;
  onFind?: (result: FindResult) => void;
  onOpenFind?: () => void;
  /** A name was pressed, or a key of the desktop's for one. */
  onCode?: (action: CodeAction, at: SymbolAt | null) => void;
  ref?: Ref<CodeEditorHandle>;
}) {
  const webRef = useRef<WebViewHandle>(null);
  const ready = useRef(false);
  // The page's state as calls: sent again whenever the page (re)starts.
  const shown = useRef({ load: '', editable: '', fontSize: '', find: '', marks: '', prefs: '', live: '' });
  // The questions the page has not answered yet, by their number.
  const texts = useRef(new Map<number, (answer: any) => void>());
  const onCodeRef = useRef(onCode);
  const nextId = useRef(1);
  const onStateRef = useRef(onState);
  const unsavedRef = useRef(unsaved);
  const heard = useRef({ onPlace, onSave, onFormat, onLive, onProblemHere });
  // What the page was given besides the text: another one is another file.
  const given = useRef<{ file: unknown[] | null; line: number | undefined }>({ file: null, line: undefined });
  const onChangeRef = useRef(onChange);
  const onFindRef = useRef(onFind);
  const onOpenFindRef = useRef(onOpenFind);
  const sharedSize = useEditorFont((s) => s.size);
  const size = fontSize ?? sharedSize;
  const [loaded, setLoaded] = useState(false);
  // Unsaved edits live in the page only: the app does not restart for a new theme over them.
  const [dirty, setDirty] = useState(false);
  useReloadHold(dirty);

  useEffect(() => {
    onStateRef.current = onState;
  }, [onState]);
  useEffect(() => {
    unsavedRef.current = unsaved;
  }, [unsaved]);
  useEffect(() => {
    heard.current = { onPlace, onSave, onFormat, onLive, onProblemHere };
  }, [onPlace, onSave, onFormat, onLive, onProblemHere]);
  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);
  useEffect(() => {
    onFindRef.current = onFind;
  }, [onFind]);
  useEffect(() => {
    onOpenFindRef.current = onOpenFind;
  }, [onOpenFind]);
  useEffect(() => {
    onCodeRef.current = onCode;
  }, [onCode]);

  // Before the page is ready a call is dropped: undo, redo and the rest only
  // come after a file is shown, and the file and the mode go with `ready`.
  const run = useCallback((script: string) => {
    if (ready.current) webRef.current?.injectJavaScript(script);
  }, []);

  /** The unsaved text kept of the file, over it. */
  const putBack = useCallback(() => {
    const kept = unsavedRef.current?.() ?? null;
    return kept === null ? '' : call('setText', kept);
  }, []);

  useEffect(() => {
    const now = [filename, wrap, base];
    const before = given.current.file;
    const isSame = before !== null && now.every((value, i) => value === before[i]);
    given.current.file = now;
    shown.current.load = call('load', text, filename, { line: line ?? null, wrap, base: base ?? null });
    const isOther = !follows || !isSame;
    // Another line of the same file (a search result) is gone to, with what is typed in it left alone.
    const at = given.current.line !== line && line ? call('goTo', line - 1, 0) : '';
    given.current.line = line;
    run(isOther ? shown.current.load + putBack() : call('follow', text) + at);
  }, [text, filename, line, wrap, base, follows, run, putBack]);
  const drawn = prefs && JSON.stringify(prefs);
  useEffect(() => {
    if (!drawn) return;
    shown.current.prefs = call('setPrefs', JSON.parse(drawn));
    run(shown.current.prefs);
  }, [drawn, run]);
  useEffect(() => {
    shown.current.marks = call('setMarksBase', marksBase);
    run(shown.current.marks);
  }, [marksBase, run]);
  useEffect(() => {
    shown.current.editable = call('setEditable', editable);
    run(shown.current.editable);
  }, [editable, run]);
  useEffect(() => {
    shown.current.fontSize = call('setFontSize', size);
    run(shown.current.fontSize);
  }, [size, run]);

  // After the file, whose text the page tells as soon as it knows of a server.
  const isLive = useRef('');
  useEffect(() => {
    isLive.current = call('setLive', live);
    run(isLive.current);
  }, [live, run]);
  useEffect(() => {
    shown.current.live = call('setUsages', usages) + call('setProblems', problems);
    run(shown.current.live);
  }, [problems, usages, run]);

  /** Something the page is asked for: it answers with the number of the question. */
  const read = useCallback(
    <T,>(what: 'getText' | 'getSelection' | 'symbols' | 'symbolAt' | 'languageNames' | 'formatting' | 'reformat', ...args: unknown[]) =>
      new Promise<T>((resolve, reject) => {
        const id = nextId.current++;
        const timer = setTimeout(() => {
          texts.current.delete(id);
          reject(new Error('The editor did not answer. Close the file and open it again.'));
        }, TEXT_TIMEOUT_MS);
        texts.current.set(id, (value) => {
          clearTimeout(timer);
          resolve(value);
        });
        run(call(what, id, ...args));
      }),
    [run],
  );

  useImperativeHandle(
    ref,
    () => ({
      getText: () => read<string>('getText'),
      getSelection: () => read<string>('getSelection'),
      symbols: () => read<FileSymbol[]>('symbols'),
      symbolAt: () => read<SymbolAt | null>('symbolAt'),
      goTo: (line, character = 0) => run(call('goTo', line, character)),
      setText: (text) => run(call('setText', text)),
      tool: (name) => run(call('tool', name)),
      setIndentation: (to, convert) => run(call('setIndentation', to, convert)),
      setLanguage: (name) => run(call('setLanguage', name)),
      languageNames: () => read<string[]>('languageNames'),
      sendWhole: () => run(call('sendWhole')),
      answer: (id, value) => run(call('answer', id, value)),
      formatting: () => read<ToFormat>('formatting'),
      reformat: async (before, after) => (await read<string>('reformat', before, after)) !== '',
      undo: () => run(call('undo')),
      redo: () => run(call('redo')),
      revert: () => run(call('revert')),
      cursors: (action) => run(call('cursors', action)),
      saved: (text) => run(call('saved', text)),
      find: (query, options) => {
        // The search goes with the page when it starts again, as the file does.
        shown.current.find = query ? call('find', query, options) : '';
        run(query ? shown.current.find : call('clearFind'));
      },
      findNext: (direction) => run(call('findNext', direction)),
      replace: (value, options) => run(call('replace', value, options)),
      replaceAll: (value, options) => run(call('replaceAll', value, options)),
      clearFind: () => {
        shown.current.find = '';
        run(call('clearFind'));
      },
    }),
    [run, read],
  );

  const onMessage = useCallback(
    (event: WebViewMessageEvent) => {
      const message = parseMessage(event.nativeEvent.data);
      if (!message) return;
      if (message.type === 'ready') {
        // The first start, or the page loaded again: it starts empty either way.
        ready.current = true;
        setDirty(false);
        webRef.current?.injectJavaScript(LOOK + shown.current.fontSize + shown.current.prefs + shown.current.marks + shown.current.load + putBack() + shown.current.editable + shown.current.find + isLive.current + shown.current.live);
      } else if (message.type === 'loaded') {
        setLoaded(true);
      } else if (message.type === 'changed') {
        onChangeRef.current?.();
      } else if (message.type === 'state') {
        setDirty(message.dirty);
        onStateRef.current?.({ dirty: message.dirty, canUndo: message.canUndo, canRedo: message.canRedo, cursors: message.cursors });
      } else if (message.type === 'find') {
        const { type: _type, ...result } = message;
        onFindRef.current?.(result);
      } else if (message.type === 'tools') {
        const { type: _type, ...place } = message;
        heard.current.onPlace?.(place);
      } else if (message.type === 'save') {
        heard.current.onSave?.();
      } else if (message.type === 'format') {
        heard.current.onFormat?.();
      } else if (message.type === 'edited' || message.type === 'ask') {
        heard.current.onLive?.(message);
      } else if (message.type === 'problemHere') {
        heard.current.onProblemHere?.(message.text);
      } else if (message.type === 'formatting') {
        const { type: _type, id, ...given } = message;
        const resolve = texts.current.get(id);
        texts.current.delete(id);
        resolve?.(given);
      } else if (message.type === 'names') {
        const resolve = texts.current.get(message.id);
        texts.current.delete(message.id);
        resolve?.(message.names);
      } else if (message.type === 'openFind') {
        onOpenFindRef.current?.();
      } else if (message.type === 'needLanguage') {
        // Asked once per page: a grammar it has not got stays plain text.
        const source = EDITOR_LANGUAGES[message.addon];
        if (source) webRef.current?.injectJavaScript(languageScript(message.addon, source));
      } else if (message.type === 'code') {
        onCodeRef.current?.(message.action, message.at);
      } else if (message.type === 'text' || message.type === 'symbols' || message.type === 'at') {
        const resolve = texts.current.get(message.id);
        texts.current.delete(message.id);
        resolve?.(message.type === 'text' ? message.text : message.type === 'symbols' ? message.symbols : message.at);
      }
    },
    [putBack],
  );

  return (
    <View style={styles.container}>
      <WebView
        ref={webRef}
        source={{ html: EDITOR_HTML }}
        originWhitelist={['*']}
        onMessage={onMessage}
        style={styles.web}
        containerStyle={styles.web}
        // The page scrolls inside itself (CodeMirror's scroller), not the WebView.
        scrollEnabled={false}
        // Android: a touch on the code stays the code's (long lines scroll
        // sideways), so it does not move the project page to another tab.
        nestedScrollEnabled
        bounces={false}
        overScrollMode="never"
        automaticallyAdjustContentInsets={false}
        contentInsetAdjustmentBehavior="never"
        keyboardDisplayRequiresUserAction={false}
        hideKeyboardAccessoryView
        allowsLinkPreview={false}
        setSupportMultipleWindows={false}
        accessibilityLabel={filename}
      />
      {editable && loaded ? <Dictation run={run} /> : null}
      {loaded ? null : (
        <View style={styles.loading}>
          <ActivityIndicator color={colors.accent} />
        </View>
      )}
    </View>
  );
}

/** The words of a dictation go where the page has its cursor. */
function Dictation({ run }: { run: (script: string) => void }) {
  const id = `editor:${useId()}`;
  const take = useCallback((said: string) => run(call('insertSaid', said)), [run]);
  return (
    <View style={styles.dictation} pointerEvents="box-none">
      <Microphone id={id} take={take} isTall background={colors.raised} isRaised />
    </View>
  );
}

const styles = StyleSheet.create({
  // Beside the bars that scroll the text, which the page draws.
  dictation: { position: 'absolute', end: 10, bottom: 8, width: '90%', maxWidth: 340, height: 42 },
  container: { flex: 1, backgroundColor: colors.background },
  web: { flex: 1, backgroundColor: colors.background },
  loading: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background },
});
