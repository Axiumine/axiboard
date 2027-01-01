// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The two keys the desktop's editor does more with than a textarea: Enter keeps the indentation, Tab indents the
// selected lines and Shift+Tab takes a step off.
import type { TextareaRenderable } from '@opentui/core';
import type { IndentationSetting } from '@axiboard/shared/editor-text';
import type { RefObject } from 'react';
import { useTextKeys } from '../../ui/text-keys';
import { edit } from './editor-commands';
import type { Doc } from './editor-doc';
import { indentLines, newLine, outdentLines } from './editor-lines';

export function useIndentKeys(area: RefObject<TextareaRenderable | null>, live: boolean, indent: IndentationSetting): void {
  const done = (change: (doc: Doc) => Doc | null): boolean => {
    edit(area.current, change);
    return true;
  };
  useTextKeys(live, (key) => {
    if (key.ctrl || key.meta) return false;
    if (key.name === 'tab') return done((doc) => (key.shift ? outdentLines(doc, indent) : indentLines(doc, indent)));
    return key.name === 'return' && !key.shift && done((doc) => newLine(doc, indent));
  });
}
