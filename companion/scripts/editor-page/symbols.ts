// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The symbols of the file shown, for Go to symbol, as the desktop's editor lists them (its editor/symbols.ts):
// the classes, functions, methods and types read from the syntax tree, the headings of Markdown, the top-level
// keys of JSON and YAML, the rules of CSS; the functions of a shell script, the tables of TOML and the stages
// of a Dockerfile, read from their lines. Read in the page, so they need no language server.

import { ensureSyntaxTree, syntaxTree } from '@codemirror/language';
import type { EditorState } from '@codemirror/state';

export interface FileSymbol {
  name: string;
  kind: string;
  /** From 0. */
  line: number;
  depth: number;
}

type Node = ReturnType<typeof syntaxTree>['topNode'];

/** Syntax-tree nodes that are symbols: their kind, and the child nodes that can hold their name. */
const SYMBOL_NODES: Record<string, [string, string[]]> = {
  ClassDeclaration: ['class', ['VariableDefinition', 'TypeDefinition', 'Definition']],
  FunctionDeclaration: ['function', ['VariableDefinition']],
  MethodDeclaration: ['method', ['PropertyDefinition', 'PrivatePropertyDefinition', 'Definition']],
  InterfaceDeclaration: ['interface', ['TypeDefinition', 'Definition']],
  TypeAliasDeclaration: ['type', ['TypeDefinition']],
  EnumDeclaration: ['enum', ['TypeDefinition', 'VariableDefinition', 'Definition']],
  ClassDefinition: ['class', ['VariableName']],
  FunctionDefinition: ['function', ['VariableName', 'FunctionDeclarator']],
  StructItem: ['struct', ['TypeIdentifier']],
  EnumItem: ['enum', ['TypeIdentifier']],
  TraitItem: ['interface', ['TypeIdentifier']],
  ImplItem: ['class', ['TypeIdentifier', 'ScopedTypeIdentifier', 'GenericType']],
  FunctionItem: ['function', ['BoundIdentifier']],
  ModItem: ['module', ['BoundIdentifier']],
  FunctionDecl: ['function', ['DefName']],
  MethodDecl: ['method', ['FieldName']],
  TypeSpec: ['type', ['DefName']],
  ClassSpecifier: ['class', ['TypeIdentifier']],
  StructSpecifier: ['struct', ['TypeIdentifier']],
  NamespaceDefinition: ['module', ['NamespaceIdentifier', 'Identifier']],
};

const DECLARATOR_NAMES = ['Identifier', 'ScopedIdentifier', 'FieldIdentifier', 'QualifiedIdentifier', 'DestructorName', 'OperatorName'];
const FUNCTION_VALUES = new Set(['ArrowFunction', 'FunctionExpression', 'ClassExpression']);

/** Symbols by line, for the languages without a syntax tree; the first group is the name, else the whole line. */
const LINE_SYMBOLS: [RegExp, [string, RegExp][]][] = [
  [
    /\.(sh|bash|zsh)$/i,
    [
      ['function', /^\s*([A-Za-z_][\w:.-]*)\s*\(\s*\)/],
      ['function', /^\s*function\s+([A-Za-z_][\w:.-]*)/],
    ],
  ],
  [/\.toml$/i, [['module', /^\s*\[\[?([^\]]+)]/]]],
  [
    /(^|\/)Dockerfile$/,
    [
      ['module', /^\s*FROM\s+\S+\s+AS\s+(\S+)/i],
      ['module', /^\s*FROM\s+\S/i],
    ],
  ],
  [/\.(diff|patch)$/i, [['file', /^\+\+\+ (?:b\/)?(.+)$/]]],
];

/** The text of the first child of `node` named in `names` (a C++ declarator looked into). */
function childName(state: EditorState, node: Node, names: string[]): string {
  for (let child = node.firstChild; child; child = child.nextSibling) {
    if (child.name === 'FunctionDeclarator' && names.includes('FunctionDeclarator')) {
      const inner = childName(state, child, DECLARATOR_NAMES);
      if (inner) return inner;
    } else if (names.includes(child.name)) return state.sliceDoc(child.from, child.to);
  }
  return '';
}

type Found = { name: string; kind: string; from: number; depth?: number; to?: number };

/** `const f = () => {}`: the variable named before a function or a class. */
function functionVariables(state: EditorState, node: Node): Found[] {
  const out: Found[] = [];
  let definition: Node | null = null;
  for (let child = node.firstChild; child; child = child.nextSibling) {
    if (child.name === 'VariableDefinition' || child.name === 'PropertyDefinition') definition = child;
    else if (FUNCTION_VALUES.has(child.name) && definition) {
      out.push({ name: state.sliceDoc(definition.from, definition.to), kind: child.name === 'ClassExpression' ? 'class' : 'function', from: definition.from });
      definition = null;
    }
  }
  return out;
}

/** A Markdown heading, a top-level key of JSON or YAML, or null for another node. */
function entryAt(state: EditorState, node: Node): Found | null {
  const heading = /^(?:ATXHeading|SetextHeading)(\d)$/.exec(node.name);
  if (heading) {
    const title = state.doc
      .lineAt(node.from)
      .text.replace(/^\s*#+\s*|\s+#+\s*$/g, '')
      .trim();
    return { name: title, kind: 'heading', from: node.from, depth: Number(heading[1]) - 1 };
  }
  const top = (node.name === 'Property' && node.parent?.name === 'Object' && node.parent.parent?.name === 'JsonText') || (node.name === 'Pair' && node.parent?.name === 'BlockMapping' && node.parent.parent?.name === 'Document');
  if (!top) return null;
  const key = node.getChild(node.name === 'Pair' ? 'Key' : 'PropertyName');
  return key ? { name: state.sliceDoc(key.from, key.to).replace(/^"|"$/g, ''), kind: 'key', from: node.from, depth: 0 } : null;
}

/** What a node of the tree names. */
function namedBy(state: EditorState, node: Node): Found[] {
  if (node.name === 'VariableDeclaration' || node.name === 'PropertyDeclaration') return functionVariables(state, node);
  if (node.name === 'RuleSet') {
    const block = node.getChild('Block');
    const selector = state
      .sliceDoc(node.from, block ? block.from : node.to)
      .replace(/\s+/g, ' ')
      .trim();
    return [{ name: selector, kind: 'selector', from: node.from, to: node.to }];
  }
  const entry = entryAt(state, node);
  if (entry) return [entry];
  const spec = SYMBOL_NODES[node.name];
  return spec ? [{ name: childName(state, node, spec[1]), kind: spec[0], from: node.from, to: node.to }] : [];
}

function lineSymbols(state: EditorState, filename: string): FileSymbol[] {
  const rules = LINE_SYMBOLS.find(([file]) => file.test(filename))?.[1] ?? [];
  const out: FileSymbol[] = [];
  for (let n = 1; rules.length && n <= state.doc.lines; n++) {
    const { text } = state.doc.line(n);
    for (const [kind, re] of rules) {
      const match = re.exec(text);
      if (!match) continue;
      out.push({ name: (match[1] ?? text).trim(), kind, line: n - 1, depth: 0 });
      break;
    }
  }
  return out;
}

/** The symbols in order; `depth` counts those around each one. */
export function fileSymbols(state: EditorState, filename: string): FileSymbol[] {
  const tree = ensureSyntaxTree(state, state.doc.length, 500) || syntaxTree(state);
  const symbols: FileSymbol[] = [];
  const around: number[] = []; // where the symbols around the walk end
  tree.iterate({
    enter: (ref) => {
      for (const { name, kind, from, depth, to } of namedBy(state, ref.node)) {
        if (!name) continue;
        while (around.length && around[around.length - 1]! <= from) around.pop();
        symbols.push({ name, kind, line: state.doc.lineAt(from).number - 1, depth: depth ?? around.length });
        if (to !== undefined) around.push(to);
      }
    },
  });
  return symbols.length ? symbols : lineSymbols(state, filename);
}
