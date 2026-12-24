// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// knowledge-program.ts — what is said where codebase-memory-mcp, the program that makes the code graphs, is missing or too old:
// the Node Knowledge tab, and the widgets of the Overview that read its graphs.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.

/** The program of the code graphs on the computer, as the status says it was found. */
type GraphProgram = { found?: { path: string; version: string; ok?: boolean } | null; minimum?: string };

/** Why there is no program to make the code graphs with; null when there is one. */
function programTrouble({ found, minimum }: GraphProgram): { title: string; text: string } | null {
  if (found?.ok) return null;
  if (found) return { title: `codebase-memory-mcp ${found.version} is too old`, text: `This tab needs ${minimum} or later. The one found is at ${found.path}.` };
  return {
    title: 'Node Knowledge needs codebase-memory-mcp',
    text: 'codebase-memory-mcp indexes a repository into a code graph on this computer (MIT, by DeusData). Axiboard uses the one your coding agents use; none was found.',
  };
}

export { programTrouble };
