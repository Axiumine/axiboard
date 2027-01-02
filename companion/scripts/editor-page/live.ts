// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the file's language server on the computer adds while a text is read and written: the problems it finds, suggestions,
// the signature of a call; and how many symbols use each one. The app speaks with the computer (src/files/live): the page
// tells it what is typed and asks it, by these messages.
//   edited { text } | { from, to, insert, length }   the whole text, or what changed in the one told before
//   ask { id, kind, line, character, trigger }       answered with answer(id, value)
//   problemHere { text }                             what is wrong where the cursor is; '' for nothing
// Suggestions come without a server too: the language's own and the words of the file, as on the desktop.
import { acceptCompletion, autocompletion, completeAnyWord, insertCompletionText, snippet, type Completion, type CompletionSource } from '@codemirror/autocomplete';
import { forEachDiagnostic, lintGutter, nextDiagnostic, previousDiagnostic, setDiagnostics, type Diagnostic } from '@codemirror/lint';
import { Compartment, EditorState, Prec, StateEffect, StateField, type ChangeSet, type Extension, type Text } from '@codemirror/state';
import { EditorView, keymap, showTooltip, ViewPlugin, type ViewUpdate } from '@codemirror/view';
import { mergedCompletions } from 'desktop-editor/completions';
import { usageHints } from 'desktop-editor/usage-hints';

import { symbolAt } from './code';
import { showUsages } from './desktop/optional-api';
import type { Able, Problem, Signature, Suggestion, Suggestions, TextEdit, UsageCount } from './live-types';

type Post = (message: Record<string, unknown>) => void;
interface Spot {
  line: number;
  character: number;
}

/** What is typed goes to the computer once the hand rests, or before a question. */
const SEND_MS = 250;
/** A question with no answer by then is given up: the words of the file wait for it. */
const ANSWER_MS = 2500;

let post: Post = () => {};
let able: Able | null = null;
let problems: Problem[] = [];

const offsetOf = (doc: Text, { line, character }: Spot): number => {
  if (line >= doc.lines) return doc.length;
  const at = doc.line(line + 1);
  return Math.min(at.from + character, at.to);
};
const spotOf = (doc: Text, pos: number): Spot => {
  const line = doc.lineAt(pos);
  return { line: line.number - 1, character: pos - line.from };
};

// ── What is typed ───────────────────────────────────────────────────

const typing = ViewPlugin.fromClass(
  class {
    unsent: ChangeSet | null = null;
    timer: ReturnType<typeof setTimeout> | undefined;

    constructor(view: EditorView) {
      // Another text was put in the editor: the server had the one before.
      if (able) this.whole(view.state.doc);
    }

    update({ docChanged, changes, state }: ViewUpdate) {
      if (!able || !docChanged) return;
      this.unsent = this.unsent ? this.unsent.compose(changes) : changes;
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.send(state.doc), SEND_MS);
    }

    /** What changed since the last time, as one piece. */
    send(doc: Text) {
      clearTimeout(this.timer);
      const { unsent } = this;
      this.unsent = null;
      if (!able || !unsent || unsent.empty) return;
      const was = { from: Infinity, to: 0 };
      const is = { from: Infinity, to: 0 };
      unsent.iterChangedRanges((fromA, toA, fromB, toB) => {
        Object.assign(was, { from: Math.min(was.from, fromA), to: Math.max(was.to, toA) });
        Object.assign(is, { from: Math.min(is.from, fromB), to: Math.max(is.to, toB) });
      });
      post({ type: 'edited', ...was, insert: doc.sliceString(is.from, is.to), length: doc.length });
    }

    whole(doc: Text) {
      clearTimeout(this.timer);
      this.unsent = null;
      post({ type: 'edited', text: doc.toString() });
    }

    destroy() {
      clearTimeout(this.timer);
    }
  },
);

/** The computer asks for the whole text: it had another one. */
export const sendWhole = (view: EditorView): void => view.plugin(typing)?.whole(view.state.doc);

// ── Questions ───────────────────────────────────────────────────────

const waiting = new Map<number, (value: unknown) => void>();
let nextId = 1;

function ask(view: EditorView, kind: 'completion' | 'signature', { pos, trigger }: { pos: number; trigger?: string }): Promise<unknown> {
  view.plugin(typing)?.send(view.state.doc);
  const id = nextId++;
  return new Promise((resolve) => {
    const done = (value: unknown) => {
      clearTimeout(timer);
      waiting.delete(id);
      resolve(value);
    };
    const timer = setTimeout(() => done(null), ANSWER_MS);
    waiting.set(id, done);
    post({ type: 'ask', id, kind, ...spotOf(view.state.doc, pos), trigger });
  });
}

export function answer(id: number, value: unknown): void {
  waiting.get(id)?.(value);
}

// ── Suggestions ─────────────────────────────────────────────────────

const changesOf = (doc: Text, edits: TextEdit[]) => edits.map(({ start, end, text }) => ({ from: offsetOf(doc, start), to: offsetOf(doc, end), insert: text }));

/** A server's snippet as CodeMirror writes one: `$1` is `${1}`, and what it escapes needs no backslash here. */
const templateOf = (text: string): string => text.replace(/\\\$\{/g, '$\\{').replace(/\\([$}\\])|\$(\d+)/g, (_all, escaped?: string, field?: string) => escaped ?? `\${${field}}`);

/** What choosing a suggestion does: its text, its places to fill in, and what it changes elsewhere. */
function applyOf({ label, text = label, isSnippet, also }: Suggestion): Completion['apply'] {
  if (!isSnippet && !also) return text;
  return (view, completion, from, to) => {
    const elsewhere = view.state.changes(also ? changesOf(view.state.doc, also) : []);
    if (!elsewhere.empty) view.dispatch({ changes: elsewhere, userEvent: 'input.complete' });
    const [start, end] = [elsewhere.mapPos(from, 1), elsewhere.mapPos(to, 1)];
    if (isSnippet) snippet(templateOf(text))(view, completion, start, end);
    else view.dispatch(insertCompletionText(view.state, text, start, end));
  };
}

const fromServer: CompletionSource = async (context) => {
  const { view, state, pos, explicit } = context;
  if (!able?.completion || !view) return null;
  const word = context.matchBefore(/[\w$]+/);
  const last = state.sliceDoc(Math.max(0, pos - 1), pos);
  const trigger = !word && able.completion.includes(last) ? last : undefined;
  if (!word && !trigger && !explicit) return null;
  const found = (await ask(view, 'completion', { pos, trigger })) as Suggestions | null;
  if (!found || context.aborted) return null;
  return {
    from: state.doc.lineAt(pos).from + found.from,
    // In the server's order where the letters typed do not decide.
    options: found.items.map((item, i) => ({ label: item.label, type: item.kind, detail: item.detail, boost: Math.max(-50, 49 - i), apply: applyOf(item) })),
  };
};

// ── The signature of a call ─────────────────────────────────────────

interface Shown {
  pos: number;
  help: Signature;
}
const setSignature = StateEffect.define<Shown | null>();

function signatureView({ label, active, about, others }: Signature): HTMLElement {
  const box = document.createElement('div');
  box.className = 'cm-signature';
  const line = box.appendChild(document.createElement('div'));
  const [from, to] = active ?? [0, 0];
  line.append(label.slice(0, from));
  const strong = line.appendChild(document.createElement('b'));
  strong.textContent = label.slice(from, to);
  line.append(label.slice(to), others ? `  +${others}` : '');
  if (about) box.appendChild(document.createElement('div')).textContent = about;
  return box;
}

const signatureField = StateField.define<Shown | null>({
  create: () => null,
  update(value, tr) {
    for (const effect of tr.effects) if (effect.is(setSignature)) return effect.value;
    if (!value) return null;
    const pos = tr.changes.mapPos(value.pos);
    // The cursor went to another line: the call is no longer the one being written.
    return tr.state.doc.lineAt(pos).number === tr.state.doc.lineAt(tr.state.selection.main.head).number ? { ...value, pos } : null;
  },
  provide: (field) => showTooltip.from(field, (value) => value && { pos: value.pos, above: true, create: () => ({ dom: signatureView(value.help) }) }),
});

const signatures = ViewPlugin.fromClass(
  class {
    update({ view, state, transactions, docChanged, selectionSet }: ViewUpdate) {
      if (!able?.signature || state.readOnly) return;
      const pos = state.selection.main.head;
      const isTyped = docChanged && transactions.some((tr) => tr.isUserEvent('input'));
      const last = state.sliceDoc(Math.max(0, pos - 1), pos);
      const trigger = isTyped && able.signature.includes(last) ? last : undefined;
      if (!trigger && !(state.field(signatureField) && (docChanged || selectionSet))) return;
      // After this update: a question sends what was typed, and an answer is shown by another one.
      void Promise.resolve()
        .then(() => ask(view, 'signature', { pos, trigger }))
        .then((help) => view.dom.isConnected && view.state.selection.main.head === pos && view.dispatch({ effects: setSignature.of(help ? { pos, help: help as Signature } : null) }));
    }
  },
);

const closeSignature = (view: EditorView): boolean => {
  if (!view.state.field(signatureField)) return false;
  view.dispatch({ effects: setSignature.of(null) });
  return true;
};

// ── Problems ────────────────────────────────────────────────────────

const gutter = new Compartment();
let lastHere = '';

function diagnosticsOf(doc: Text): Diagnostic[] {
  return problems
    .map(({ start, end, severity, message, source }) => {
      const from = offsetOf(doc, start);
      return { from, to: Math.max(from, offsetOf(doc, end)), severity, message, source };
    })
    .sort((a, b) => a.from - b.from);
}

/** What is wrong at the cursor, else on its line. */
function problemHere(state: EditorState): string {
  const { head } = state.selection.main;
  const line = state.doc.lineAt(head);
  let here = '';
  let near = '';
  forEachDiagnostic(state, ({ message }, from, to) => {
    if (from <= head && head <= to) here ||= message;
    if (from <= line.to && to >= line.from) near ||= message;
  });
  return here || near;
}

const followProblems = EditorView.updateListener.of(({ state }) => {
  const text = problemHere(state);
  if (text === lastHere) return;
  lastHere = text;
  post({ type: 'problemHere', text });
});

const showProblems = (view: EditorView): void => view.dispatch(setDiagnostics(view.state, diagnosticsOf(view.state.doc)));

// ── The editor ──────────────────────────────────────────────────────

const look = EditorView.theme({
  '.cm-signature': { maxWidth: '90vw', padding: '4px 8px', fontFamily: 'ui-monospace, Menlo, monospace', whiteSpace: 'pre-wrap' },
  '.cm-signature b': { textDecoration: 'underline' },
  '.cm-tooltip.cm-tooltip-autocomplete > ul': { maxWidth: '92vw', maxHeight: '11em' },
  '.cm-tooltip.cm-tooltip-autocomplete > ul > li': { padding: '4px 8px' },
});

/** The suggestions, the problems and the counts of an editor; `heard` posts to the app. */
export function liveExtension(heard: Post): Extension {
  post = heard;
  return [
    autocompletion({ maxRenderedOptions: 80, override: [mergedCompletions] }),
    EditorState.languageData.of(() => [{ autocomplete: fromServer }, { autocomplete: completeAnyWord }]),
    Prec.high(
      keymap.of([
        { key: 'Tab', run: acceptCompletion },
        { key: 'Escape', run: closeSignature },
        { key: 'F8', run: nextDiagnostic, shift: previousDiagnostic, preventDefault: true },
      ]),
    ),
    typing,
    signatureField,
    signatures,
    gutter.of(able ? lintGutter() : []),
    followProblems,
    usageHints((view, relation) => post({ type: 'code', action: relation, at: symbolAt(view, view.state.selection.main.head) })),
    look,
  ];
}

/** What the file's server can be asked; null when there is none (any more). */
export function setLive(view: EditorView, next: Able | null): void {
  able = next;
  view.dispatch({ effects: gutter.reconfigure(able ? lintGutter() : []) });
  if (able) sendWhole(view);
}

export function setProblems(view: EditorView, next: Problem[]): void {
  problems = next;
  showProblems(view);
}

/** After another text was put in the editor: what is known of the file is shown in it again. */
export function afterLoad(view: EditorView): void {
  lastHere = '';
  if (problems.length) showProblems(view);
}

export const setUsages = (counts: UsageCount[]): void => showUsages(counts);
