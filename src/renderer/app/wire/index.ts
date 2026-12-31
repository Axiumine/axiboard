// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The composition root of the main window: the modules that must not import each other are given what they call of one
// another, before any install runs. Only islands/index.tsx (and tests) import it.
import { wireAgents } from './agents';
import { wireGit } from './git';
import { wireProjectPage } from './project-page';
import { wireProjects } from './projects';
import { wireSessions } from './sessions';
import { wireShell } from './shell';
import { wireTerminal } from './terminal';

export function wirePage(): void {
  wireAgents();
  wireGit();
  wireProjectPage();
  wireProjects();
  wireSessions();
  wireShell();
  wireTerminal();
}
