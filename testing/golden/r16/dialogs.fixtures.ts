// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The scenarios the session dialogs and launch helpers are captured and
// compared with (legacy/dialogs.js: showNewSessionDialog, showResumeSessionDialog,
// showAddProjectDialog, showNewSessionPopover, launchTerminalSession,
// openRawTerminalSession, forkSession, resolveDefaultSessionOptions,
// runtimeLabel): made-up demo data and the steps to drive them, written once
// against an abstract Driver. The legacy capture (dialogs.capture.test.ts)
// runs them on dialogs.js and writes the goldens; the TypeScript and React
// twin (src/renderer/views/dialogs/dialogs.golden.test.tsx) runs the same
// steps and must match them.

import type { Scenario } from './dialogs-world';
import { settings, EFFECTIVE, PROJECT, START, CANCEL, BODY, TAG_PROJECT, TRACK_PROJECT, MORE, FIELD, SESSION } from './dialogs-world';
import { POPOVER_SCENARIOS } from './dialogs-popover.fixtures';
export { createWorld, outcomeOf, stepOf } from './dialogs-world';
export type { Driver, Op } from './dialogs-world';

export { installLayout, placeAnchor } from './popover-layout';

export const SCENARIOS: Record<string, Scenario> = {
  // ---- New session dialog ----
  'new-claude-start': {
    results: settings(EFFECTIVE),
    async run(d) {
      await d.call({ op: 'newSession', project: PROJECT });
      d.snap('open');
      await d.click('[data-permission="acceptEdits"]');
      await d.click(START);
      d.snap('started');
    },
  },
  'new-codex-cancel': {
    results: settings({ codexSandbox: 'read-only' }),
    async run(d) {
      await d.call({ op: 'newSession', project: PROJECT, runtime: 'codex' });
      d.snap('open');
      await d.click(CANCEL);
      d.snap('cancelled');
      await d.keydown(BODY, 'Escape');
      await d.keydown(BODY, 'Enter', { ctrlKey: true });
      d.snap('keys-after-close-do-nothing');
    },
  },
  'new-opencode-title': {
    results: settings(undefined),
    async run(d) {
      await d.call({ op: 'newSession', project: TAG_PROJECT, runtime: 'opencode' });
      d.snap('open');
      await d.click(START);
      d.snap('started');
    },
  },
  'new-unknown-runtime-title': {
    async run(d) {
      await d.call({ op: 'newSession', project: PROJECT, runtime: 'future-cli' });
      d.snap('open');
    },
  },
  'new-on-start-callback': {
    results: settings(EFFECTIVE),
    async run(d) {
      await d.call({ op: 'newSession', project: TRACK_PROJECT, runtime: 'claude', overrides: { model: 'sonnet', worktree: true }, onStart: true });
      d.snap('open-with-overrides');
      await d.keydown(BODY, 'Enter', { metaKey: true });
      d.snap('started-by-meta-enter');
    },
  },
  'new-escape-closes': {
    results: settings(EFFECTIVE),
    async run(d) {
      await d.call({ op: 'newSession', project: PROJECT });
      await d.keydown(BODY, 'a');
      await d.keydown(BODY, 'Enter');
      d.snap('other-keys-keep-open');
      await d.keydown(BODY, 'Escape');
      d.snap('escaped');
    },
  },
  'new-ctrl-enter-starts': {
    results: settings(EFFECTIVE),
    async run(d) {
      await d.call({ op: 'newSession', project: PROJECT });
      await d.click(MORE);
      await d.input(`${FIELD('model')} input`, 'haiku');
      await d.keydown(`${FIELD('model')} input`, 'Enter', { ctrlKey: true });
      d.snap('started-by-ctrl-enter');
    },
  },
  'new-error-then-fixed': {
    results: settings(EFFECTIVE),
    async run(d) {
      await d.call({ op: 'newSession', project: PROJECT });
      await d.click(MORE);
      await d.input(`${FIELD('allowedTools')} input`, 'bad\u0001tool');
      await d.click(START);
      d.snap('error-shown');
      await d.input(`${FIELD('allowedTools')} input`, 'Read');
      await d.click(START);
      d.snap('started');
    },
  },
  'new-backdrop-click-keeps-open': {
    results: settings(EFFECTIVE),
    async run(d) {
      await d.call({ op: 'newSession', project: PROJECT });
      await d.click('.new-session-overlay');
      await d.click('.new-session-dialog');
      d.snap('still-open');
    },
  },
  'new-invalid-overrides-rejects': {
    results: settings(EFFECTIVE),
    async run(d) {
      await d.call({ op: 'newSession', project: PROJECT, overrides: { bogus: true } });
      d.snap('nothing-opened');
    },
  },
  'new-two-dialogs': {
    results: settings(EFFECTIVE),
    async run(d) {
      await d.call({ op: 'newSession', project: PROJECT, runtime: 'claude' });
      await d.call({ op: 'newSession', project: PROJECT, runtime: 'codex' });
      d.snap('both-open');
      await d.keydown(BODY, 'Escape');
      d.snap('both-closed');
    },
  },

  // ---- Resume dialog ----
  'resume-claude-default-callback': {
    results: settings(EFFECTIVE),
    async run(d) {
      await d.call({ op: 'resume', session: SESSION });
      d.snap('open');
      await d.click(START);
      d.snap('resumed');
    },
  },
  'resume-codex-callback': {
    results: settings(EFFECTIVE),
    async run(d) {
      await d.call({ op: 'resume', session: { ...SESSION, runtime: 'codex', name: null, aiTitle: 'Nightly <run>' }, resumeWith: true });
      d.snap('open');
      await d.click(START);
      d.snap('resumed');
    },
  },
  'resume-title-fallbacks': {
    results: settings(undefined),
    async run(d) {
      await d.call({ op: 'resume', session: { ...SESSION, name: null, summary: 'A summary' } });
      d.snap('summary');
      await d.click(CANCEL);
      await d.call({ op: 'resume', session: { ...SESSION, name: null, summary: null } });
      d.snap('id-slice');
      await d.click(CANCEL);
      d.snap('closed');
    },
  },
  'resume-enter-on-page-resumes': {
    results: settings(EFFECTIVE),
    async run(d) {
      await d.call({ op: 'resume', session: SESSION, resumeWith: true });
      await d.keydown(BODY, 'a');
      d.snap('other-key');
      await d.keydown(BODY, 'Enter');
      d.snap('resumed-by-enter');
    },
  },
  'resume-enter-in-fields-ignored': {
    results: settings(EFFECTIVE),
    async run(d) {
      await d.call({ op: 'resume', session: SESSION, resumeWith: true });
      await d.click(MORE);
      await d.keydown(`${FIELD('model')} input`, 'Enter');
      await d.keydown(`${FIELD('effort')} select`, 'Enter');
      await d.keydown(`${FIELD('appendSystemPrompt')} textarea`, 'Enter');
      d.snap('enter-in-controls-does-nothing');
      await d.keydown(`${FIELD('appendSystemPrompt')} textarea`, 'Enter', { metaKey: true });
      d.snap('meta-enter-resumes');
    },
  },
  'resume-enter-on-button-resumes': {
    results: settings(EFFECTIVE),
    async run(d) {
      await d.call({ op: 'resume', session: SESSION, resumeWith: true });
      await d.keydown(CANCEL, 'Enter');
      d.snap('resumed-by-enter-on-button');
    },
  },
  'resume-escape-and-cancel': {
    results: settings(EFFECTIVE),
    async run(d) {
      await d.call({ op: 'resume', session: SESSION, resumeWith: true });
      await d.keydown(BODY, 'Escape');
      d.snap('escaped');
      await d.call({ op: 'resume', session: SESSION, resumeWith: true });
      await d.click(CANCEL);
      d.snap('cancelled');
      await d.keydown(BODY, 'Enter');
      d.snap('enter-after-close');
    },
  },
  'resume-error-then-fixed': {
    results: settings(EFFECTIVE),
    async run(d) {
      await d.call({ op: 'resume', session: SESSION, resumeWith: true });
      await d.click(MORE);
      await d.input(`${FIELD('model')} input`, 'bad\u0002model');
      await d.click(START);
      d.snap('error-shown');
      await d.input(`${FIELD('model')} input`, 'ok');
      await d.keydown(BODY, 'Enter', { ctrlKey: true });
      d.snap('resumed');
    },
  },

  // ---- Add folder dialog ----
  'add-open': {
    async run(d) {
      await d.call({ op: 'addProject' });
      d.snap('open');
      await d.click('.add-project-cancel-btn');
      d.snap('cancelled');
    },
  },
  'add-empty-then-added': {
    results: { addProject: () => Promise.resolve({}) },
    async run(d) {
      await d.call({ op: 'addProject', onAdded: true });
      await d.click('.add-project-add-btn');
      d.snap('empty-error');
      await d.input('#add-project-path', '   ');
      await d.click('.add-project-add-btn');
      d.snap('blank-error');
      await d.input('#add-project-path', '  /work/demo/shop  ');
      await d.click('.add-project-add-btn');
      d.snap('added');
    },
  },
  'add-api-error-then-retry': {
    results: { addProject: () => Promise.resolve({ error: 'Not a folder <x> & "y"' }) },
    async run(d) {
      await d.call({ op: 'addProject', onAdded: true });
      await d.input('#add-project-path', '/work/demo/missing');
      await d.click('.add-project-add-btn');
      d.snap('api-error');
      d.setResult('addProject', () => Promise.resolve({ projectPath: '/work/demo/normalized' }));
      await d.click('.add-project-add-btn');
      d.snap('added-with-normalized-path');
    },
  },
  'add-without-callback': {
    results: { addProject: () => Promise.resolve({ projectPath: '/work/demo/x' }) },
    async run(d) {
      await d.call({ op: 'addProject' });
      await d.input('#add-project-path', '/work/demo/x');
      await d.click('.add-project-add-btn');
      d.snap('added');
      await d.call({ op: 'addProject', onAdded: 'not-a-function' });
      await d.input('#add-project-path', '/work/demo/x');
      await d.click('.add-project-add-btn');
      d.snap('added-callback-not-a-function');
    },
  },
  'add-browse': {
    results: { browseFolder: () => Promise.resolve('/work/demo/picked') },
    async run(d) {
      await d.call({ op: 'addProject', onAdded: true });
      await d.input('#add-project-path', '/work/demo/typed');
      d.setResult('browseFolder', () => Promise.resolve(null));
      await d.click('.add-project-browse-btn');
      d.snap('browse-cancelled-keeps-text');
      d.setResult('browseFolder', () => Promise.resolve('/work/demo/picked'));
      await d.click('.add-project-browse-btn');
      d.snap('browse-picked');
    },
  },
  'add-keys': {
    results: { addProject: () => Promise.resolve({}) },
    async run(d) {
      await d.call({ op: 'addProject', onAdded: true });
      await d.keydown('#add-project-path', 'a');
      d.snap('other-key-nothing');
      await d.keydown('#add-project-path', 'Enter');
      d.snap('enter-with-empty-path');
      await d.input('#add-project-path', '/work/demo/shop');
      await d.keydown('#add-project-path', 'Enter');
      d.snap('enter-adds');
      await d.call({ op: 'addProject' });
      await d.keydown(BODY, 'Escape');
      d.snap('escape-closes');
      await d.keydown(BODY, 'Enter');
      d.snap('enter-after-close');
    },
  },
  'add-backdrop-click-keeps-open': {
    async run(d) {
      await d.call({ op: 'addProject' });
      await d.click('.add-project-overlay');
      d.snap('still-open');
    },
  },
  ...POPOVER_SCENARIOS,
};
