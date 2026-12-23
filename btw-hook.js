// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Does nothing and ends with 0. Earlier versions could add a SubagentStop hook to the user's Claude settings that
// calls this exact path; the app takes it out at its start (claude-hook-settings.ts), but a session opened before the
// update still has it and must not run a missing file. Never move or remove it.
process.exitCode = 0;
