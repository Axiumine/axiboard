// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The scenarios the session settings form is captured and compared with:
// made-up demo data and the steps to drive a mounted form (type, click, pick),
// written once against an abstract driver. The legacy capture
// (session-config-form.capture.test.ts) runs them on legacy/session-config-form.js
// and writes the goldens; the React twin (src/renderer/views/session-config-form/
// session-config-form.golden.test.tsx) runs the same steps and must match them.

import { fieldOf, saidBy } from '../../../src/common/unknown-values';

export interface MountArgs {
  runtime: string;
  defaults?: Record<string, unknown>;
  overrides?: Record<string, unknown>;
  inherit?: boolean;
  resume?: boolean;
}

/** What a scenario drives: the same calls on the legacy form and on the React twin. */
export interface FormDriver {
  /** Mount a form in a new host element (#host, then #host2); records what mount threw. */
  mount(args: MountArgs): Promise<void>;
  click(selector: string): Promise<void>;
  input(selector: string, value: string): Promise<void>;
  change(selector: string, value: string): Promise<void>;
  settle(): Promise<void>;
  /** Record the hosts' HTML, getOverrides()/getOptions() (or what they threw), the onChange payloads and api calls since the last snap. */
  snap(label: string): void;
}

export interface FormScenario {
  /** Canned answers of window.api. */
  results?: Record<string, unknown>;
  run: (d: FormDriver) => Promise<void>;
}

export const CODEX_MODELS = [
  { slug: 'gpt-demo', label: 'GPT Demo', visible: true, efforts: ['low', 'medium'] },
  { slug: 'gpt-hidden', label: 'GPT Hidden', visible: false, efforts: ['high', 'xhigh'] },
  { slug: 'gpt-any', label: 'GPT <Any> & "more"', visible: true },
];

/** Numbers the uid of the field ids by first appearance, so a run of any module age compares equal. */
export function normalizeIds(...texts: string[]): string[] {
  const seen = new Map<string, number>();
  return texts.map((text) =>
    text.replace(/session-config-(\d+)-/g, (_all, uid: string) => {
      if (!seen.has(uid)) seen.set(uid, seen.size + 1);
      return `session-config-#${seen.get(uid)}-`;
    }),
  );
}

/** What mount returns. */
export interface FormHandle {
  getOverrides(): unknown;
  getOptions(): unknown;
}

const attempt = (fn: () => unknown): unknown => {
  try {
    return fn();
  } catch (error) {
    return { threw: fieldOf(error, 'message') };
  }
};

/** Collects what a scenario records: the same shape on the legacy form and on the React twin. */
export class FormRecorder {
  readonly steps: unknown[] = [];
  private readonly handles: Array<FormHandle | null> = [];
  private changes: unknown[] = [];
  private mountErrors: string[] = [];

  /** The onChange of the form that will be mounted next. */
  nextOnChange(): (saved: unknown) => void {
    const form = this.handles.length + 1;
    return (saved) => {
      const copy: unknown = JSON.parse(JSON.stringify(saved));
      this.changes.push({ form, saved: copy });
    };
  }

  /** Add the outcome of a mount: the handle, or what mount threw. */
  mounted(run: () => FormHandle): void {
    try {
      this.handles.push(run());
    } catch (error) {
      this.handles.push(null);
      this.mountErrors.push(saidBy(error));
    }
  }

  snap(label: string, htmls: string[], calls: unknown[]): void {
    const [html, secondHtml] = normalizeIds(...htmls);
    this.steps.push({
      label,
      html,
      ...(secondHtml === undefined ? {} : { secondHtml }),
      forms: this.handles.map((h) => h && { overrides: attempt(() => h.getOverrides()), options: attempt(() => h.getOptions()) }),
      changes: this.changes.splice(0),
      mountErrors: this.mountErrors.splice(0),
      calls,
    });
  }
}

const FIELD = (key: string) => `[data-config-field="${key}"]`;
const MORE = '.session-config-more-toggle';

const models = (list: unknown) => ({ getCodexModels: () => Promise.resolve(list) });

export const SCENARIOS: Record<string, FormScenario> = {
  'claude-permissions': {
    async run(d) {
      await d.mount({ runtime: 'claude' });
      d.snap('open');
      await d.click('[data-permission="plan"]');
      d.snap('plan');
      await d.click('[data-permission="dangerous-skip"]');
      d.snap('dangerous-on');
      await d.click('[data-permission="acceptEdits"]');
      d.snap('accept-edits-turns-dangerous-off');
      await d.click('[data-permission="dangerous-skip"]');
      await d.click('[data-permission="dangerous-skip"]');
      d.snap('dangerous-toggled-twice');
      await d.click('[data-permission=""]');
      d.snap('default');
    },
  },
  'claude-more-options': {
    async run(d) {
      await d.mount({ runtime: 'claude' });
      d.snap('open');
      await d.click(MORE);
      d.snap('more-revealed');
      await d.input(`${FIELD('model')} input`, 'opus');
      d.snap('model-typed');
      await d.change(`${FIELD('effort')} select`, 'high');
      d.snap('effort-high');
      await d.input(`${FIELD('appendSystemPrompt')} textarea`, 'Line one.\n  Line two <b>&</b>');
      d.snap('prompt-typed');
      await d.input(`${FIELD('allowedTools')} input`, '  Read,Write ');
      await d.input(`${FIELD('customArgs')} input`, `--settings '{"a": 1}'`);
      await d.click(`${FIELD('chrome')} input`);
      await d.click(`${FIELD('worktree')} input`);
      await d.input(`${FIELD('worktreeName')} input`, 'feat-one');
      d.snap('many-typed');
      await d.click(`${FIELD('chrome')} input`);
      d.snap('chrome-off-again');
    },
  },
  'claude-defaults-and-overrides': {
    async run(d) {
      await d.mount({
        runtime: 'claude',
        defaults: { permissionMode: 'plan', model: 'sonnet', chrome: true, addDirs: '/work/demo/docs', preLaunchCmd: 'env-run --' },
        overrides: { effort: 'low', appendSystemPrompt: 'Be brief.' },
      });
      d.snap('open');
      await d.click('[data-permission="bypassPermissions"]');
      d.snap('bypass');
    },
  },
  'claude-dangerous-default': {
    async run(d) {
      await d.mount({ runtime: 'claude', defaults: { dangerouslySkipPermissions: true } });
      d.snap('open');
      await d.click('[data-permission="dangerous-skip"]');
      d.snap('dangerous-click-turns-off');
    },
  },
  'claude-inherit': {
    async run(d) {
      await d.mount({
        runtime: 'claude',
        inherit: true,
        defaults: { permissionMode: 'plan', model: 'sonnet', chrome: false },
        overrides: { chrome: true },
      });
      d.snap('open');
      await d.click(`${FIELD('chrome')} .session-config-reset`);
      d.snap('chrome-reset');
      await d.input(`${FIELD('model')} input`, 'opus');
      d.snap('model-custom');
      await d.click(`${FIELD('model')} .session-config-reset`);
      d.snap('model-reset');
      await d.click('[data-permission="acceptEdits"]');
      d.snap('permission-custom');
      await d.click(`${FIELD('permissionMode')} .session-config-reset`);
      d.snap('permission-reset');
      await d.click('[data-permission="dangerous-skip"]');
      d.snap('dangerous-custom');
      await d.click(`${FIELD('permissionMode')} .session-config-reset`);
      d.snap('dangerous-reset');
      await d.click(MORE);
      await d.change(`${FIELD('effort')} select`, 'max');
      d.snap('effort-custom');
      await d.click(`${FIELD('effort')} .session-config-reset`);
      d.snap('effort-reset');
    },
  },
  'claude-resume': {
    async run(d) {
      await d.mount({ runtime: 'claude', resume: true, defaults: { worktree: true, model: 'opus' } });
      d.snap('open');
    },
  },
  'codex-no-catalog': {
    async run(d) {
      await d.mount({ runtime: 'codex', defaults: { codexSandbox: 'workspace-write' } });
      d.snap('open');
      await d.change(`${FIELD('codexSandbox')} select`, 'read-only');
      await d.click(MORE);
      await d.input(`${FIELD('codexModel')} input`, 'gpt-demo');
      await d.change(`${FIELD('codexEffort')} select`, 'ultra');
      d.snap('typed');
      await d.click(`${FIELD('dangerouslySkipPermissions')} input`);
      d.snap('bypass-on');
    },
  },
  'codex-catalog': {
    results: models(CODEX_MODELS),
    async run(d) {
      await d.mount({ runtime: 'codex' });
      d.snap('open');
      await d.click(MORE);
      await d.input(`${FIELD('codexModel')} input`, 'gpt-demo');
      d.snap('model-limits-efforts');
      await d.change(`${FIELD('codexEffort')} select`, 'medium');
      d.snap('effort-medium');
      await d.input(`${FIELD('codexModel')} input`, 'gpt-hidden');
      d.snap('model-drops-effort');
      await d.input(`${FIELD('codexModel')} input`, 'gpt-any');
      d.snap('model-without-efforts');
      await d.input(`${FIELD('codexModel')} input`, 'unknown-model');
      d.snap('unknown-model');
      await d.input(`${FIELD('codexModel')} input`, 'gpt-demo');
      await d.change(`${FIELD('codexEffort')} select`, 'low');
      d.snap('effort-low');
      await d.change(`${FIELD('codexEffort')} select`, 'low');
      d.snap('effort-low-again');
    },
  },
  'codex-catalog-unsupported-default': {
    results: models(CODEX_MODELS),
    async run(d) {
      await d.mount({ runtime: 'codex', defaults: { codexModel: 'gpt-demo', codexEffort: 'ultra' } });
      d.snap('open');
      await d.input(`${FIELD('codexModel')} input`, 'gpt-any');
      d.snap('model-any');
    },
  },
  'codex-catalog-override-unsupported': {
    results: models(CODEX_MODELS),
    async run(d) {
      await d.mount({ runtime: 'codex', overrides: { codexModel: 'gpt-demo', codexEffort: 'low' } });
      d.snap('open');
      await d.change(`${FIELD('codexEffort')} select`, 'ultra');
      d.snap('ultra-dropped');
    },
  },
  'codex-catalog-inherit': {
    results: models(CODEX_MODELS),
    async run(d) {
      await d.mount({
        runtime: 'codex',
        inherit: true,
        defaults: { codexModel: 'gpt-demo', codexEffort: 'medium' },
        overrides: { codexModel: 'gpt-hidden' },
      });
      d.snap('open');
      await d.click(`${FIELD('codexModel')} .session-config-reset`);
      d.snap('model-reset');
      await d.input(`${FIELD('codexModel')} input`, 'gpt-hidden');
      d.snap('model-hidden');
      await d.click(`${FIELD('codexEffort')} .session-config-reset`);
      d.snap('effort-reset');
    },
  },
  'codex-catalog-empty': {
    results: models([]),
    async run(d) {
      await d.mount({ runtime: 'codex', defaults: { codexModel: 'gpt-demo', codexEffort: 'ultra' } });
      d.snap('open');
    },
  },
  'codex-catalog-not-a-list': {
    results: models({ error: 'nope' }),
    async run(d) {
      await d.mount({ runtime: 'codex' });
      d.snap('open');
    },
  },
  'codex-catalog-fails': {
    results: { getCodexModels: () => Promise.reject(new Error('offline')) },
    async run(d) {
      await d.mount({ runtime: 'codex', defaults: { codexModel: 'gpt-demo' } });
      d.snap('open');
    },
  },
  'codex-resume': {
    results: models(CODEX_MODELS),
    async run(d) {
      await d.mount({ runtime: 'codex', resume: true, defaults: { codexModel: 'gpt-demo' } });
      d.snap('open');
    },
  },
  opencode: {
    async run(d) {
      await d.mount({ runtime: 'opencode', defaults: { opencodeModel: 'demo/model' } });
      d.snap('open');
      await d.click(`${FIELD('dangerouslySkipPermissions')} input`);
      await d.click(MORE);
      await d.input(`${FIELD('opencodeEffort')} input`, 'high');
      d.snap('typed');
    },
  },
  'unknown-runtime': {
    async run(d) {
      await d.mount({ runtime: 'future-cli' });
      d.snap('open');
    },
  },
  'invalid-overrides': {
    async run(d) {
      await d.mount({ runtime: 'claude', overrides: { bogus: 1 } });
      d.snap('threw');
      await d.mount({ runtime: 'claude', overrides: { chrome: 'yes' } });
      d.snap('threw-again');
    },
  },
  'unsafe-text-throws-from-getters': {
    async run(d) {
      await d.mount({ runtime: 'claude' });
      await d.click(MORE);
      await d.input(`${FIELD('model')} input`, 'bad\u0001name');
      d.snap('unsafe-model');
      await d.input(`${FIELD('model')} input`, 'good');
      d.snap('fixed');
    },
  },
  'two-forms': {
    async run(d) {
      await d.mount({ runtime: 'claude', defaults: { model: 'opus' } });
      await d.mount({ runtime: 'codex', defaults: { codexModel: 'gpt-demo' } });
      d.snap('open');
      await d.input(`#host ${FIELD('model')} input`, 'sonnet');
      await d.input(`#host2 ${FIELD('codexModel')} input`, 'gpt-any');
      d.snap('typed');
    },
  },
};
