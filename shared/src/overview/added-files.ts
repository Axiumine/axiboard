// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The files added to a project: the folder they go to, and what the place for more of them says in both apps.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { countOf } from './widgets/session-words';

/** In the project's folder. */
const ADDED_FILES_DIR = 'added-files';

const dropText = (total: number): string => (total ? 'Drop files here' : 'Drop a file here');
const addingText = (files: number): string => `Adding ${countOf(files, 'file')}…`;
const COPIED_TEXT = `Copied into ${ADDED_FILES_DIR}/`;

export { ADDED_FILES_DIR, addingText, COPIED_TEXT, dropText };
