// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One editor for every place that shows or edits a file or a piece of code:
// the Files tab, the file window, Plans, Notes, the session's side panel,
// the project's Files tab, the Git tab, Git History, Compare, Actions,
// Knowledge. editorExtensions() is the only list of what an editor has;
// createCodeEditor() makes one, with a diff against an original text in one
// column (merge.layout 'unified') or two ('split').
//
// Every editor: line numbers, the current line, folding, matching brackets,
// the other occurrences of the selection, several cursors, indentation
// guides, find and replace, go to line, go to symbol, the status bar, the
// right-click menu, Cmd/Ctrl+S; for a file on disk (`file`), its language
// server and Go to Definition (lsp-hook.mjs). An editable one also: undo, indentation on
// typing, closing brackets and quotes, suggestions (the language's and the
// words of the file; in Markdown only with Ctrl+Space, as in VS Code),
// dragging text, and the commands on lines and case.
import { EditorView, ViewPlugin, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter, highlightSpecialChars, scrollPastEnd, dropCursor } from '@codemirror/view';
import type { ViewUpdate } from '@codemirror/view';
import { EditorState, Compartment } from '@codemirror/state';
import type { Extension } from '@codemirror/state';
import { defaultKeymap, standardKeymap, indentWithTab, history, historyKeymap } from '@codemirror/commands';
import { indentOnInput, bracketMatching, foldGutter, foldKeymap } from '@codemirror/language';
import { highlightSelectionMatches } from '@codemirror/search';
import { closeBrackets, closeBracketsKeymap, autocompletion, completeAnyWord, completeFromList, acceptCompletion } from '@codemirror/autocomplete';
import type { Completion, CompletionContext, CompletionResult, CompletionSource } from '@codemirror/autocomplete';
import { MergeView, unifiedMergeView } from '@codemirror/merge';
import { maybe } from '../../common/maybe';
import { getLanguageExt, markdownSupport, languageName, languageNameField, languageCompartment, CODE_LANGUAGES } from './languages';
import { loadAddon, loadedAddon } from './addons';
import { multipleCursors } from './cursors';
import { findSupport, findKeymap, frameKeys } from './find';
import { changeMarks } from './change-marks';
import { symbolKeymap } from './symbols';
import { textCommandsKeymap, foldChordsKeymap } from './text-commands';
import { effectsOf } from './effects';
import { detectIndentation, detectEol, eolField, eolChosenField, setEol, chooseEol, textOf, normalizeEol, indentCompartment, indentationConfig, indentGuides } from './indentation';
import { prefExtensions, firstPrefExtensions, vimMode } from './prefs';
import type { EditorContext, EditorHooks } from './prefs';
import { navigationSupport } from './navigation';
import { formatKeymap, minimalChange } from './format';
import { syntaxLint, syntaxLintCompartment } from './syntax-lint';
import { statusBar } from './status-bar';
import { themeExtensions } from './theme';
import { editorContextMenu } from './context-menu';

// A read-only viewer's text takes the focus (CodeMirror leaves it not
// focusable), so that after a click in it the keys work there, and copying
// takes every selection.
const focusableText = EditorView.contentAttributes.of({ tabindex: '0' });

/**
 * A file of a language the languages add-on colours (Kotlin, C#, Ruby …):
 * plain at first, coloured once the add-on is loaded; also after the status
 * bar switches to such a language.
 */
const lazyLanguage = ViewPlugin.fromClass(
  class {
    constructor(view: EditorView) {
      this.check(view);
    }
    update(update: ViewUpdate) {
      if (update.state.field(languageNameField, false) !== update.startState.field(languageNameField, false)) this.check(update.view);
    }
    check(view: EditorView) {
      const name = view.state.field(languageNameField, false);
      const entry = CODE_LANGUAGES.find((l) => l.name === name);
      const addon = entry?.support.addon;
      if (!entry || !addon || typeof document === 'undefined') return;
      const colour = () => {
        if (view.state.field(languageNameField, false) === name) view.dispatch({ effects: languageCompartment.reconfigure(entry.support()) });
      };
      if (loadedAddon(addon)) void Promise.resolve().then(colour);
      else loadAddon(addon).then(colour, () => {});
    }
  },
);

/** Whether the user picked the file's line ends: it changes what a save writes, though the lines stay. */
const picksEol = ({ transactions }: ViewUpdate): boolean => transactions.some((tr) => effectsOf(tr).some((effect) => effect.is(chooseEol)));

/** Calls `onChange` after every edit of the text (typing, undo, a reload) and pick of its line ends, not on cursor moves. */
function docChangeListener(onChange?: ChangeHandler | null): Extension {
  return onChange
    ? EditorView.updateListener.of((update) => {
        if (update.docChanged || picksEol(update)) onChange(update);
      })
    : [];
}

/** The words of the document as suggestions, in every language, next to the language's own. */
const wordCompletions = EditorState.languageData.of(() => [{ autocomplete: completeAnyWord }]);

/**
 * The suggestions of every source at the cursor (the language's, then the
 * words of the file) as one list, each name once: a function the language
 * knows is not offered again as a plain word.
 */
async function mergedCompletions(context: CompletionContext): Promise<CompletionResult | null> {
  const sources = context.state
    .languageDataAt<CompletionSource | readonly (string | Completion)[]>('autocomplete', context.pos)
    .map((source) => (typeof source === 'function' ? source : completeFromList(source)))
    // The words last, so that a name keeps the language's kind and details.
    // (Booleans, subtracted as 0 and 1.)
    .sort((a, b) => Number(a === completeAnyWord) - Number(b === completeAnyWord));
  const results = (
    await Promise.all(
      sources.map((source) =>
        Promise.resolve()
          .then(() => source(context))
          .catch(() => null),
      ),
    )
  ).filter((result): result is CompletionResult => !!(result && maybe(result.options)?.length));
  const [first] = results;
  if (!first) return null;
  const { from } = first;
  const seen = new Set<string>();
  const options: Completion[] = [];
  for (const result of results) {
    if (result.from !== from) continue;
    for (const option of result.options) {
      if (seen.has(option.label)) continue;
      seen.add(option.label);
      options.push(option);
    }
  }
  return { from, options };
}

/** Called after every edit of the text, not on cursor moves. */
type ChangeHandler = (update: ViewUpdate) => void;

/** What editorExtensions is given: see there. */
interface EditorExtensionOptions {
  filename?: string | undefined;
  language?: 'auto' | 'markdown';
  doc?: string;
  readOnly?: boolean;
  wrap?: boolean;
  onChange?: ChangeHandler | null | undefined;
  statusBar?: boolean;
  merge?: boolean;
  compact?: boolean;
  file?: string | null;
  hooks?: EditorHooks | null;
  changeMarks?: boolean;
}

/** What editorExtensions gives: the extensions, and the compartment of line wrapping (to turn it on and off). */
interface EditorExtensions {
  extensions: Extension[];
  wrapCompartment: Compartment;
}

/** The changes from `original` an editor shows: see createCodeEditor. */
interface MergeOptions {
  original?: string | null;
  layout?: 'unified' | 'split';
  mergeControls?: boolean;
  collapse?: boolean;
}

/** What createCodeEditor is given: the options of editorExtensions, with `doc` and a diff against `merge.original`. */
interface CodeEditorOptions extends Omit<EditorExtensionOptions, 'doc' | 'merge'> {
  doc?: string | null;
  merge?: MergeOptions | null;
}

/** An editor in one column (the pages read _wrapCompartment to turn line wrapping on and off). */
type CodeEditorView = EditorView & { _wrapCompartment?: Compartment };

/** Where an editor goes. */
type EditorParent = Element | DocumentFragment;

/** What a read-only editor has in place of what edits. */
function readOnlyExtensions(): Extension[] {
  return [
    EditorView.editable.of(false),
    EditorState.readOnly.of(true),
    focusableText,
    // Moving acts on every cursor, as in an editable editor.
    keymap.of([...foldKeymap, ...standardKeymap]),
  ];
}

/** What edits: undo, indentation and brackets on typing, suggestions, the commands on lines and case. */
function editableExtensions(language: string, onChange: ChangeHandler | null): Extension[] {
  return [
    history(),
    indentOnInput(),
    closeBrackets(),
    dropCursor(),
    autocompletion({ activateOnTyping: language !== 'Markdown', maxRenderedOptions: 80, override: [mergedCompletions] }),
    wordCompletions,
    keymap.of([...closeBracketsKeymap, { key: 'Tab', run: acceptCompletion }, indentWithTab, ...defaultKeymap, ...historyKeymap, ...foldKeymap]),
    textCommandsKeymap,
    formatKeymap,
    docChangeListener(onChange),
  ];
}

/** What the editor is and has around it, as its extensions ask (prefs.ts, editorContext). */
function contextOf({ filename = '', readOnly = false, merge = false, statusBar: withStatusBar = true, compact = !withStatusBar, file = null, hooks = null }: EditorExtensionOptions): EditorContext {
  return { compact, readOnly, merge, file, hooks, filename };
}

/** The marks of the changed lines, where they are asked for: an editor to write in that is not a diff's. */
function changeMarkExtensions({ readOnly, merge }: EditorContext, options: EditorExtensionOptions): Extension {
  return options.changeMarks && !readOnly && !merge ? changeMarks() : [];
}

/** What every editor shows on and around its text: folding, the marks of lines, brackets and selections, the cursors, the guides. */
function viewExtensions({ merge }: EditorContext): Extension[] {
  return [highlightActiveLineGutter(), highlightSpecialChars(), foldGutter(), bracketMatching(), highlightActiveLine(), highlightSelectionMatches(), multipleCursors(), indentGuides, merge ? [] : scrollPastEnd()];
}

/** The language of the editor's text and its name, and what is read from the text it opens with: indentation and line breaks. */
function textExtensions({ filename = '', language = 'auto', doc = '' }: EditorExtensionOptions): { name: string; extensions: Extension[] } {
  const markdownOnly = language === 'markdown';
  const name = markdownOnly ? 'Markdown' : languageName(filename);
  return {
    name,
    extensions: [languageCompartment.of(markdownOnly ? markdownSupport() : getLanguageExt(filename)), languageNameField.init(() => name), lazyLanguage, indentCompartment.of(indentationConfig(detectIndentation(doc))), eolField.init(() => detectEol(doc)), eolChosenField],
  };
}

/**
 * Everything an editor has. `filename` picks the language (`language`
 * 'markdown' forces Markdown, as the Plans and Notes editors do); `doc` is
 * the text it opens with, for the indentation and line breaks it finds there;
 * `readOnly` leaves out what edits; `statusBar` false leaves out the status
 * bar (a small query box, the original side of a diff); `compact` (by
 * default the same as no status bar) leaves out the minimap and sticky
 * scroll; `merge` true for a diff's editors. `file`, the absolute path of the
 * file on disk the editor shows, opts in to its language server and Go to
 * Definition; `hooks` ({ openLocation, back, forward, remember }) lets them
 * open another file where the editor is. Returns { extensions, wrapCompartment }.
 */
function editorExtensions(options: EditorExtensionOptions = {}): EditorExtensions {
  const context = contextOf(options);
  const { compact, readOnly } = context;
  const { wrap = false, onChange = null, statusBar: withStatusBar = true } = options;
  const wrapCompartment = new Compartment();
  const text = textExtensions(options);
  const extensions = [
    // Vim, when it is on, before anything else: it takes the keys first.
    firstPrefExtensions(context),
    vimMode,
    lineNumbers(),
    // Right after the line numbers: the new, edited and removed lines.
    changeMarkExtensions(context, options),
    ...viewExtensions(context),
    ...text.extensions,
    prefExtensions(context),
    navigationSupport(),
    // JSON and YAML syntax errors, while no language server gives the file's own.
    syntaxLintCompartment.of(compact ? [] : syntaxLint()),
    findSupport,
    findKeymap(),
    symbolKeymap,
    foldChordsKeymap,
    frameKeys,
    editorContextMenu,
    withStatusBar ? statusBar : [],
    themeExtensions(),
    wrapCompartment.of(wrap ? EditorView.lineWrapping : []),
  ] as Extension[];
  extensions.push(...(readOnly ? readOnlyExtensions() : editableExtensions(text.name, onChange)));
  return { extensions, wrapCompartment };
}

/** A text as the editor takes it: what main or a draft sent, nothing for null and undefined. */
function written(value: unknown): string {
  const sent: unknown = value ?? '';
  return String(sent);
}

const COLLAPSE_UNCHANGED = { margin: 3, minSize: 4 };

/** What a diff folds away: nothing with `collapse` false. */
const collapsing = (merge: MergeOptions): { collapseUnchanged?: typeof COLLAPSE_UNCHANGED } => (merge.collapse === false ? {} : { collapseUnchanged: COLLAPSE_UNCHANGED });

/**
 * An editor in `parent` with `doc`. With `merge: { original, layout,
 * mergeControls, collapse }` it shows the changes from `original`: in one
 * column (an EditorView, with accept and reject buttons on each change when
 * `mergeControls`), or in two ('split', a MergeView whose original side is
 * read-only). `collapse` false shows the unchanged lines too.
 */
function createCodeEditor(parent: EditorParent, options: CodeEditorOptions & { merge: MergeOptions & { layout: 'split' } }): MergeView;
function createCodeEditor(parent: EditorParent, options?: CodeEditorOptions & { merge?: (MergeOptions & { layout?: 'unified' }) | null }): CodeEditorView;
function createCodeEditor(parent: EditorParent, options?: CodeEditorOptions): CodeEditorView | MergeView;
function createCodeEditor(parent: EditorParent, { doc = '', merge = null, ...options }: CodeEditorOptions = {}): CodeEditorView | MergeView {
  const text = written(doc);
  if (merge && merge.layout === 'split') {
    const original = written(merge.original);
    const a = editorExtensions({ ...options, doc: original, readOnly: true, statusBar: false, merge: true });
    const b = editorExtensions({ ...options, doc: text, merge: true });
    return new MergeView({
      parent,
      a: { doc: original, extensions: a.extensions },
      b: { doc: text, extensions: b.extensions },
      gutter: true,
      highlightChanges: true,
      ...collapsing(merge),
    });
  }
  const { extensions, wrapCompartment } = editorExtensions({ ...options, doc: text, merge: !!merge });
  if (merge) {
    extensions.push(
      unifiedMergeView({
        original: written(merge.original),
        gutter: true,
        highlightChanges: true,
        syntaxHighlightDeletions: true,
        ...collapsing(merge),
        mergeControls: !!merge.mergeControls,
      }),
    );
  }
  const view: CodeEditorView = new EditorView({ state: EditorState.create({ doc: text, extensions }), parent });
  view._wrapCompartment = wrapCompartment;
  return view;
}

/**
 * Put `text` (a file read again) in the editor, changing only what differs,
 * so that the cursor, the scroll and undo stay. Its line breaks become the
 * editor's. Returns whether anything changed.
 */
function setEditorText(view: EditorView, text: string | null | undefined): boolean {
  const source = written(text);
  const eol = detectEol(source);
  const next = normalizeEol(source, '\n');
  const current = view.state.doc.toString();
  const change = minimalChange(current, next);
  const isOtherKind = view.state.field(eolField, false) !== eol;
  // A kind the user had picked was of the text that goes.
  const wasChosen = view.state.field(eolChosenField, false) === true;
  if (!change && !isOtherKind && !wasChosen) return false;
  view.dispatch({
    changes: change ?? [],
    effects: isOtherKind || wasChosen ? [setEol.of(eol)] : [],
    userEvent: 'input.reload',
  });
  return !!change || isOtherKind;
}

/** The text of an editor (the edited side of a MergeView) with its file's line breaks. */
function editorText(view: EditorView | MergeView | null | undefined): string {
  const target = view && 'b' in view ? view.b : view;
  return target ? textOf(target.state) : '';
}

/** Whether the user picked the kind of line end of an editor (the edited side of a MergeView), in its status bar. */
function editorEolChosen(view: EditorView | MergeView | null | undefined): boolean {
  const target = view && 'b' in view ? view.b : view;
  return target?.state.field(eolChosenField, false) === true;
}

// ── The editors the app has always made, now all the same editor ────

function createPlanEditor(parent: EditorParent, { onChange }: { onChange?: ChangeHandler | null } = {}): CodeEditorView {
  return createCodeEditor(parent, { doc: '', language: 'markdown', wrap: true, onChange });
}

function createReadOnlyViewer(parent: EditorParent, content: string, filename?: string): CodeEditorView {
  return createCodeEditor(parent, { doc: content, filename, readOnly: true });
}

function createEditableViewer(parent: EditorParent, content: string, filename?: string, { wrap = false, onChange, statusBar: withStatusBar = true }: { wrap?: boolean; onChange?: ChangeHandler | null; statusBar?: boolean } = {}): CodeEditorView {
  return createCodeEditor(parent, { doc: content, filename, wrap, onChange, statusBar: withStatusBar });
}

function createMergeViewer(parent: EditorParent, originalContent: string, modifiedContent: string, filename?: string): MergeView {
  return createCodeEditor(parent, { doc: modifiedContent, filename, merge: { original: originalContent, layout: 'split' } });
}

/** What createUnifiedMergeViewer is given besides the two texts. */
interface UnifiedMergeOptions {
  /** Picks the language; a panel without a file has none to give. */
  filename: string | undefined;
  readOnly?: boolean;
  mergeControls?: boolean;
  onDocChange?: ChangeHandler | null;
  collapse?: boolean;
}

/**
 * The changes from `originalContent` to `modifiedContent` in one column. With
 * `readOnly` false the text can be edited; `mergeControls` (on by default when
 * editable) puts accept and reject buttons on each change, and `onDocChange`
 * hears every edit. `collapse` false shows the unchanged lines too.
 */
function createUnifiedMergeViewer(parent: EditorParent, originalContent: string, modifiedContent: string, { filename, readOnly = false, mergeControls = !readOnly, onDocChange = null, collapse = true }: UnifiedMergeOptions): CodeEditorView {
  return createCodeEditor(parent, {
    doc: modifiedContent,
    filename,
    readOnly,
    onChange: onDocChange,
    merge: { original: originalContent, layout: 'unified', mergeControls, collapse },
  });
}

export type { ChangeHandler, EditorExtensionOptions, EditorExtensions, MergeOptions, CodeEditorOptions, CodeEditorView, EditorParent, EditorHooks };

export { editorExtensions, createCodeEditor, setEditorText, editorText, editorEolChosen, mergedCompletions, createPlanEditor, createReadOnlyViewer, createEditableViewer, createMergeViewer, createUnifiedMergeViewer };
