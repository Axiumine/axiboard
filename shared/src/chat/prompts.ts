// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The user's own requests in a conversation: what they typed and the slash commands. Previous and Next prompt go from one to
// another, in the Chat of every app.
import type { ChatItem } from './transcript';

// Written by the CLI in the user's name when a turn is stopped: nothing they asked.
const INTERRUPTED = /^\[Request interrupted by user/;

function isPrompt(item: ChatItem): boolean {
  return (item.kind === 'user' || item.kind === 'command') && !INTERRUPTED.test(item.text);
}

export { isPrompt };
