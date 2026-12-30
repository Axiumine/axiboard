// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Ask an agent" and the agents' integration of the Node Knowledge tab: the button and the dialogs (the tab as a whole
// is knowledge-tab.test.tsx's).
/// <reference types="node" />
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { knAskAgentButtonHtml } from './agents';
import { pageDeps } from './page-deps';
import type { KnProject } from './state';
import { must } from '../../../../testing/dom-query';
import { partly } from '../../../../testing/stand-in';
import type { FormDialogHandle, FormDialogOptions } from '../../ui/form-dialog';
import { wireProjectPage } from '../../app/wire/project-page';

wireProjectPage();

const project = (folders: string[]): KnProject => ({ id: 'p1', root: '/work/proj', folders: folders.map((p) => ({ path: p, mode: 'in-place' })) });

let answers: Partial<Record<string, (...args: unknown[]) => unknown>> = {};

beforeEach(() => {
  answers = {};
  const api = new Proxy(
    {},
    {
      get:
        (_target, name: string) =>
        (...args: unknown[]) => {
          const answer = answers[name];
          return Promise.resolve(answer ? answer(...args) : {});
        },
    },
  );
  Reflect.set(window, 'api', api);
});

afterEach(() => {
  Reflect.deleteProperty(window, 'api');
  vi.restoreAllMocks();
});

describe('the agents', () => {
  test('the button markup is the Ask an agent button of its kind', () => {
    for (const kind of ['explore', 'review']) expect(knAskAgentButtonHtml(kind)).toContain(`data-kn-ask="${kind}"`);
  });

  test('Ask an agent and Install open their dialogs, and an error without output is an alert', async () => {
    const opened: FormDialogOptions[] = [];
    vi.spyOn(pageDeps, 'gitGraphOpenDialog').mockImplementation((o) => {
      opened.push(o);
      return partly<FormDialogHandle>({ dialog: document.createElement('div'), close: () => undefined });
    });
    const { knAskAgent, knInstallAgents } = await import('./agents');
    const p = project(['/work/api', '/work/web']);
    for (const [kind, defaults] of [
      ['explore', { question: 'How <b>?' }],
      ['review', { change: 'HEAD~1', base_branch: 'main' }],
      ['review', {}],
      ['explore', undefined],
    ] as const) {
      opened.length = 0;
      knAskAgent(p, '/work/api', kind, defaults);
      expect(opened).toHaveLength(1);
      expect(must(opened[0]).bodyHtml).not.toMatch(/<b>\?/);
    }
    answers.knowledgeInstallAgents = () => ({ output: 'would change <x>' });
    opened.length = 0;
    await knInstallAgents();
    expect(opened).toHaveLength(1);
    expect(must(opened[0]).bodyHtml).toContain('would change &lt;x&gt;');
    // An error without output is an alert, no dialog.
    const alert = vi.spyOn(window, 'alert').mockImplementation(() => undefined);
    answers.knowledgeInstallAgents = () => ({ error: 'fail' });
    opened.length = 0;
    await knInstallAgents();
    expect(opened).toEqual([]);
    expect(alert).toHaveBeenCalledWith('fail');
  });
});
