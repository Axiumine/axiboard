// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The user's own requests in a conversation: what they typed and the slash
// commands, for the Prompts list and Previous/Next prompt.
import type { ChatItem } from '../../../../shared/src/chat/transcript';

export interface Prompt {
  id: string;
  /** On one line; what stands for a message of images alone. */
  label: string;
  time: number | undefined;
}

// Written by the CLI in the user's name when a turn is stopped: nothing they asked.
const INTERRUPTED = /^\[Request interrupted by user/;

/** Its text on one line, or what it holds when it is images alone. */
function labelOf(text: string, images: number): string {
  return text.replace(/\s+/g, ' ').trim() || (images === 1 ? 'Image' : `${images} images`);
}

function promptOf(item: ChatItem): Prompt[] {
  if (item.kind !== 'user' && item.kind !== 'command') return [];
  if (INTERRUPTED.test(item.text)) return [];
  const images = item.kind === 'user' ? (item.images?.length ?? 0) : 0;
  const time = Date.parse(item.time ?? '');
  return [{ id: item.id, label: labelOf(item.text, images), time: Number.isNaN(time) ? undefined : time }];
}

export const promptsOf = (items: ChatItem[]): Prompt[] => items.flatMap(promptOf);
