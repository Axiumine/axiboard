// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What main.ts gets from the modules it requires where it uses them, so that they load then (a test can cut those
// lines and run them as written): Node's require() answers `any`, these say what each id answers.

declare namespace NodeJS {
  interface Require {
    (id: './app/commands-window'): import('./main-types').CommandsWindowModule;
    (id: './app/squad-start'): typeof import('./app/squad-start');
    (id: './app/terminal-io'): typeof import('./app/terminal-io');
    (id: './app/terminal-size'): typeof import('./app/terminal-size');
    (id: './ipc/genui'): typeof import('./ipc/genui');
    (id: './ipc/sessions'): typeof import('./ipc/sessions');
    (id: './ipc/squads'): typeof import('./ipc/squads');
    (id: './ipc/terminals'): typeof import('./ipc/terminals');
    (id: './pull-requests'): typeof import('./pull-requests');
  }
}
