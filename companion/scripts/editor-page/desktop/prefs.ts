// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the desktop's usage hints ask of the desktop's prefs.ts: here the app says when there are any (../live.ts).
import { Facet } from '@codemirror/state';

interface EditorContext {
  file: string | null;
  compact: boolean;
  merge: boolean;
}
export const editorContext = Facet.define<EditorContext, EditorContext>({ combine: ([given]) => given ?? { file: 'file', compact: false, merge: false } });
export const readPref = (): boolean => true;
export const onPrefChange = (): (() => void) => () => {};
