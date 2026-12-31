// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What an agent is told in a session, in words: the file each CLI reads by itself, and the parts of the text
// (src/main/agents/agent-context.ts), by the headings it writes, with how many characters each takes. Together they are
// the whole text.
//
// Shared with the phone app: no DOM, no Node.
import type { AgentCli } from './agent-profile';

/** The file of instructions each CLI reads by itself. */
const CLI_GUIDES: Readonly<Record<AgentCli, string>> = { claude: 'CLAUDE.md', codex: 'AGENTS.md', opencode: 'AGENTS.md' };

interface ContextPart {
  label: string;
  characters: number;
}

const HEADINGS = [
  ['\n\n## What you remember\n', 'Memory'],
  ['\n\n## Your skills\n', 'Skills'],
  ['\n\n## What you did recently in this project\n', 'Recent work'],
  ['\n\n## How to use Axiboard\n', 'How to use Axiboard'],
] as const;

function contextParts(text: string): ContextPart[] {
  if (!text) return [];
  // The last paragraph says how text others wrote is to be taken.
  const end = text.trimEnd().lastIndexOf('\n\n');
  const starts: { at: number; label: string }[] = [{ at: 0, label: 'Who it is and instructions' }];
  for (const [heading, label] of HEADINGS) {
    // The last one: the instructions may hold a heading of the same words.
    const at = text.lastIndexOf(heading);
    if (at >= 0) starts.push({ at, label });
  }
  if (end > 0) starts.push({ at: end, label: 'How to take what others wrote' });
  const sorted = [...starts];
  sorted.sort((a, b) => a.at - b.at);
  return sorted.map(({ at, label }, index) => ({ label, characters: (sorted[index + 1]?.at ?? text.length) - at }));
}

export { CLI_GUIDES, contextParts };
export type { ContextPart };
