// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Every language server as a project's Settings tab shows it (project-servers.ts).

import { SERVERS } from './servers';
import type { ServerCommand, ServerDef } from './servers';
import type { FoundEntry } from './detect';
import { savedFor, type LspConfig } from './project-servers-choices';

/** What lsp/locate.js finds for a server. */
export interface LocatedServer { bin: string; path: string }

export type Locate = (server: ServerDef) => Promise<LocatedServer | null>;

/** One server of the project's Settings. */
export interface ServerSummary {
  id: string;
  label: string;
  languages: string[];
  enabled: boolean;
  found: FoundEntry | null;
  installed: boolean;
  path: string | null;
  command: string;
  install: string;
  runsProjectCode: boolean;
  weight: ServerDef['weight'];
}

async function summarize(server: ServerDef, current: LspConfig, locate: Locate | null): Promise<ServerSummary> {
  const located = locate ? await locate(server).catch(() => null) : null;
  // Every server has a command to try.
  const [preferred] = server.commands as [ServerCommand, ...ServerCommand[]];
  return {
    id: server.id,
    label: server.label,
    languages: server.languages.map(l => l.id),
    enabled: savedFor(current.enabled, server.id) ?? false,
    found: savedFor(current.found, server.id) || null,
    installed: !!located,
    path: located ? located.path : null,
    command: located ? located.bin : preferred.bin,
    install: server.install,
    runsProjectCode: server.runsProjectCode,
    weight: server.weight,
  };
}

/** Every server, the ones found in the project's folders first. */
export async function serverSummaries(current: LspConfig, locate: Locate | null): Promise<ServerSummary[]> {
  const rows = await Promise.all(SERVERS.map((server) => summarize(server, current, locate)));
  return rows.sort((a, b) => (Number(!!b.found) - Number(!!a.found)) || (b.found ? b.found.files : 0) - (a.found ? a.found.files : 0) || a.label.localeCompare(b.label));
}
