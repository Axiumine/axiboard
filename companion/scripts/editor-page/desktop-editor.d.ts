// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The parts of the desktop's editor that this page is built with (src/renderer/editor in the root), as far as it uses them.
// There is one copy of each: scripts/build-editor-html.mjs takes them from there, with this folder's CodeMirror, and stops
// when one no longer exports what is named here.
declare module 'desktop-editor/text-commands' {
  import type { EditorView } from '@codemirror/view';
  type Command = (view: EditorView) => boolean;
  export const sortLinesAscending: Command;
  export const sortLinesDescending: Command;
  export const deleteDuplicateLines: Command;
  export const trimTrailingWhitespace: Command;
  export const joinLines: Command;
  export const upperCase: Command;
  export const lowerCase: Command;
  export const toTitleCase: Command;
}

declare module 'desktop-editor/indentation' {
  import type { ChangeSpec, Compartment, EditorState, Extension } from '@codemirror/state';
  export interface IndentationSetting {
    insertSpaces: boolean;
    size: number;
  }
  export const indentCompartment: Compartment;
  export function detectIndentation(text?: string | null): IndentationSetting;
  export function indentationConfig(setting: IndentationSetting): Extension;
  export function currentIndentation(state: EditorState): IndentationSetting;
  export function convertIndentationChanges(state: EditorState, setting: IndentationSetting): ChangeSpec[];
}

declare module 'desktop-editor/sticky-scroll' {
  import type { Extension } from '@codemirror/state';
  export function stickyScroll(): Extension[];
}

declare module 'desktop-editor/minimap' {
  import type { Extension } from '@codemirror/state';
  export function minimap(): Extension[];
}

declare module 'desktop-editor/completions' {
  import type { CompletionContext, CompletionResult } from '@codemirror/autocomplete';
  export function mergedCompletions(context: CompletionContext): Promise<CompletionResult | null>;
}

declare module 'desktop-editor/usage-hints' {
  import type { Extension } from '@codemirror/state';
  import type { EditorView } from '@codemirror/view';
  export function usageHints(goTo: (view: EditorView, relation: 'usages' | 'implementations') => unknown): Extension;
}
