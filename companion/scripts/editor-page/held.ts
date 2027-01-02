// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A text as the editor holds it: lines, where CRLF and a lone CR break one as LF does. A file that was not touched is
// told from an edited one by this, not by its characters, which the editor gives back with LF alone.
import { EditorState, type Text } from '@codemirror/state';

export const held = (text: string): Text => EditorState.create({ doc: text }).doc;
