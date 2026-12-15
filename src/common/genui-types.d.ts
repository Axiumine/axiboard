// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A Generative UI an agent showed with the show_ui tool of the axiboard MCP server, as
// main keeps it (genui-store.ts) and the windows read it (window.api.getGenUi).

export interface GenUiRecord {
  /** 10 characters, A-Z a-z 0-9: the `axiboard-ui://<id>` of the tool's result. */
  id: string;
  /** The session that showed it, by the id it had then. */
  sessionId: string;
  projectId: string | null;
  title: string;
  /** The OpenUI Lang the agent wrote. */
  source: string;
  /** Milliseconds since the epoch. */
  createdAt: number;
}
