// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What main.ts gets from the modules it requires where it uses them, so that they load then (a test can cut those
// lines and run them as written): Node's require() answers `any`, these say what each id answers.

declare namespace NodeJS {
  interface Require {
    (id: './app/claude-account-watch'): typeof import('./app/claude-account-watch');
    (id: './app/commands-window'): import('./main-types').CommandsWindowModule;
    (id: './app/file-watch'): typeof import('./app/file-watch');
    (id: './app/git-windows'): typeof import('./app/git-windows');
    (id: './app/harness-watchers'): typeof import('./app/harness-watchers');
    (id: './app/hc-adopt'): typeof import('./app/hc-adopt');
    (id: './app/open-terminal'): typeof import('./app/open-terminal');
    (id: './app/open-terminal-launch'): typeof import('./app/open-terminal-launch');
    (id: './app/open-windows'): typeof import('./app/open-windows');
    (id: './app/pending-launch'): typeof import('./app/pending-launch');
    (id: './app/project-windows'): {
      createProjectWindows: typeof import('./app/project-windows').createProjectWindows;
      PROJECT_WINDOW_TABS: typeof import('./app/project-windows').PROJECT_WINDOW_TABS;
      PROJECT_WINDOW_RUN: typeof import('./app/project-windows').PROJECT_WINDOW_RUN;
    };
    (id: './app/projects-watcher'): typeof import('./app/projects-watcher');
    (id: './app/prompt-improver-window'): typeof import('./app/prompt-improver-window');
    (id: './app/squad-start'): typeof import('./app/squad-start');
    (id: './app/start-theme'): typeof import('./app/start-theme');
    (id: './app/terminal-io'): typeof import('./app/terminal-io');
    (id: './app/terminal-size'): typeof import('./app/terminal-size');
    (id: './app/web-window'): typeof import('./app/web-window');
    (id: './app/window-pin'): typeof import('./app/window-pin');
    (id: './app/wire-session-pty'): typeof import('./app/wire-session-pty');
    (id: './ipc/app'): typeof import('./ipc/app');
    (id: './ipc/claude-accounts'): typeof import('./ipc/claude-accounts');
    (id: './ipc/claude-hooks'): typeof import('./ipc/claude-hooks');
    (id: './ipc/commands'): typeof import('./ipc/commands');
    (id: './ipc/drafts'): typeof import('./ipc/drafts');
    (id: './ipc/files'): typeof import('./ipc/files');
    (id: './ipc/genui'): typeof import('./ipc/genui');
    (id: './ipc/git'): typeof import('./ipc/git');
    (id: './ipc/github'): typeof import('./ipc/github');
    (id: './ipc/knowledge'): typeof import('./ipc/knowledge');
    (id: './ipc/lsp'): typeof import('./ipc/lsp');
    (id: './ipc/process-usage'): typeof import('./ipc/process-usage');
    (id: './ipc/project-files'): typeof import('./ipc/project-files');
    (id: './ipc/projects'): typeof import('./ipc/projects');
    (id: './ipc/prompt-improver'): typeof import('./ipc/prompt-improver');
    (id: './ipc/remote'): typeof import('./ipc/remote');
    (id: './ipc/schedules'): typeof import('./ipc/schedules');
    (id: './ipc/sessions'): typeof import('./ipc/sessions');
    (id: './ipc/settings'): typeof import('./ipc/settings');
    (id: './ipc/shell'): typeof import('./ipc/shell');
    (id: './ipc/squads'): typeof import('./ipc/squads');
    (id: './ipc/task-manager'): typeof import('./ipc/task-manager');
    (id: './ipc/tasks'): typeof import('./ipc/tasks');
    (id: './ipc/terminals'): typeof import('./ipc/terminals');
    (id: './ipc/windows'): typeof import('./ipc/windows');
    (id: './ipc/worktrees'): typeof import('./ipc/worktrees');
    (id: './project-icon-render'): typeof import('./project-icon-render');
    (id: './pull-requests'): typeof import('./pull-requests');
  }
}
