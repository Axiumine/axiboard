// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The scenarios the "New squad" dialog (legacy/squad-dialog.js) is captured and
// compared with: made-up demo data and the steps to drive its functions and its
// dialog, written once against an abstract Driver. The legacy capture
// (squad.capture.test.ts) runs them on squad-dialog.js and writes the goldens;
// the React twin (src/renderer/views/schedules/squad.golden.test.tsx) runs the
// same steps and must match them.
/// <reference lib="dom" />
import { plain } from './schedules.fixtures';
import type { Env } from './schedules.fixtures';

export interface SquadProject {
  id: string;
  name: string;
  tracks?: { id: string; name: string; status?: string }[];
}

/** What a scenario drives: the same calls on the legacy page and on the React twin. */
export interface Driver {
  /** A page function by its global name; awaited. */
  call(name: string, ...args: unknown[]): Promise<unknown>;
  /** showSquadDialog, inside what an interaction is (act for React). */
  open(project: SquadProject): Promise<void>;
  click(selector: string): Promise<void>;
  input(selector: string, value: string): Promise<void>;
  change(selector: string, value: string): Promise<void>;
  keydown(selector: string, key: string, mods?: { metaKey?: boolean; ctrlKey?: boolean }): Promise<void>;
  tick(ms: number): Promise<void>;
  settle(): Promise<void>;
  listenWindowKeydown(): void;
  snap(label: string): void;
  record(label: string, value: unknown): void;
}

export interface Scenario {
  /** Canned answers of window.api. */
  results?: Record<string, unknown>;
  run: (d: Driver) => Promise<void>;
}

export const PROJECT: SquadProject = {
  id: 'p1',
  name: 'Demo <app> & co',
  tracks: [{ id: 't1', name: 'Web <UI>', status: 'active' }, { id: 't2', name: 'Old', status: 'done' }, { id: 't3', name: 'Api', status: 'active' }],
};
export const BARE_PROJECT: SquadProject = { id: 'p2', name: 'Bare' };
export const ALL_DONE_PROJECT: SquadProject = { id: 'p3', name: 'Done', tracks: [{ id: 't9', name: 'Last', status: 'done' }] };

const deferred = () => {
  let resolve!: (value: unknown) => void;
  const promise = new Promise<unknown>((res) => { resolve = res; });
  return { promise, resolve };
};

/** Plays a scenario on an env whose page functions are installed; returns what the goldens keep. */
export async function playScenario(env: Env, scenario: Scenario): Promise<unknown[]> {
  const effects: unknown[] = [];
  const steps: unknown[] = [];
  (env.window as unknown as Record<string, unknown>).loadProjects = () => { effects.push({ loadProjects: true }); };
  steps.push({ label: 'load', calls: env.fake.take() });
  const names = (): Record<string, unknown> => env.window as unknown as Record<string, unknown>;
  const driver: Driver = {
    async call(name, ...args) {
      const fn = names()[name];
      if (typeof fn !== 'function') throw new Error(`fixtures: the page has no ${name}`);
      return await (fn as (...a: unknown[]) => unknown)(...args);
    },
    async open(project) { await env.run(() => (names().showSquadDialog as (p: unknown) => unknown)(project)); },
    click: async sel => { await env.click(sel); },
    input: async (sel, value) => { await env.input(sel, value); },
    change: async (sel, value) => { await env.change(sel, value); },
    keydown: async (sel, key, mods = {}) => { await env.keydown(sel, key, mods); },
    tick: async ms => { await env.tick(ms); },
    settle: () => env.settle(),
    listenWindowKeydown() {
      env.window.addEventListener('keydown', e => { effects.push({ windowKeydown: e.key }); });
    },
    snap(label) {
      const overlay = env.document.querySelector('.new-session-overlay');
      const active = env.document.activeElement as HTMLElement | null;
      steps.push({
        label,
        html: overlay ? env.html('.new-session-overlay') : null,
        calls: env.fake.take(),
        effects: effects.splice(0),
        dialogs: env.dialogs.splice(0),
        focus: active && active !== env.document.body ? (active.id || active.className) : null,
        overlays: env.document.querySelectorAll('.new-session-overlay').length,
      });
    },
    record(label, value) { steps.push({ label, value: plain(value) }); },
  };
  await scenario.run(driver);
  await env.settle();
  steps.push({ label: 'end', calls: env.fake.take(), effects: effects.splice(0), dialogs: env.dialogs.splice(0), overlays: env.document.querySelectorAll('.new-session-overlay').length });
  return steps;
}

const START = '.new-session-start-btn';
const CANCEL = '.new-session-cancel-btn';

export const SCENARIOS: Record<string, () => Scenario> = {
  'html-functions': () => ({
    async run(d) {
      d.record('members-pair', await d.call('squadMembersHtml', 'pair'));
      d.record('members-trio', await d.call('squadMembersHtml', 'trio'));
      d.record('members-star-chosen', await d.call('squadMembersHtml', 'star', { dev1: 'opencode', reviewer: 'claude', extra: 'codex' }));
      d.record('dialog', await d.call('squadDialogHtml', PROJECT));
      d.record('dialog-bare', await d.call('squadDialogHtml', BARE_PROJECT));
      d.record('dialog-all-done', await d.call('squadDialogHtml', ALL_DONE_PROJECT));
      d.record('request-general', await d.call('squadRequest', PROJECT, { presetId: 'pair', goal: 'Fix the parser', trackId: '', clis: { lead: 'claude', reviewer: 'opencode' } }));
      d.record('request-track', await d.call('squadRequest', PROJECT, { presetId: 'trio', goal: 'x', trackId: 't3', clis: {} }));
      d.snap('end');
    },
  }),
  'dialog-open': () => ({
    async run(d) {
      await d.open(PROJECT);
      d.snap('open');
      await d.tick(0);
      d.snap('focused');
      await d.click(CANCEL);
      d.snap('closed');
    },
  }),
  'dialog-bare-project': () => ({
    async run(d) {
      await d.open(BARE_PROJECT);
      d.snap('open');
      await d.click(CANCEL);
    },
  }),
  'dialog-preset-keeps-chosen-clis': () => ({
    async run(d) {
      await d.open(PROJECT);
      await d.change('[data-member="reviewer"]', 'opencode');
      d.snap('pair-reviewer-opencode');
      await d.change('#sq-preset', 'trio');
      d.snap('trio-keeps-reviewer');
      await d.change('[data-member="dev1"]', 'opencode');
      await d.change('#sq-preset', 'star');
      d.snap('star-keeps-dev1-and-reviewer');
      await d.change('#sq-preset', 'pair');
      d.snap('pair-again');
    },
  }),
  'dialog-empty-goal': () => ({
    async run(d) {
      await d.open(PROJECT);
      await d.click(START);
      d.snap('error-empty');
      await d.input('#sq-goal', '  \n ');
      await d.click(START);
      d.snap('error-blank');
      await d.click(CANCEL);
    },
  }),
  'dialog-start-ok': () => ({
    results: { startSquad: () => Promise.resolve({ sessions: [{ id: 'a' }, { id: 'b' }] }) },
    async run(d) {
      await d.open(PROJECT);
      await d.input('#sq-goal', 'Ship the <login> & "signup"');
      await d.change('#sq-track', 't3');
      await d.change('#sq-preset', 'trio');
      await d.change('[data-member="dev1"]', 'opencode');
      await d.click(START);
      d.snap('started');
    },
  }),
  'dialog-start-general-track': () => ({
    results: { startSquad: () => Promise.resolve({ sessions: [{ id: 'a' }] }) },
    async run(d) {
      await d.open(PROJECT);
      await d.input('#sq-goal', 'Do it');
      await d.click(START);
      d.snap('started');
    },
  }),
  'dialog-partial': () => ({
    results: { startSquad: () => Promise.resolve({ sessions: [{ id: 'a' }], error: 'The reviewer could not start <codex>' }) },
    async run(d) {
      await d.open(PROJECT);
      await d.input('#sq-goal', 'Goal');
      await d.click(START);
      d.snap('closed-with-alert');
    },
  }),
  'dialog-error-then-retry': () => {
    let calls = 0;
    return {
      results: { startSquad: () => Promise.resolve(++calls === 1 ? { error: 'No folder <x>' } : { sessions: [{ id: 'a' }] }) },
      async run(d) {
        await d.open(PROJECT);
        await d.input('#sq-goal', 'Goal');
        await d.click(START);
        d.snap('error');
        await d.keydown('#sq-goal', 'Enter', { ctrlKey: true });
        d.snap('retried');
      },
    };
  },
  'dialog-error-with-empty-sessions': () => ({
    results: { startSquad: () => Promise.resolve({ sessions: [], error: 'Nothing started' }) },
    async run(d) {
      await d.open(PROJECT);
      await d.input('#sq-goal', 'Goal');
      await d.click(START);
      d.snap('error-stays');
    },
  }),
  'dialog-no-result': () => ({
    results: { startSquad: () => Promise.resolve(undefined) },
    async run(d) {
      await d.open(PROJECT);
      await d.input('#sq-goal', 'Goal');
      await d.click(START);
      d.snap('closed');
    },
  }),
  'dialog-busy': () => {
    const gate = deferred();
    return {
      results: { startSquad: () => gate.promise },
      async run(d) {
        await d.open(PROJECT);
        await d.input('#sq-goal', 'Goal');
        await d.click(START);
        d.snap('busy');
        await d.click(START);
        await d.keydown('#sq-goal', 'Enter', { metaKey: true });
        d.snap('second-start-ignored');
        gate.resolve({ sessions: [{ id: 'a' }] });
        await d.settle();
        d.snap('done');
      },
    };
  },
  'dialog-escape-and-shortcuts': () => ({
    results: { startSquad: () => Promise.resolve({ sessions: [{ id: 'a' }] }) },
    async run(d) {
      d.listenWindowKeydown();
      await d.open(PROJECT);
      await d.keydown('#sq-goal', 'Enter');
      d.snap('plain-enter');
      await d.keydown('#sq-goal', 'Escape');
      d.snap('escaped');
      await d.keydown('body', 'Escape');
      d.snap('escape-without-dialog');
      await d.open(PROJECT);
      await d.keydown('#sq-goal', 'Enter', { metaKey: true });
      d.snap('meta-enter-empty-goal');
      await d.input('#sq-goal', 'Goal');
      await d.keydown('#sq-goal', 'Enter', { ctrlKey: true });
      d.snap('ctrl-enter-started');
    },
  }),
};
