// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The scenarios the Worktrees dialogs are captured and compared with: made-up
// demo data and the steps to drive a dialog (open it, type, tick, click, press
// Escape), written once against an abstract Driver. The legacy capture
// (worktrees-dialogs.capture.test.ts) runs them on project-worktrees-view.js
// and writes the goldens; the React twin (src/renderer/views/worktrees/
// worktrees-dialogs.golden.test.tsx) runs the same steps and must match them.

export interface DemoWorktree {
  path: string;
  branch?: string | null;
  exists?: boolean;
  attached?: boolean;
  dirty?: boolean | null;
  locked?: boolean;
  lockReason?: string | null;
  kind?: string;
}

export interface DemoRepo {
  id: string;
  name: string;
  mainPath: string;
  worktrees: DemoWorktree[];
}

export interface DemoSession {
  sessionId: string;
  name?: string | null;
  summary?: string | null;
}

/** What the tab holds while a dialog is open. */
export interface Setup {
  settings?: { preRemoveCmd?: string; postCreateCmd?: string } | null;
  /** Sessions running per worktree path. */
  live?: Record<string, DemoSession[]>;
}

/** The shell dialog's options in a scenario (the functions close over the scenario). */
export interface FormOptions {
  title: string;
  html: string;
  confirm?: string;
  danger?: boolean;
  wide?: boolean;
  onReady?: (ui: { dialog: HTMLElement; setError(text?: string): void; setConfirm(label?: string, enabled?: boolean): void }) => void;
  submit: (ui: { dialog: HTMLElement; setError(text?: string): void; setConfirm(label?: string, enabled?: boolean): void }) => unknown;
}

export type OpenArgs = { kind: 'form'; options: FormOptions } | { kind: 'lock'; wt: DemoWorktree } | { kind: 'move'; wt: DemoWorktree } | { kind: 'remove'; wt: DemoWorktree } | { kind: 'force'; branch: string; why?: string };

/** What a scenario drives: the same calls on the legacy page and on the React twin. */
export interface Driver {
  setup(setup: Setup): void;
  open(args: OpenArgs): Promise<void> | void;
  click(selector: string): Promise<void>;
  input(selector: string, value: string): Promise<void>;
  keydown(selector: string, key: string): Promise<void>;
  /** Tick or untick a checkbox and fire its change event. */
  check(selector: string, on: boolean): Promise<void>;
  /** Let pending promises run. */
  settle(): Promise<void>;
  /** Record the dialog's HTML, the api calls and effects since the last snap, the focused element. */
  snap(label: string): void;
  /** What the dialog resolved with (after it closed). */
  result(): Promise<unknown>;
}

export interface Scenario {
  /** Canned answers of window.api. */
  results?: Record<string, unknown>;
  run: (d: Driver) => Promise<void>;
}

export const PROJECT = { id: 'p1' };
export const HOME = '/work/demo';
const SHOP = `${HOME}/shop`;

export const REPO: DemoRepo = { id: `${SHOP}/.git`, name: 'shop', mainPath: SHOP, worktrees: [] };

const wt = (fields: Partial<DemoWorktree> & { path: string }): DemoWorktree => ({ exists: true, attached: false, kind: 'classic', ...fields });

export const WT_CLEAN = wt({ path: `${SHOP}.worktrees/feat-cart`, branch: 'feat/cart', dirty: false });
export const WT_DIRTY_LOCKED = wt({ path: `${SHOP}.worktrees/fix-<login>`, branch: 'fix/"login"', dirty: true, locked: true, lockReason: 'on the <usb> drive', attached: true });
export const WT_GONE = wt({ path: `${SHOP}.worktrees/gone`, branch: null, exists: false });
export const WT_ATTACHED = wt({ path: `${SHOP}.worktrees/attached`, branch: 'attached', attached: true, dirty: false });

const deferred = () => {
  let resolve!: (value: unknown) => void;
  const promise = new Promise<unknown>((r) => {
    resolve = r;
  });
  return { promise, resolve };
};

const CONFIRM = '.add-project-add-btn';
const CANCEL = '.add-project-cancel-btn';
const DIALOG = '.wt-dialog';

export const SCENARIOS: Record<string, Scenario> = {
  'form-basic': {
    async run(d) {
      await d.open({ kind: 'form', options: { title: 'Rename <it> & "go"', html: '<input type="text" id="f-name" value="demo"><select id="f-s"><option>a</option></select>', confirm: 'Rename', submit: () => undefined } });
      d.snap('open');
      await d.click(CONFIRM);
      d.snap('closed');
    },
  },
  'form-defaults-cancel': {
    async run(d) {
      await d.open({ kind: 'form', options: { title: 'Plain', html: '<p>No field here.</p>', submit: () => true } });
      d.snap('open');
      await d.click(CANCEL);
      d.snap('closed');
    },
  },
  'form-error-then-escape': {
    async run(d) {
      await d.open({ kind: 'form', options: { title: 'Fails', html: '<input type="text" id="f-a">', danger: true, wide: true, submit: () => ({ error: 'Nope <b>no</b> & "never"' }) } });
      d.snap('open');
      await d.click(CONFIRM);
      d.snap('error');
      await d.keydown(DIALOG, 'Escape');
      d.snap('closed');
    },
  },
  'form-stays-silently': {
    async run(d) {
      await d.open({ kind: 'form', options: { title: 'Silent', html: '<input type="checkbox" id="f-c">', submit: () => false } });
      await d.click(CONFIRM);
      d.snap('stayed');
      await d.keydown(DIALOG, 'a');
      d.snap('other-key');
      await d.click(CANCEL);
      d.snap('closed');
    },
  },
  'form-throws': {
    async run(d) {
      await d.open({
        kind: 'form',
        options: {
          title: 'Throws',
          html: '<textarea id="f-t"></textarea>',
          submit: () => {
            throw new Error('boom <1>');
          },
        },
      });
      await d.click(CONFIRM);
      d.snap('error');
      await d.click(CANCEL);
      d.snap('closed');
    },
  },
  'form-on-ready-confirm-off': {
    async run(d) {
      await d.open({
        kind: 'form',
        options: {
          title: 'Ready',
          html: '<input type="text" id="f-x" value="1">',
          confirm: 'Go',
          onReady: (ui) => {
            ui.setConfirm('Go on', false);
          },
          submit: () => true,
        },
      });
      d.snap('open');
      await d.click(CONFIRM);
      d.snap('click-while-off');
      await d.keydown(DIALOG, 'Escape');
      d.snap('closed');
    },
  },
  'form-busy': {
    async run(d) {
      const gate = deferred();
      await d.open({ kind: 'form', options: { title: 'Slow', html: '<input type="text" id="f-s">', confirm: 'Save it', submit: () => gate.promise } });
      await d.click(CONFIRM);
      d.snap('busy');
      await d.keydown(DIALOG, 'Escape');
      await d.click(CANCEL);
      d.snap('busy-escape-and-cancel');
      gate.resolve({ saved: 1 });
      await d.settle();
      d.snap('done');
    },
  },
  'form-set-error-from-ready': {
    async run(d) {
      await d.open({
        kind: 'form',
        options: {
          title: 'Hint',
          html: '<div>body</div>',
          onReady: (ui) => {
            ui.setError('Heads up');
          },
          submit: () => true,
        },
      });
      d.snap('open');
      await d.click(CONFIRM);
      d.snap('closed');
    },
  },

  'lock-ok': {
    results: { lockWorktree: { ok: true } },
    async run(d) {
      await d.open({ kind: 'lock', wt: WT_CLEAN });
      d.snap('open');
      await d.input('#wt-l-reason', '  on the USB drive ');
      await d.click(CONFIRM);
      d.snap('done');
    },
  },
  'lock-error': {
    results: { lockWorktree: { ok: false, error: 'is already locked' } },
    async run(d) {
      await d.open({ kind: 'lock', wt: WT_DIRTY_LOCKED });
      await d.click(CONFIRM);
      d.snap('error');
      await d.click(CANCEL);
      d.snap('cancelled');
    },
  },
  'lock-no-api': {
    results: { lockWorktree: undefined },
    async run(d) {
      await d.open({ kind: 'lock', wt: WT_CLEAN });
      await d.click(CONFIRM);
      d.snap('error');
      await d.keydown(DIALOG, 'Escape');
    },
  },

  'move-ok': {
    results: { moveWorktree: { ok: true, path: `${HOME}/elsewhere/feat-cart` } },
    async run(d) {
      await d.open({ kind: 'move', wt: WT_ATTACHED });
      d.snap('open');
      await d.input('#wt-m-path', ` ${HOME}/elsewhere/feat-cart `);
      await d.click(CONFIRM);
      d.snap('done');
    },
  },
  'move-same-folder': {
    async run(d) {
      await d.open({ kind: 'move', wt: WT_CLEAN });
      d.snap('open');
      await d.click(CONFIRM);
      d.snap('error');
      await d.input('#wt-m-path', '   ');
      await d.click(CONFIRM);
      d.snap('error-empty');
      await d.click(CANCEL);
    },
  },
  'move-browse': {
    results: { browseFolder: `${HOME}/picked/`, moveWorktree: { ok: false, error: 'target exists' } },
    async run(d) {
      await d.open({ kind: 'move', wt: WT_CLEAN });
      await d.click('#wt-m-browse');
      d.snap('browsed');
      await d.click(CONFIRM);
      d.snap('error');
      await d.keydown(DIALOG, 'Escape');
    },
  },
  'move-browse-cancelled': {
    results: { browseFolder: null },
    async run(d) {
      await d.open({ kind: 'move', wt: WT_CLEAN });
      await d.click('#wt-m-browse');
      d.snap('browsed');
      await d.click(CANCEL);
    },
  },

  'remove-clean-ok': {
    results: { removeWorktree: { ok: true } },
    async run(d) {
      await d.open({ kind: 'remove', wt: WT_CLEAN });
      d.snap('open');
      await d.click(CONFIRM);
      d.snap('done');
    },
  },
  'remove-dirty-needs-force': {
    results: { removeWorktree: { ok: true, branchDeleted: true, branch: 'fix/"login"' } },
    async run(d) {
      d.setup({ settings: { preRemoveCmd: 'npm run <clean>' }, live: { [WT_DIRTY_LOCKED.path]: [{ sessionId: 's1', name: 'Fix <login>' }, { sessionId: 's2', summary: 'Second' }, { sessionId: 's3' }] } });
      await d.open({ kind: 'remove', wt: WT_DIRTY_LOCKED });
      d.snap('open');
      await d.click(CONFIRM);
      d.snap('click-while-off');
      await d.check('#wt-r-unlock', true);
      d.snap('unlocked');
      await d.check('#wt-r-force', true);
      d.snap('forced');
      await d.check('#wt-r-branch', true);
      await d.click(CONFIRM);
      d.snap('done');
    },
  },
  'remove-gone-record': {
    results: { removeWorktree: { ok: true } },
    async run(d) {
      await d.open({ kind: 'remove', wt: WT_GONE });
      d.snap('open');
      await d.click(CONFIRM);
      d.snap('done');
    },
  },
  'remove-attached-one-session': {
    results: { removeWorktree: { ok: true, branchError: 'branch is checked out <elsewhere>' } },
    async run(d) {
      d.setup({ live: { [WT_ATTACHED.path]: [{ sessionId: 's9', name: 'Only one' }] } });
      await d.open({ kind: 'remove', wt: WT_ATTACHED });
      d.snap('open');
      await d.check('#wt-r-branch', true);
      await d.click(CONFIRM);
      d.snap('done');
    },
  },
  'remove-reports-dirty': {
    results: { removeWorktree: { ok: false, dirty: true } },
    async run(d) {
      await d.open({ kind: 'remove', wt: WT_CLEAN });
      await d.click(CONFIRM);
      d.snap('dirty');
      await d.keydown(DIALOG, 'Escape');
    },
  },
  'remove-fails-with-output': {
    results: { removeWorktree: { ok: false, error: 'git said no', output: 'fatal: <details>\nline 2' } },
    async run(d) {
      await d.open({ kind: 'remove', wt: WT_CLEAN });
      await d.click(CONFIRM);
      d.snap('error');
      await d.click(CANCEL);
    },
  },
  'remove-unmerged-then-force-delete': {
    results: { removeWorktree: { ok: true, unmerged: true, branch: 'feat/cart', branchError: 'not fully merged\nsecond line' }, deleteWorktreeBranch: { ok: true } },
    async run(d) {
      await d.open({ kind: 'remove', wt: WT_CLEAN });
      await d.click(CONFIRM);
      d.snap('force-dialog');
      await d.click(CONFIRM);
      d.snap('done');
    },
  },
  'remove-unmerged-keep-branch': {
    results: { removeWorktree: { ok: true, unmerged: true, branch: 'feat/cart' } },
    async run(d) {
      await d.open({ kind: 'remove', wt: WT_CLEAN });
      await d.click(CONFIRM);
      d.snap('force-dialog');
      await d.click(CANCEL);
      d.snap('kept');
    },
  },

  'force-delete-ok': {
    results: { deleteWorktreeBranch: { ok: true } },
    async run(d) {
      await d.open({ kind: 'force', branch: 'feat/<cart>', why: 'not fully merged <x>\nsecond line' });
      d.snap('open');
      await d.click(CONFIRM);
      d.snap('done');
    },
  },
  'force-delete-error': {
    results: { deleteWorktreeBranch: { ok: false } },
    async run(d) {
      await d.open({ kind: 'force', branch: 'feat/cart' });
      d.snap('open');
      await d.click(CONFIRM);
      d.snap('error');
      await d.click(CANCEL);
    },
  },
};
