// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The words of the Lens, codebase-memory-mcp's own web page, on the computer, on a paired device and on the terminal.

/** What having it on means. The computer shows it before it turns it on, and a device too. */
const LENS_WARNING = 'The Lens has no login: any program on this computer can open it, and through it read every indexed project and start or delete indexes. It listens on 127.0.0.1 only; never publish its port through a tunnel.';

const LENS_WORDS = {
  unreached: 'The Lens could not be reached',
  off: 'The Lens is off',
  about: "The Lens is codebase-memory-mcp's own view of the graph: a 3D map of the whole codebase (Galaxy), the architecture, the decision record, coverage and the daemon.",
  turnOn: 'Turn the Lens on',
  silentWhy: "codebase-memory-mcp's daemon serves it, and reads this setting when it starts. The daemon is shared with your agents' sessions: it starts again, with the Lens, once they have all ended. Another program may also hold the port; change it in Settings › Node Knowledge.",
} as const;

const lensSilent = (port: number | string | undefined): string => `The Lens is not answering on port ${String(port)}`;

export { LENS_WARNING, LENS_WORDS, lensSilent };
