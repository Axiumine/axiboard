// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page the file editor's WebView loads (src/components/files/CodeEditor.tsx):
// CodeMirror 6, bundled into one inline script by scripts/build-editor-html.mjs.
//
// The app calls window.ax.* through injectJavaScript (src/editor/bridge.ts
// writes the calls); the page answers with postMessage({ type, ... }):
//   ready                            the page can take calls
//   loaded                           a file is shown
//   changed                          the text was edited (typing, undo, redo), for autosave
//   state { dirty, canUndo, canRedo, cursors }
//                                    after every change of these
//   text { id, text }                the answer to getText(id)
//   find { count, current, limited, error?, replaced? }
//                                    after a find call, and when the text or the
//                                    selection changes while something is searched
//   openFind                         Cmd/Ctrl+F on a hardware keyboard
//   save                             Cmd/Ctrl+S, or :w in Vim
//   tools { line, column, selected, insertSpaces, size, language, vim }
//                                    for the status line, after every change of these
//   names { id, names }              the answer to languageNames(id)
//   edited, ask, problemHere         what is typed, and what the computer is asked (live.ts)
//   format                           Shift+Alt+F
//   formatting { id, text, from, to, insertSpaces, size }
//                                    the answer to formatting(id): the text, and what is selected
//   code { action, at }              a name pressed (code.ts): long press, right click, or a key of the desktop
//   symbols { id, symbols }          the answer to symbols(id): the file's symbols (symbols.ts)
//   at { id, at }                    the answer to symbolAt(id): the name at the cursor, or null
//
// tool(name) runs a command of tools.ts on the lines or the folds; setIndentation(setting, convert), setLanguage(name) and
// setPrefs(prefs) are the desktop's status bar and its preferences.
//
// goTo(line, character) puts the cursor there (both from 0) and marks the line.
//
// setText(text) puts an unsaved text in the editor, over the file's. follow(text): the file is now this one on disk;
// an editor with nothing unsaved shows it, where it is, and one with edits keeps them.
//
// insertSaid(text) puts what was dictated at the cursor (said.ts), as if it were typed.
//
// setMarksBase(text) marks the lines that differ from it (marks.ts), as the desktop's editor does; it outlives load() and
// revert().
//
// Find and replace (find.js): find(query, options), findNext(direction),
// replace(text, options), replaceAll(text, options), clearFind(). The query
// outlives load() and revert(), as the bar over the editor does.
//
// setFontSize(px) sets the text size; it outlives load() and revert().
//
// setLook(palette) gives the page an app theme's colours (editorPalette of the
// shared app-themes.js; look.js), null its own; it outlives load() and revert().
//
// load(text, filename, { base }) marks, as the text is edited, what differs
// from `base`: the Git tab edits a changed file against its staged copy.

import { EditorView, keymap, lineNumbers, highlightSpecialChars, Decoration } from '@codemirror/view';
import type { DecorationSet } from '@codemirror/view';
import { Annotation, EditorState, Compartment, StateEffect, StateField, Prec, Transaction } from '@codemirror/state';
import type { Extension } from '@codemirror/state';
import { defaultKeymap, history, historyKeymap, indentWithTab, undo, redo, undoDepth, redoDepth } from '@codemirror/commands';
import { indentOnInput, bracketMatching, LanguageDescription, LanguageSupport, StreamLanguage } from '@codemirror/language';
import type { StreamParser } from '@codemirror/language';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { javascript } from '@codemirror/lang-javascript';
import { python } from '@codemirror/lang-python';
import { json } from '@codemirror/lang-json';
import { html } from '@codemirror/lang-html';
import { css } from '@codemirror/lang-css';
import { rust } from '@codemirror/lang-rust';
import { go } from '@codemirror/lang-go';
import { java } from '@codemirror/lang-java';
import { xml } from '@codemirror/lang-xml';
import { yaml } from '@codemirror/lang-yaml';
import { sql } from '@codemirror/lang-sql';
import { cpp } from '@codemirror/lang-cpp';
import { shell } from '@codemirror/legacy-modes/mode/shell';
import { diff } from '@codemirror/legacy-modes/mode/diff';
import { toml } from '@codemirror/legacy-modes/mode/toml';
import { dockerFile } from '@codemirror/legacy-modes/mode/dockerfile';
import { kotlin, scala, dart, objectiveC } from '@codemirror/legacy-modes/mode/clike';
import { lua } from '@codemirror/legacy-modes/mode/lua';
import { swift } from '@codemirror/legacy-modes/mode/swift';
import { haskell } from '@codemirror/legacy-modes/mode/haskell';
import { oCaml, fSharp } from '@codemirror/legacy-modes/mode/mllike';
import { powerShell } from '@codemirror/legacy-modes/mode/powershell';
import { erlang } from '@codemirror/legacy-modes/mode/erlang';
import { julia } from '@codemirror/legacy-modes/mode/julia';
import { r } from '@codemirror/legacy-modes/mode/r';
import { groovy } from '@codemirror/legacy-modes/mode/groovy';
import { perl } from '@codemirror/legacy-modes/mode/perl';
import { addonOf, grammar, shareModules, setLanguageHost, whenLoaded, languageReady } from './languages';
import { dracula } from '@ddietr/codemirror-themes/theme/dracula';
import { unifiedMergeView } from '@codemirror/merge';

import { CURSOR_ACTIONS, multipleCursors } from './cursors';
import { findExtension, findSummary, setFind, findNext, replaceOne, replaceAll } from './find';
import { themeLook } from './look';
import { codeExtension, currentSymbol, goTo } from './code';
import { fileSymbols } from './symbols';
import { held } from './held';
import { placeSaid } from './said';
import { changeTo } from './replace';
import { changeMarks, markFrom } from './marks';
import { setLanguageName } from './desktop/languages';
import { THEME_EVENT } from './desktop/theme';
import { runTool, setIndentation, setPrefs, toolsExtension, toolsState, wantsVim, type EditorPrefs } from './tools';
import { currentIndentation } from 'desktop-editor/indentation';
import { afterLoad, answer, liveExtension, sendWhole, setLive, setProblems, setUsages } from './live';
import { putVim, type VimAddon } from './vim';
import type { EditorPalette } from '@axiboard/shared/app-themes';

// ── Languages ────────────────────────────────────────────────────────
// The same table as the desktop's public/codemirror-setup.js (CODE_LANGUAGES):
// a file by its name or extension, a Markdown code block by name or alias.
// One difference: a file the table does not know is plain text here, where
// the desktop shows it as Markdown.

// A language's support: a function, with the name of the grammar script it waits for (grammar() of languages.js) when it has one.
type LanguageSource = (() => LanguageSupport | Extension) & { addon?: string };

interface CodeLanguage {
  name: string;
  alias?: string[];
  extensions?: string[];
  filename?: RegExp;
  support: LanguageSource;
}

/** What the page puts on window (the app's WebView side, and what the app calls through injectJavaScript). */
type PageWindow = Window & {
  ReactNativeWebView?: { postMessage: (data: string) => void };
  ax?: unknown;
};

/** The bar's find options: { query, matchCase, wholeWord, isRegex, preserveCase }. */
interface FindOptions {
  query: string;
  matchCase?: boolean;
  wholeWord?: boolean;
  isRegex?: boolean;
  preserveCase?: boolean;
}

/** The options of load(). */
interface LoadOptions {
  line?: number | null;
  wrap?: boolean;
  base?: string | null;
}

// A LanguageSupport, not the bare Language: a Markdown code block reads its .language.
const legacy =
  <S>(mode: StreamParser<S>): LanguageSource =>
  () =>
    new LanguageSupport(StreamLanguage.define(mode));

const CODE_LANGUAGES: CodeLanguage[] = [
  { name: 'JavaScript', alias: ['js', 'ecmascript', 'node'], extensions: ['js', 'mjs', 'cjs'], support: () => javascript() },
  { name: 'JSX', extensions: ['jsx'], support: () => javascript({ jsx: true }) },
  { name: 'TypeScript', alias: ['ts'], extensions: ['ts', 'mts', 'cts'], support: () => javascript({ typescript: true }) },
  { name: 'TSX', extensions: ['tsx'], support: () => javascript({ jsx: true, typescript: true }) },
  { name: 'Python', alias: ['py'], extensions: ['py'], support: () => python() },
  { name: 'JSON', alias: ['jsonc', 'json5'], extensions: ['json'], support: () => json() },
  { name: 'HTML', alias: ['htm'], extensions: ['html', 'htm'], support: () => html() },
  { name: 'CSS', extensions: ['css'], support: () => css() },
  { name: 'Rust', alias: ['rs'], extensions: ['rs'], support: () => rust() },
  { name: 'Go', alias: ['golang'], extensions: ['go'], support: () => go() },
  { name: 'Java', extensions: ['java'], support: () => java() },
  { name: 'XML', alias: ['svg'], extensions: ['xml', 'svg'], support: () => xml() },
  { name: 'YAML', alias: ['yml'], extensions: ['yaml', 'yml'], support: () => yaml() },
  { name: 'SQL', extensions: ['sql'], support: () => sql() },
  { name: 'C++', alias: ['c', 'cpp', 'cc', 'h', 'hpp'], extensions: ['c', 'cpp', 'cc', 'h', 'hpp'], support: () => cpp() },
  { name: 'Shell', alias: ['sh', 'bash', 'zsh', 'console', 'shellscript'], extensions: ['sh', 'bash', 'zsh'], support: legacy(shell) },
  { name: 'Diff', alias: ['patch'], extensions: ['diff', 'patch'], support: legacy(diff) },
  { name: 'TOML', extensions: ['toml'], support: legacy(toml) },
  { name: 'Dockerfile', alias: ['docker'], filename: /^Dockerfile$/, support: legacy(dockerFile) },
  // The desktop's languages of its add-ons (public/editor/languages.mjs). A
  // Lezer grammar is a script of its own, which the app puts in the page the
  // first time a file of it is shown (languages.js); the legacy modes, light,
  // are here.
  { name: 'PHP', extensions: ['php', 'phtml'], support: grammar('php') },
  { name: 'C#', alias: ['csharp', 'cs'], extensions: ['cs', 'csx'], support: grammar('csharp') },
  { name: 'Ruby', alias: ['rb'], extensions: ['rb', 'rake', 'gemspec', 'ru'], filename: /^(Gemfile|Rakefile)$/, support: grammar('ruby') },
  { name: 'SCSS', extensions: ['scss'], support: grammar('scss', 'sass') },
  { name: 'Sass', extensions: ['sass'], support: grammar('sass') },
  { name: 'Less', extensions: ['less'], support: grammar('less') },
  { name: 'Vue', extensions: ['vue'], support: grammar('vue') },
  { name: 'Svelte', extensions: ['svelte'], support: grammar('svelte') },
  { name: 'Liquid', extensions: ['liquid'], support: grammar('liquid') },
  { name: 'Jinja', alias: ['j2', 'jinja2'], extensions: ['jinja', 'jinja2', 'j2'], support: grammar('jinja') },
  { name: 'Elixir', alias: ['ex'], extensions: ['ex', 'exs'], support: grammar('elixir') },
  { name: 'Terraform', alias: ['hcl', 'tf'], extensions: ['tf', 'tfvars', 'hcl'], support: grammar('hcl') },
  { name: 'Zig', extensions: ['zig', 'zon'], support: grammar('zig') },
  { name: 'Kotlin', alias: ['kt'], extensions: ['kt', 'kts'], support: legacy(kotlin) },
  { name: 'Scala', extensions: ['scala', 'sc', 'sbt'], support: legacy(scala) },
  { name: 'Dart', extensions: ['dart'], support: legacy(dart) },
  { name: 'Objective-C', alias: ['objc'], extensions: ['m', 'mm'], support: legacy(objectiveC) },
  { name: 'Lua', extensions: ['lua'], support: legacy(lua) },
  { name: 'Swift', extensions: ['swift'], support: legacy(swift) },
  { name: 'Haskell', alias: ['hs'], extensions: ['hs', 'lhs'], support: legacy(haskell) },
  { name: 'OCaml', alias: ['ml'], extensions: ['ml', 'mli'], support: legacy(oCaml) },
  { name: 'F#', alias: ['fsharp'], extensions: ['fs', 'fsi', 'fsx'], support: legacy(fSharp) },
  { name: 'PowerShell', alias: ['ps1', 'pwsh'], extensions: ['ps1', 'psm1'], support: legacy(powerShell) },
  { name: 'Erlang', alias: ['erl'], extensions: ['erl', 'hrl'], support: legacy(erlang) },
  { name: 'Julia', alias: ['jl'], extensions: ['jl'], support: legacy(julia) },
  { name: 'R', extensions: ['r'], support: legacy(r) },
  { name: 'Groovy', alias: ['gradle'], extensions: ['groovy', 'gradle'], support: legacy(groovy) },
  { name: 'Perl', alias: ['pl'], extensions: ['pl', 'pm'], support: legacy(perl) },
  { name: 'Markdown', alias: ['md'], extensions: ['md', 'mdx', 'markdown'], support: () => markdownSupport() },
];

// The grammars' scripts take the page's CodeMirror (languages.js).
shareModules();

// A code block of a language whose grammar is not in the page yet waits for it.
const CODE_BLOCK_LANGUAGES = CODE_LANGUAGES.map(({ name, alias, extensions, filename, support }) =>
  LanguageDescription.of({
    name,
    alias,
    extensions,
    filename,
    load: async () => {
      if (support.addon) await whenLoaded(support.addon);
      return support() as LanguageSupport;
    },
  }),
);

function markdownSupport() {
  return markdown({ base: markdownLanguage, codeLanguages: CODE_BLOCK_LANGUAGES });
}

/** The entry of a file's language by its name, then its extension; null when it is neither. */
function languageEntry(filename: string | null | undefined): CodeLanguage | null {
  const base = (filename || '').split(/[\\/]/).pop() as string;
  const ext = base.includes('.') ? base.split('.').pop()!.toLowerCase() : '';
  return CODE_LANGUAGES.find((l) => l.filename && l.filename.test(base)) || CODE_LANGUAGES.find((l) => l.extensions && l.extensions.includes(ext)) || null;
}

/** The language of a file; none (plain text) when it has none, or its grammar is not in the page yet (asked for then). */
function languageFor(filename: string | null | undefined): Extension {
  const lang = languageEntry(filename);
  return lang ? lang.support() : [];
}

// ── Look ─────────────────────────────────────────────────────────────
// Dracula's colours for the code, on the app's own background (src/theme.ts),
// unless the app has a theme (setLook).

const appTheme = Prec.highest(
  EditorView.theme(
    {
      '&': { height: '100%', backgroundColor: '#111118', color: '#d0d0e0' },
      '.cm-scroller': { fontFamily: 'ui-monospace, Menlo, monospace', lineHeight: '1.5', overscrollBehavior: 'contain' },
      '.cm-content': { padding: '12px 0 40vh', caretColor: '#8088ff' },
      '.cm-line': { padding: '0 16px 0 8px' },
      '.cm-gutters': { backgroundColor: '#111118', color: '#666677', border: 'none', borderRight: '1px solid rgba(255,255,255,0.08)' },
      '.cm-lineNumbers .cm-gutterElement': { padding: '0 6px 0 10px', minWidth: '24px' },
      '&.cm-focused': { outline: 'none' },
      '.cm-cursor': { borderLeftColor: '#8088ff' },
      '.cm-selectionBackground, &.cm-focused .cm-selectionBackground, ::selection': { backgroundColor: 'rgba(128,136,255,0.35)' },
      '.cm-marked-line': { backgroundColor: 'rgba(128,136,255,0.28)' },
    },
    { dark: true },
  ),
);

const OWN_LOOK = [dracula, appTheme];
let look: Extension = OWN_LOOK;

// ── The line a search result points at ──────────────────────────────

const setMark = StateEffect.define<DecorationSet>();
const markField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(marks, tr) {
    marks = marks.map(tr.changes);
    for (const effect of tr.effects) if (effect.is(setMark)) marks = effect.value;
    return marks;
  },
  provide: (field) => EditorView.decorations.from(field),
});

/** Lines kept above the marked line when it is scrolled into view. */
const MARK_CONTEXT = 3;

// ── The editor ───────────────────────────────────────────────────────

const post = (message: Record<string, unknown>) => {
  if ((window as PageWindow).ReactNativeWebView) (window as PageWindow).ReactNativeWebView!.postMessage(JSON.stringify(message));
};

/** A change the app made (setText, follow), not the user: `changed` is not for it. */
const byApp = Annotation.define<boolean>();

const editableCompartment = new Compartment();
const languageCompartment = new Compartment();
const wrapCompartment = new Compartment();
const fontCompartment = new Compartment();
const lookCompartment = new Compartment();

/** The default size, in px: the same as FONT_DEFAULT in src/editor/font.ts. */
const DEFAULT_FONT_SIZE = 12;
let fontSize = DEFAULT_FONT_SIZE;

// The size is its own theme (not in appTheme) so it can change without a new state.
const fontExtension = (px: number) => EditorView.theme({ '&': { fontSize: `${px}px` } });

let editable = false;
/** The text as loaded or saved, as the editor holds it: what is typed is compared with that. */
let original = held('');
let shown: { filename: string; wrap: boolean; base: string | null } = { filename: '', wrap: false, base: null };

/** The changes from `base` in the text itself, as they are typed: added lines marked, removed ones shown between. */
const compareWith = (base?: string | null) => (typeof base === 'string' ? unifiedMergeView({ original: base, mergeControls: false, gutter: true, highlightChanges: true, syntaxHighlightDeletions: true }) : []);
/** What the marks beside the lines are measured from; null for none. It outlives load() and revert(). */
let marksBase: string | null = null;
/** The user has been in the text shown: its cursor is where they left it. */
let wasIn = false;
let lastState = '';

const editableExtension = (on: boolean) => [EditorView.editable.of(on), EditorState.readOnly.of(!on)];

function postState(state: EditorState) {
  const message = {
    type: 'state',
    dirty: !state.doc.eq(original),
    canUndo: undoDepth(state) > 0,
    canRedo: redoDepth(state) > 0,
    cursors: state.selection.ranges.length,
  };
  const key = JSON.stringify(message);
  if (key === lastState) return;
  lastState = key;
  post(message);
}

let currentFind: FindOptions | null = null; // the bar's { query, matchCase, wholeWord, isRegex, preserveCase }, or null
let lastFind = '';

function postFind(summary: { count: number; current: number; limited: boolean; error?: string; replaced?: unknown }) {
  const message = { type: 'find', ...summary };
  const key = JSON.stringify(message);
  if (key === lastFind && summary.replaced === undefined) return;
  lastFind = key;
  post(message);
}

let lastTools = '';
function postTools(state: EditorState) {
  const message = { type: 'tools', ...toolsState(state) };
  const key = JSON.stringify(message);
  if (key === lastTools) return;
  lastTools = key;
  post(message);
}

/** The app's own keys: before Vim, which has others for them. */
const appKeys: [test: (event: KeyboardEvent) => boolean, type: string][] = [
  [(event) => event.key.toLowerCase() === 'f', 'openFind'],
  [(event) => event.key.toLowerCase() === 's', 'save'],
];
/** The desktop's keys for formatting, by the place of the key: with Alt a Mac types another letter. */
const isFormatKey = (event: KeyboardEvent): boolean => event.shiftKey && event.altKey && !event.metaKey && !event.ctrlKey && event.code === 'KeyF';
const appKeysFirst = Prec.highest(
  EditorView.domEventHandlers({
    keydown(event) {
      if (isFormatKey(event)) {
        event.preventDefault();
        post({ type: 'format' });
        return true;
      }
      const isMac = /Mac/.test(navigator.platform);
      if (event.altKey || event.shiftKey || (isMac ? !event.metaKey || event.ctrlKey : !event.ctrlKey || event.metaKey)) return false;
      const found = appKeys.find(([test]) => test(event));
      if (!found) return false;
      event.preventDefault();
      post({ type: found[1] });
      return true;
    },
  }),
);

function createState(text: string, filename: string, wrap: boolean, base?: string | null) {
  return EditorState.create({
    doc: text,
    extensions: [
      appKeysFirst,
      // Before the other keys, as Vim wants to be.
      toolsExtension(text),
      lineNumbers(),
      changeMarks(marksBase),
      highlightSpecialChars(),
      history(),
      indentOnInput(),
      bracketMatching(),
      keymap.of([indentWithTab, ...defaultKeymap, ...historyKeymap]),
      findExtension(),
      multipleCursors(),
      codeExtension(post),
      liveExtension(post),
      languageCompartment.of(languageFor(filename)),
      wrapCompartment.of(wrap ? EditorView.lineWrapping : []),
      fontCompartment.of(fontExtension(fontSize)),
      editableCompartment.of(editableExtension(editable)),
      compareWith(base),
      markField,
      lookCompartment.of(look),
      // Dirty, undo and redo change with the text, the cursors with the selection.
      EditorView.updateListener.of((update) => {
        if (update.view.hasFocus) wasIn = true;
        if (update.docChanged || update.selectionSet) postState(update.state);
        postTools(update.state);
        if (update.docChanged && !update.transactions.every((each) => each.annotation(byApp))) post({ type: 'changed' });
        if (currentFind && (update.docChanged || update.selectionSet)) postFind(findSummary(update.state));
      }),
    ],
  });
}

const view = new EditorView({ state: createState('', '', false), parent: document.getElementById('editor')! });
// :w of Vim (grammars.ts).
view.dom.addEventListener('cm-save', () => post({ type: 'save' }));

/** Vim in the editor while it is wanted: its script comes the first time. */
function followVim() {
  const addon = wantsVim() ? addonOf<VimAddon>('vim') : null;
  putVim(view, addon);
}

// A grammar the page asked for arrived: the file shown, if it is of that language, gets its colours.
setLanguageHost({
  post,
  onReady: (addon: string) => {
    if (addon === 'vim') followVim();
    const lang = chosenLanguage === null ? languageEntry(shown.filename) : languageNamed(chosenLanguage);
    if (lang && lang.support.addon === addon) view.dispatch({ effects: languageCompartment.reconfigure(lang.support()) });
  },
});

/** The language chosen for the file shown, in place of its name's. */
let chosenLanguage: string | null = null;

/** A new state starts with none of what is put in an editor later. */
function afterNewState() {
  const entry = chosenLanguage === null ? languageEntry(shown.filename) : languageNamed(chosenLanguage);
  const effects: StateEffect<unknown>[] = [setLanguageName.of(entry?.name ?? null)];
  if (chosenLanguage !== null) effects.push(languageCompartment.reconfigure(entry ? entry.support() : []));
  view.dispatch({ effects });
  followVim();
  afterLoad(view);
}

const languageNamed = (name: string): CodeLanguage | null => CODE_LANGUAGES.find((each) => each.name === name) ?? null;

/** Another language for the file shown, by its name; null for plain text. */
function setLanguage(name: string | null) {
  chosenLanguage = name ?? '';
  const entry = languageNamed(chosenLanguage);
  view.dispatch({ effects: [setLanguageName.of(entry?.name ?? null), languageCompartment.reconfigure(entry ? entry.support() : [])] });
}

/** Shows a file: its text, highlighted by its name; `line` marks a line and scrolls it into view. */
function load(text: string, filename: string, options?: LoadOptions | null) {
  const { line = null, wrap = false, base = null } = (options || {}) as LoadOptions;
  if (filename !== shown.filename) chosenLanguage = null;
  original = held(text);
  shown = { filename, wrap, base };
  wasIn = false;
  view.setState(createState(text, filename, wrap, base));
  lastState = '';
  postState(view.state);
  afterNewState();
  if (currentFind) postFind(setFind(view, currentFind, { stay: true }));
  if (Number.isInteger(line) && (line as number) >= 1 && (line as number) <= view.state.doc.lines) {
    const at = view.state.doc.line(line as number);
    view.dispatch({ effects: setMark.of(Decoration.set([Decoration.line({ class: 'cm-marked-line' }).range(at.from)])) });
    // Once the page has its size: the line, with a few lines above it.
    requestAnimationFrame(() => {
      view.dispatch({ effects: EditorView.scrollIntoView(at.from, { y: 'start', yMargin: MARK_CONTEXT * view.defaultLineHeight }) });
    });
  }
  post({ type: 'loaded' });
}

/** Read-only, or editable with the keyboard up and the cursor where the reader was. */
function setEditable(on: unknown) {
  editable = !!on;
  view.dispatch({ effects: editableCompartment.reconfigure(editableExtension(editable)) });
  if (!editable) {
    view.contentDOM.blur();
    return;
  }
  // The first line at the top of the scroller, in the document's own heights.
  const top = view.lineBlockAtHeight(Math.max(0, view.scrollDOM.getBoundingClientRect().top - view.documentTop));
  view.dispatch({ selection: { anchor: top.from } });
  view.contentDOM.focus({ preventScroll: true });
}

/** The text size in px; the page measures its lines again by itself. */
function setFontSize(px: number) {
  if (!Number.isFinite(px) || px < 1) return;
  fontSize = px;
  view.dispatch({ effects: fontCompartment.reconfigure(fontExtension(fontSize)) });
}

/** The app theme's colours (editorPalette), or null for the page's own. */
function setLook(palette: EditorPalette | null) {
  look = palette ? themeLook(palette) : OWN_LOOK;
  // The style sheet's background shows around the editor ('' gives it back).
  document.documentElement.style.background = document.body.style.background = palette ? palette.background : '';
  view.dispatch({ effects: lookCompartment.reconfigure(look) });
  window.dispatchEvent(new Event(THEME_EVENT));
}

/** What is selected, the ranges one a line; in a text that cannot be edited, what the page has selected. */
function selectedText(): string {
  const { state } = view;
  const chosen = state.selection.ranges.filter((range) => !range.empty).map((range) => state.sliceDoc(range.from, range.to));
  return chosen.length ? chosen.join(state.lineBreak) : (window.getSelection()?.toString() ?? '');
}

/** Back to the text as it was loaded, where the reader is now. */
function revert() {
  const scrollTop = view.scrollDOM.scrollTop;
  view.setState(createState(original.toString(), shown.filename, shown.wrap, shown.base));
  view.scrollDOM.scrollTop = scrollTop;
  lastState = '';
  postState(view.state);
  afterNewState();
  if (currentFind) postFind(setFind(view, currentFind, { stay: true }));
}

// ── Find and replace (find.js) ───────────────────────────────────────

function find(query: unknown, options?: Partial<FindOptions> | null) {
  currentFind = query ? { ...(options || {}), query: String(query) } : null;
  postFind(setFind(view, currentFind));
}

function withOptions(options?: Partial<FindOptions> | null) {
  if (options && currentFind) {
    currentFind = { ...currentFind, ...options };
    setFind(view, currentFind, { stay: true });
  }
}

// The keyboard came up (the page got shorter): keep the cursor in view.
window.addEventListener('resize', () => {
  if (view.hasFocus) view.dispatch({ effects: EditorView.scrollIntoView(view.state.selection.main.head, { y: 'nearest', yMargin: 24 }) });
});

/** A command of the bar over the keyboard (CURSOR_ACTIONS), then the keyboard stays on the text. */
function cursors(action: string) {
  const command = Object.prototype.hasOwnProperty.call(CURSOR_ACTIONS, action) ? CURSOR_ACTIONS[action as keyof typeof CURSOR_ACTIONS] : null;
  if (!command || !editable) return;
  command(view);
  view.focus();
}

/** `text` was saved: it is the new clean text (dirty again only if the editor has changed since), with the history kept. */
function saved(text?: unknown) {
  original = typeof text === 'string' ? held(text) : view.state.doc;
  lastState = '';
  postState(view.state);
}

/** An unsaved text over the file's: an edit like the others, that Undo takes back. */
function setText(text: string) {
  const change = changeTo(view.state.doc, held(text));
  if (change) view.dispatch({ changes: change, annotations: byApp.of(true) });
}

/** The words of a dictation: an edit as what is typed, that Undo takes back. */
function insertSaid(said: string) {
  if (!editable) return;
  const { from, to, insert } = placeSaid(view.state, String(said), wasIn);
  view.dispatch({ changes: { from, to, insert }, selection: { anchor: from + insert.length }, scrollIntoView: true, userEvent: 'input.type' });
  wasIn = true;
}

/** The file changed on disk. What is being written here is never touched: it then differs from the new text. */
function follow(text: string) {
  const isClean = view.state.doc.eq(original);
  original = held(text);
  const change = isClean ? changeTo(view.state.doc, original) : null;
  // Not an edit of the user's: Undo does not bring the old file back.
  if (change) view.dispatch({ changes: change, annotations: [Transaction.addToHistory.of(false), byApp.of(true)] });
  lastState = '';
  postState(view.state);
}

/** The marks beside the line numbers show what differs from `text`; null takes them away. */
function setMarksBase(text: string | null) {
  marksBase = text;
  markFrom(view, text);
}

(window as PageWindow).ax = {
  load,
  setMarksBase,
  tool: (name: string) => runTool(view, name),
  setIndentation: (setting: { insertSpaces: boolean; size: number }, convert: boolean) => setIndentation(view, setting, convert),
  setLanguage,
  setPrefs: (prefs: Partial<EditorPrefs>) => setPrefs(view, prefs, followVim),
  languageNames: (id: unknown) => post({ type: 'names', id, names: CODE_LANGUAGES.map(({ name }) => name).sort((a, b) => a.localeCompare(b)) }),
  setText,
  insertSaid,
  follow,
  setEditable,
  setFontSize,
  setLook,
  revert,
  saved,
  cursors,
  // The file's language server on the computer (live.ts).
  setLive: (able: Parameters<typeof setLive>[1]) => setLive(view, able),
  setProblems: (problems: Parameters<typeof setProblems>[1]) => setProblems(view, problems),
  setUsages,
  sendWhole: () => sendWhole(view),
  answer,
  formatting: (id: unknown) => {
    const { from, to } = view.state.selection.main;
    post({ type: 'formatting', id, text: view.state.doc.toString(), from, to, ...currentIndentation(view.state) });
  },
  reformat: (id: unknown, before: string, after: string) => {
    // Typed in meanwhile: what came back is of another text.
    const isSame = view.state.doc.toString() === before;
    const change = isSame ? changeTo(view.state.doc, held(after)) : null;
    if (change) view.dispatch({ changes: change, userEvent: 'format' });
    post({ type: 'text', id, text: isSame ? 'formatted' : '' });
  },
  undo: () => undo(view),
  redo: () => redo(view),
  getText: (id: unknown) => post({ type: 'text', id, text: view.state.doc.toString() }),
  getSelection: (id: unknown) => post({ type: 'text', id, text: selectedText() }),
  symbols: (id: unknown) => post({ type: 'symbols', id, symbols: fileSymbols(view.state, shown.filename) }),
  symbolAt: (id: unknown) => post({ type: 'at', id, at: currentSymbol(view) }),
  goTo: (line: number, character?: number) => {
    goTo(view, line, character);
    if (!Number.isInteger(line) || line < 0 || line >= view.state.doc.lines) return;
    view.dispatch({ effects: setMark.of(Decoration.set([Decoration.line({ class: 'cm-marked-line' }).range(view.state.doc.line(line + 1).from)])) });
  },
  find,
  findNext: (direction?: number) => postFind(findNext(view, direction)),
  replace: (text: unknown, options?: Partial<FindOptions> | null) => {
    withOptions(options);
    postFind(replaceOne(view, String(text ?? '')));
  },
  replaceAll: (text: unknown, options?: Partial<FindOptions> | null) => {
    withOptions(options);
    postFind(replaceAll(view, String(text ?? '')));
  },
  clearFind: () => {
    currentFind = null;
    postFind(setFind(view, null));
  },
  languageReady,
};

post({ type: 'ready' });
