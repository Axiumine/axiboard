// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What main.ts gets from the modules it requires, rather than imports: Node's require() answers `any`,
// these say what each id answers.

declare namespace NodeJS {
  interface Require {
    (id: './app/commands-window'): import('./main-types').CommandsWindowModule;
    (id: 'electron-reloader'): (entry: NodeJS.Module, options: { watchRenderer: boolean }) => unknown;
  }
}
