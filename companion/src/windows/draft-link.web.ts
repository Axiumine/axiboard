// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { replaceDraft } from '@/dictation/dictation';
import { getDraft } from '@/sessions/drafts';

// On a computer each window is a page with drafts of its own: what is written in one goes to another from memory to memory,
// never in an address.
type Word = { op: 'ask'; id: string } | { op: 'text'; id: string; text: string } | { op: 'put'; id: string; text: string };

/** The window with the field can be gone: the improver then starts empty. */
const ANSWER_MS = 1000;
const channel = new BroadcastChannel('axiboard-drafts');
const say = (word: Word) => channel.postMessage(word);
const offered = new Set<string>();

function answer({ data }: MessageEvent<Word>): void {
  if (!offered.has(data.id)) return;
  if (data.op === 'ask') say({ op: 'text', id: data.id, text: getDraft(data.id).text });
  else if (data.op === 'put') replaceDraft(data.id, data.text);
}

export function offerDraft(id: string): void {
  if (!offered.size) channel.addEventListener('message', answer);
  offered.add(id);
}

export function readDraft(id: string): Promise<string> {
  return new Promise((resolve) => {
    const done = (text: string) => {
      clearTimeout(late);
      channel.removeEventListener('message', hear);
      resolve(text);
    };
    const hear = ({ data }: MessageEvent<Word>) => {
      if (data.op === 'text' && data.id === id) done(data.text);
    };
    const late = setTimeout(() => done(''), ANSWER_MS);
    channel.addEventListener('message', hear);
    say({ op: 'ask', id });
  });
}

export const putDraft = (id: string, text: string): void => say({ op: 'put', id, text });
