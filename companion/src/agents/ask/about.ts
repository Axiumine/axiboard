// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Ask an agent about a text selected on screen, from whatever window holds it.

import { openAsk } from '@/agents/routes';
import { shareAsked } from './share';

export function askAbout({ selection, ...from }: { selection: string; sessionId?: string; projectId?: string }): void {
  shareAsked({ selection });
  openAsk({ ...from, text: { selection } });
}
