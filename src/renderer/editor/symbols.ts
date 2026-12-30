// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Go to Symbol in the file (Cmd/Ctrl+Shift+O), as VS Code's: the classes,
// functions, methods and types of the code, the headings of Markdown, the
// top-level keys of JSON and YAML, the rules of CSS, read from the syntax
// tree; the functions of a shell script, the tables of TOML and the stages of
// a Dockerfile, read from their lines. A list filtered as you type; moving
// in it shows each symbol, Enter goes there, Escape goes back.
import { EditorView, keymap } from '@codemirror/view';
import { EditorSelection } from '@codemirror/state';
import type { EditorState } from '@codemirror/state';
import type { SyntaxNode } from '@lezer/common';
import { ensureSyntaxTree, syntaxTree } from '@codemirror/language';
import { languageNameField } from './languages';
import { present } from '../../common/present';

/** A symbol of the text: see documentSymbols. */
interface DocumentSymbol {
  name: string;
  kind: string;
  from: number;
  depth: number;
  container: string;
}

/** A symbol as the walk finds it: its depth is the symbols around it unless it says so. */
type FoundSymbol = Omit<DocumentSymbol, 'depth' | 'container'> & { depth?: number };

/** How a line of a language without a syntax tree makes a symbol. */
interface LineRule {
  re: RegExp;
  kind: string;
  whole?: boolean;
}

/** The symbol list of an editor's parent element (createSymbolPicker). */
interface SymbolPicker {
  open(): void;
  close(options?: { focus?: boolean; restore?: boolean }): void;
  isOpen(): boolean;
}

/** The parent element of an editor, with the find, go-to-line and symbol bars it keeps. */
type EditorParent = HTMLElement & {
  _cmSearchBar?: { close(options?: { focus?: boolean }): void };
  _cmGotoLine?: { close(options?: { focus?: boolean }): void };
  _cmSymbolPicker?: SymbolPicker;
};

/** Syntax-tree nodes that are symbols: their kind, and the child nodes that can hold their name. */
const SYMBOL_NODES: Record<string, { kind: string; names: string[] }> = {
  // JavaScript and TypeScript
  ClassDeclaration: { kind: 'class', names: ['VariableDefinition', 'TypeDefinition', 'Definition'] },
  FunctionDeclaration: { kind: 'function', names: ['VariableDefinition'] },
  MethodDeclaration: { kind: 'method', names: ['PropertyDefinition', 'PrivatePropertyDefinition', 'Definition'] },
  InterfaceDeclaration: { kind: 'interface', names: ['TypeDefinition', 'Definition'] },
  TypeAliasDeclaration: { kind: 'type', names: ['TypeDefinition'] },
  EnumDeclaration: { kind: 'enum', names: ['TypeDefinition', 'VariableDefinition', 'Definition'] },
  // Python, and C++ (whose name is in its FunctionDeclarator)
  ClassDefinition: { kind: 'class', names: ['VariableName'] },
  FunctionDefinition: { kind: 'function', names: ['VariableName', 'FunctionDeclarator'] },
  // Rust
  StructItem: { kind: 'struct', names: ['TypeIdentifier'] },
  EnumItem: { kind: 'enum', names: ['TypeIdentifier'] },
  TraitItem: { kind: 'interface', names: ['TypeIdentifier'] },
  ImplItem: { kind: 'class', names: ['TypeIdentifier', 'ScopedTypeIdentifier', 'GenericType'] },
  FunctionItem: { kind: 'function', names: ['BoundIdentifier'] },
  ModItem: { kind: 'module', names: ['BoundIdentifier'] },
  // Go
  FunctionDecl: { kind: 'function', names: ['DefName'] },
  MethodDecl: { kind: 'method', names: ['FieldName'] },
  TypeSpec: { kind: 'type', names: ['DefName'] },
  // C++
  ClassSpecifier: { kind: 'class', names: ['TypeIdentifier'] },
  StructSpecifier: { kind: 'struct', names: ['TypeIdentifier'] },
  NamespaceDefinition: { kind: 'module', names: ['NamespaceIdentifier', 'Identifier'] },
};

const DECLARATOR_NAMES = ['Identifier', 'ScopedIdentifier', 'FieldIdentifier', 'QualifiedIdentifier', 'DestructorName', 'OperatorName'];
const FUNCTION_VALUES = new Set(['ArrowFunction', 'FunctionExpression', 'ClassExpression']);

function nodeText(state: EditorState, node: SyntaxNode): string {
  return state.sliceDoc(node.from, node.to);
}

/** The text of the first child of `node` named in `names` (a C++ declarator looked into). */
function childName(state: EditorState, node: SyntaxNode, names: string[]): string {
  for (let child = node.firstChild; child; child = child.nextSibling) {
    if (child.name === 'FunctionDeclarator' && names.includes('FunctionDeclarator')) {
      const inner = childName(state, child, DECLARATOR_NAMES);
      if (inner) return inner;
    } else if (names.includes(child.name)) return nodeText(state, child);
  }
  return '';
}

/** `const f = () => {}` and `x = function () {}`: the variable named before a function or class. */
function functionVariables(state: EditorState, node: SyntaxNode): FoundSymbol[] {
  const out: FoundSymbol[] = [];
  let definition: SyntaxNode | null = null;
  for (let child = node.firstChild; child; child = child.nextSibling) {
    if (child.name === 'VariableDefinition' || child.name === 'PropertyDefinition') definition = child;
    else if (FUNCTION_VALUES.has(child.name) && definition) {
      out.push({ name: nodeText(state, definition), kind: child.name === 'ClassExpression' ? 'class' : 'function', from: definition.from });
      definition = null;
    }
  }
  return out;
}

const HEADING = /^(?:ATXHeading|SetextHeading)(\d)$/;

/** Adds a symbol, under the ones around it; `node`, when given, holds the symbols that follow inside it. */
type PushSymbol = (symbol: FoundSymbol, node?: SyntaxNode | null) => void;

/** The collector of the walk: each symbol gets its depth and the name of the one around it. */
function collector(symbols: DocumentSymbol[]): PushSymbol {
  const stack: { to: number; name: string }[] = []; // [{ to, name }] the symbols the cursor of the walk is inside
  return (symbol, node) => {
    while (stack.length && present(stack.at(-1), 'the symbol around').to <= symbol.from) stack.pop();
    const container = stack.length ? present(stack.at(-1), 'the symbol around').name : '';
    symbols.push({ ...symbol, depth: symbol.depth ?? stack.length, container });
    if (node) stack.push({ to: node.to, name: symbol.name });
  };
}

/** The entries of a JSON or YAML file's own level: the node and what is around it, the child that names it and the name it reads. */
const TOP_KEYS = [
  { node: 'Property', inside: 'Object', under: 'JsonText', child: 'PropertyName', read: (text: string) => text.replace(/^"|"$/g, '') },
  { node: 'Pair', inside: 'BlockMapping', under: 'Document', child: 'Key', read: (text: string) => text },
];

/** A Markdown heading's words: without the #s that open it and, after a blank, those that close it. */
function atxTitle(line: string): string {
  const text = line.replace(/^\s*#+\s*/, '');
  const trimmed = text.trimEnd();
  let start = trimmed.length;
  while (trimmed.charAt(start - 1) === '#') start--;
  const closed = start < trimmed.length && /\s/.test(trimmed.charAt(start - 1));
  return closed ? trimmed.slice(0, start).trimEnd() : text;
}

/** A node of the tree as the walk meets it. */
type TreeRef = { name: string; from: number; to: number; node: SyntaxNode };

/** A CSS rule, named by its selector; the rules inside it are its own. */
function pushRuleSet(state: EditorState, ref: TreeRef, push: PushSymbol): void {
  const block = ref.node.getChild('Block');
  const selector = state
    .sliceDoc(ref.from, block ? block.from : ref.to)
    .replace(/\s+/g, ' ')
    .trim();
  /* v8 ignore else -- @preserve a RuleSet starts at its selector */ if (selector) push({ name: selector, kind: 'selector', from: ref.from }, ref.node);
}

/** A declaration of SYMBOL_NODES, named by one of its children. */
function pushDeclaration(state: EditorState, ref: TreeRef, push: PushSymbol): void {
  const spec = SYMBOL_NODES[ref.name];
  if (!spec) return;
  const symbolName = childName(state, ref.node, spec.names);
  if (symbolName) push({ name: symbolName, kind: spec.kind, from: ref.from }, ref.node);
}

/** Adds what a node of the tree names; false when its children are not walked. */
function enterNode(state: EditorState, ref: TreeRef, push: PushSymbol): boolean | undefined {
  const { name, node } = ref;
  const heading = HEADING.exec(name);
  if (heading) {
    const line = state.doc.lineAt(ref.from).text;
    const title = name.startsWith('ATX') ? atxTitle(line) : line.trim();
    if (title) push({ name: title, kind: 'heading', from: ref.from, depth: Number(heading[1]) - 1 });
    return false;
  }
  const entry = TOP_KEYS.find((top) => top.node === name && node.parent?.name === top.inside && node.parent.parent?.name === top.under);
  if (entry) {
    const key = node.getChild(entry.child);
    if (key) push({ name: entry.read(nodeText(state, key)), kind: 'key', from: ref.from, depth: 0 });
    return false;
  }
  if (name === 'RuleSet') pushRuleSet(state, ref, push);
  else if (name === 'VariableDeclaration' || name === 'PropertyDeclaration') for (const symbol of functionVariables(state, node)) push(symbol, null);
  else pushDeclaration(state, ref, push);
  return undefined;
}

/**
 * The symbols of the editor's text, in order: { name, kind, from, depth,
 * container }. `depth` counts the symbols around it (a heading's level for
 * Markdown); `container` is the name of the one it is in.
 */
function documentSymbols(state: EditorState, { timeout = 200 }: { timeout?: number } = {}): DocumentSymbol[] {
  const tree = ensureSyntaxTree(state, state.doc.length, timeout) || syntaxTree(state);
  const symbols: DocumentSymbol[] = [];
  const push = collector(symbols);
  tree.iterate({ enter: (ref) => enterNode(state, ref, push) });
  if (symbols.length) return symbols;
  return lineSymbols(state);
}

/** Languages without a syntax tree (CodeMirror's legacy modes): their symbols by line. */
const LINE_SYMBOLS: Record<string, LineRule[]> = {
  // `name()`, else `function name`.
  Shell: [
    { re: /^\s*([A-Za-z_][\w:.-]*)\s*\(\s*\)/, kind: 'function' },
    { re: /^\s*function\s+([A-Za-z_][\w:.-]*)/, kind: 'function' },
  ],
  // [table] and [[array of tables]]: what is between the brackets.
  TOML: [{ re: /^\s*\[(?:\[(?=[^\]]))?([^\]]*)]/, kind: 'module' }],
  // A stage's name, else the whole FROM line.
  Dockerfile: [
    { re: /^\s*FROM\s+\S+\s+AS\s+(\S+)/i, kind: 'module' },
    { re: /^\s*FROM\s+\S/i, kind: 'module', whole: true },
  ],
  Diff: [{ re: /^\+\+\+ (?:b\/)?(.+)$/, kind: 'file' }],
};

function lineSymbols(state: EditorState): DocumentSymbol[] {
  const rules = LINE_SYMBOLS[String(state.field(languageNameField, false))];
  if (!rules) return [];
  const out: DocumentSymbol[] = [];
  for (let n = 1; n <= state.doc.lines; n++) {
    const line = state.doc.line(n);
    for (const rule of rules) {
      const m = rule.re.exec(line.text);
      if (!m) continue;
      /* v8 ignore next -- @preserve every rule has a group or is `whole` */
      const name = (m[1] || (rule.whole ? line.text.trim() : '')).trim();
      if (name) {
        out.push({ name, kind: rule.kind, from: line.from, depth: 0, container: '' });
        break;
      }
    }
  }
  return out;
}

/**
 * How well `query` matches `name`: its letters in order (a subsequence), case
 * ignored; a match at the start or in one piece scores higher. -1 when it does
 * not match.
 */
function matchScore(name: string, query: string): number {
  if (!query) return 0;
  const text = name.toLowerCase();
  const q = query.toLowerCase();
  const at = text.indexOf(q);
  if (at === 0) return 1000 - text.length;
  if (at > 0) return 500 - at;
  let i = 0;
  for (const ch of text) if (ch === q[i]) i++;
  return i === q.length ? 100 - text.length : -1;
}

/** The symbols `query` matches, best first (in document order when the query is empty). */
function filterSymbols(symbols: DocumentSymbol[], query: string): DocumentSymbol[] {
  if (!query) return symbols;
  return symbols
    .map((symbol, index) => ({ symbol, index, score: matchScore(symbol.name, query) }))
    .filter((s) => s.score >= 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((s) => s.symbol);
}

const KIND_ICONS: Record<string, string> = {
  class: 'C',
  struct: 'S',
  interface: 'I',
  type: 'T',
  enum: 'E',
  function: 'ƒ',
  method: 'm',
  module: '{}',
  heading: '#',
  key: 'k',
  selector: '.',
  file: '±',
};

/** A symbol list's parts and what it shows now. */
interface Picker {
  readonly view: EditorView;
  readonly box: HTMLDivElement;
  readonly input: HTMLInputElement;
  readonly list: Element;
  symbols: DocumentSymbol[];
  shown: DocumentSymbol[];
  active: number;
  original: { selection: EditorSelection; head: number } | null;
}

function symbolRow(picker: Picker, symbol: DocumentSymbol, i: number): HTMLDivElement {
  const row = document.createElement('div');
  row.className = `cm-symbol-row${i === picker.active ? ' active' : ''}`;
  row.setAttribute('role', 'option');
  row.style.paddingLeft = `${8 + Math.min(symbol.depth, 6) * 12}px`;
  const icon = document.createElement('span');
  icon.className = `cm-symbol-kind cm-symbol-kind-${symbol.kind}`;
  /* v8 ignore next -- @preserve every kind has an icon */ icon.textContent = KIND_ICONS[symbol.kind] || '•';
  const name = document.createElement('span');
  name.className = 'cm-symbol-name';
  name.textContent = symbol.name;
  row.append(icon, name);
  if (symbol.container) {
    const container = document.createElement('span');
    container.className = 'cm-symbol-container';
    container.textContent = symbol.container;
    row.appendChild(container);
  }
  row.addEventListener('mousedown', (e) => {
    e.preventDefault();
    picker.active = i;
    accept(picker);
  });
  return row;
}

function render(picker: Picker): void {
  const { list } = picker;
  picker.shown = filterSymbols(picker.symbols, picker.input.value.trim());
  picker.active = Math.min(picker.active, Math.max(0, picker.shown.length - 1));
  list.replaceChildren(...picker.shown.slice(0, 500).map((symbol, i) => symbolRow(picker, symbol, i)));
  if (!picker.shown.length) {
    const empty = document.createElement('div');
    empty.className = 'cm-symbol-empty';
    empty.textContent = picker.symbols.length ? 'No matching symbols' : 'No symbols in this file';
    list.appendChild(empty);
  }
  preview(picker);
}

/** Marks the active row and shows its symbol in the text. */
function preview({ view, list, shown, active }: Picker): void {
  const symbol = shown[active];
  list.querySelectorAll('.cm-symbol-row').forEach((row, i) => row.classList.toggle('active', i === active));
  // Not every DOM scrolls (jsdom).
  const row: Partial<Pick<Element, 'scrollIntoView'>> | undefined = list.children[active];
  if (row?.scrollIntoView) row.scrollIntoView({ block: 'nearest' });
  if (symbol) view.dispatch({ effects: EditorView.scrollIntoView(symbol.from, { y: 'center' }) });
}

function accept(picker: Picker): void {
  const symbol = picker.shown[picker.active];
  if (!symbol) return;
  picker.original = null;
  closePicker(picker);
  picker.view.dispatch({ selection: EditorSelection.cursor(symbol.from), effects: EditorView.scrollIntoView(symbol.from, { y: 'center' }) });
}

function openPicker(picker: Picker): void {
  const { view, input } = picker;
  picker.symbols = documentSymbols(view.state);
  picker.original = { selection: view.state.selection, head: view.state.selection.main.head };
  input.value = '';
  picker.active = 0;
  // Start on the symbol the cursor is in.
  const head = view.state.selection.main.head;
  for (const [i, symbol] of picker.symbols.entries()) if (symbol.from <= head) picker.active = i;
  picker.box.style.display = 'flex';
  render(picker);
  input.focus();
}

/** Hide the list; with `restore`, back to where the cursor was before it (Escape). */
function closePicker(picker: Picker, { focus = true, restore = true }: { focus?: boolean; restore?: boolean } = {}): void {
  const { view, box, original } = picker;
  if (box.style.display === 'none') return;
  box.style.display = 'none';
  if (original && restore) {
    view.dispatch({ selection: original.selection, effects: EditorView.scrollIntoView(original.head, { y: 'center' }) });
    picker.original = null;
  }
  picker.original = null;
  if (focus) view.focus();
}

/** Moves the active row by `by`, to the list's ends at most. */
function moveBy(picker: Picker, by: number): void {
  picker.active = by > 0 ? Math.min(picker.shown.length - 1, picker.active + by) : Math.max(0, picker.active + by);
  preview(picker);
}

const MOVES: Partial<Record<string, number>> = { ArrowDown: 1, ArrowUp: -1, PageDown: 10, PageUp: -10 };

function pickerKey(picker: Picker, e: KeyboardEvent): void {
  const move = MOVES[e.key];
  if (e.key === 'Escape') {
    closePicker(picker);
    e.preventDefault();
    e.stopPropagation();
  } else if (move !== undefined) {
    moveBy(picker, move);
    e.preventDefault();
  } else if (e.key === 'Enter') {
    accept(picker);
    e.preventDefault();
  }
}

/** The list's element in `parent`, with its field. */
function pickerBox(parent: HTMLElement): HTMLDivElement {
  const box = document.createElement('div');
  box.className = 'cm-symbol-picker';
  box.style.display = 'none';
  box.innerHTML = `
    <input type="text" class="terminal-search-input cm-symbol-input" placeholder="Go to symbol in the file" aria-label="Go to symbol" spellcheck="false" />
    <div class="cm-symbol-list" role="listbox"></div>
  `;
  if (getComputedStyle(parent).position === 'static') parent.style.position = 'relative';
  parent.appendChild(box);
  return box;
}

function createSymbolPicker(parent: HTMLElement, view: EditorView): SymbolPicker {
  const box = pickerBox(parent);
  const input = present(box.querySelector('input'), 'symbol field');
  const list = present(box.querySelector('.cm-symbol-list'), 'symbol list');
  const picker: Picker = { view, box, input, list, symbols: [], shown: [], active: 0, original: null };

  const close: SymbolPicker['close'] = (options) => closePicker(picker, options);
  input.addEventListener('input', () => {
    picker.active = 0;
    render(picker);
  });
  input.addEventListener('keydown', (e: KeyboardEvent) => pickerKey(picker, e));
  input.addEventListener('blur', () =>
    setTimeout(() => {
      if (!box.contains(document.activeElement)) close({ focus: false, restore: false });
    }, 0),
  );

  return { open: () => openPicker(picker), close, isOpen: () => box.style.display !== 'none' };
}

function openSymbolPicker(view: EditorView): boolean {
  const parent: EditorParent | null = view.dom.parentElement;
  if (!parent) return false;
  if (parent._cmSearchBar) parent._cmSearchBar.close({ focus: false });
  if (parent._cmGotoLine) parent._cmGotoLine.close({ focus: false });
  if (!parent._cmSymbolPicker) parent._cmSymbolPicker = createSymbolPicker(parent, view);
  parent._cmSymbolPicker.open();
  return true;
}

const symbolKeymap = keymap.of([{ key: 'Mod-Shift-o', run: openSymbolPicker, scope: 'editor ax-editor-keys', preventDefault: true }]);

export { documentSymbols, filterSymbols, matchScore, openSymbolPicker, symbolKeymap };
