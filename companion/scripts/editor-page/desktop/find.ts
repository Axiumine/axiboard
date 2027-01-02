// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the desktop's minimap asks of the desktop's find.ts: the matches of a search. This page marks its own in the text
// (../find.ts), and none in the minimap: the field is never put in an editor.
import { StateField } from '@codemirror/state';

export const searchState = StateField.define<null>({ create: () => null, update: () => null });
