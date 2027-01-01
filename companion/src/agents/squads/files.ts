// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The JSON files of the agents and of the squads on this device (Settings › Agents & Squads). The computer writes and reads
// their words (src/main/agents/agents-file/).
import { askAgents } from '@/agents/api';
import { pickJson, shareJson } from '@/files/json-file';
import { exportedAgentsText } from '@axiboard/shared/agents-squads-text';
import type { AgentsFileKind } from '@axiboard/shared/remote/dto-agents-squads';

/** As the computer takes it (remote-agents-squads.ts). */
const MOST_BYTES = 8 * 1024 * 1024;
/** The whole catalog is some megabytes, on a line that may be slow. */
export const FILE_TIMEOUT = { timeoutMs: 120_000 };

/** What came of it, in words. */
export async function exportAgents(kind: AgentsFileKind): Promise<string> {
  const { text, count } = await askAgents('get-agents-file', [kind, null], FILE_TIMEOUT);
  await shareJson(`axiboard-${kind}.json`, text, kind === 'squads' ? 'Export squads' : 'Export agents');
  return exportedAgentsText(kind, count);
}

/** Null when the user closes the picker. */
export const pickAgentsText = (): Promise<string | null> => pickJson(MOST_BYTES, 'This file is too large for a list of agents or of squads.');
