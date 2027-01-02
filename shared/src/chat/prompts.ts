// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The user's own requests in a conversation: what they typed and the slash commands. Previous and Next prompt go from one to
// another, and the Prompts list names them, in the Chat of every app.
import type { ChatItem } from './transcript';

type Prompt = {
  id: string;
  /** On one line; what stands for a message of images alone. */
  label: string;
  time: number | undefined;
};

// Written by the CLI in the user's name when a turn is stopped: nothing they asked.
const INTERRUPTED = /^\[Request interrupted by user/;

function isPrompt(item: ChatItem): boolean {
  return (item.kind === 'user' || item.kind === 'command') && !INTERRUPTED.test(item.text);
}

/** Its text on one line, or what it holds when it is images alone. */
function labelOf(text: string, images: number): string {
  return text.replace(/\s+/g, ' ').trim() || (images === 1 ? 'Image' : `${images} images`);
}

function promptOf(item: ChatItem): Prompt[] {
  if ((item.kind !== 'user' && item.kind !== 'command') || !isPrompt(item)) return [];
  const images = item.kind === 'user' ? (item.images?.length ?? 0) : 0;
  const time = Date.parse(item.time ?? '');
  return [{ id: item.id, label: labelOf(item.text, images), time: Number.isNaN(time) ? undefined : time }];
}

/** The requests of a conversation, in its order. */
function promptsOf(items: readonly ChatItem[]): Prompt[] {
  return items.flatMap(promptOf);
}

export { isPrompt, promptsOf };
export type { Prompt };
