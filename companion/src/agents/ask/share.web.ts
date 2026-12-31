// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Each window of Axiboard Remote is a page with a memory of its own: what is put in a composer, and the text an Ask is
// about, are said to the others. A window opens its pages in the main one, which must hold the text by then.

import { putInComposer } from '@/agents/composer';
import { putHandoff, type Handoffs } from '@/agents/handoff';

type Shared = { words: { sessionId: string; words: string } } | { asked: Handoffs['ask'] };

const channel = new BroadcastChannel('axiboard-composer');
channel.addEventListener('message', (event: MessageEvent<Shared>) => {
  if ('words' in event.data) putInComposer(event.data.words.sessionId, event.data.words.words);
  else putHandoff('ask', event.data.asked);
});

export const shareWords = (sessionId: string, words: string): void => channel.postMessage({ words: { sessionId, words } } satisfies Shared);

export const shareAsked = (asked: Handoffs['ask']): void => channel.postMessage({ asked } satisfies Shared);
