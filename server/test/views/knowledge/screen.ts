// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A project's code graph for the tests of its views, and moving the cursor of a list to a row.
import assert from 'node:assert/strict';
import type { KnowledgeFolder, KnowledgeStatus } from '@axiboard/shared/remote/dto-review';
import type { ViewDefinition, ViewTarget } from '../../../src/ui/contract';
import { VIEWS } from '../../../src/views/knowledge/index';
import { createFakeLink, type FakeLink } from '../../support/fake-link';
import { renderView, type Rendered } from '../../support/render-view';

export const folder = (over: Partial<KnowledgeFolder> = {}): KnowledgeFolder => ({ path: '/work/demo', mode: 'in-place', name: 'demo', shared: false, indexed: true, index: null, job: null, error: null, ...over });

export const binary = {
  found: { version: '1.0.0', source: 'agents', path: '/opt/demo/cbm', ok: true },
  minimum: '0.6.0',
  pinned: '1.0.0',
  latest: null,
  updateAvailable: false,
  canDownload: true,
  download: null,
  installDir: '/opt/demo/bin',
};

export const status = (over: Partial<KnowledgeStatus> = {}): KnowledgeStatus => ({
  ok: true,
  binary,
  client: { running: true, error: null, halted: false },
  agents: { claude: 'global', codex: 'session' },
  settings: { enabled: true, mode: 'full', toolProfile: 'all', crossRepo: false, autoRefresh: true, names: {}, share: {}, savedQueries: [] },
  folders: [folder()],
  error: null,
  ...over,
});

const isAnswer = (value: unknown): value is (asked: object) => unknown => typeof value === 'function';

/** The graph's answers by tool; a function gets the tool's arguments. */
export const tools =
  (answers: Record<string, unknown>) =>
  (_project: string, _folder: string, tool: string, args: object): unknown => {
    const answer = answers[tool] ?? {};
    return isAnswer(answer) ? answer(args) : answer;
  };

export function viewOf(views: readonly ViewDefinition[], id: string): ViewDefinition {
  const found = views.find((one) => one.id === id);
  assert.ok(found, id);
  return found;
}

export type Answers = Parameters<typeof createFakeLink>[0];

export async function show(id: string, target: ViewTarget, answers: Answers): Promise<Rendered & { link: FakeLink }> {
  const link = createFakeLink(answers);
  return { ...(await renderView(viewOf(VIEWS, id), target, link, { width: 120, height: 45 })), link };
}

/** The graph view of project p1 on one of its tabs. */
export const showTab = (tab: string, answers: Answers, state: KnowledgeStatus = status()) => show('knowledge.graph', { projectId: 'p1', focusOn: { tab } }, { 'get-knowledge-status': state, ...answers });

const onRow = (frame: string, text: string): boolean =>
  frame.split('\n').some((line) => {
    const at = line.indexOf('› ');
    return (
      at >= 0 &&
      line
        .slice(at + 2)
        .trimStart()
        .startsWith(text)
    );
  });

/** Moves down until the cursor of the list is on the row that starts with the text. */
export async function select(screen: Rendered, text: string): Promise<void> {
  for (let step = 0; step < 60; step += 1) {
    if (onRow(await screen.frame(), text)) return;
    await screen.press('down');
  }
  throw new Error(`No row starts with ${text}\n${await screen.frame()}`);
}
