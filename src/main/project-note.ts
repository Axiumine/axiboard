// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A project's note, a file of the user's in its folder, and whether it has something in it.

export const NOTE_FILE = 'note.md';

/** What older versions wrote in a new note: its title and nothing else. */
export const GENERATED_NOTE = /^# [^\n]* note\s*$/;

/** True when the note holds something of the user's: not empty, and not only the title it was once made with. */
export const isWritten = (text: string): boolean => !!text.trim() && !GENERATED_NOTE.test(text);
