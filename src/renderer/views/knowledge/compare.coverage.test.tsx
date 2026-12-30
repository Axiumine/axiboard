// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Node Knowledge tab's Compare view (compare.tsx) in the cases its golden does not draw: lists of nodes and calls
// that lack a kind, a file or a type, a status that is not there yet, two folders that cannot be told apart, a form
// without its fields, a comparison whose answer is complete, and a view that goes away while it compares.
import { act, fireEvent, render } from '@testing-library/react';
import { describe, expect, test } from 'vitest';
import { KnCompareList, KnowledgeCompare } from './compare';
import { knState } from './state';
import type { KnStatus } from './state';
import { knowledgeHarness, project, ready, renderKnowledgeView, settle } from './knowledge.scenarios';
import { pick, pickOf } from '../../../../testing/dom-query';
import { wireProjectPage } from '../../app/wire/project-page';

wireProjectPage();

const h = knowledgeHarness();
const TWO: KnStatus = { folders: [ready('/work/api', 'api'), ready('/work/web', 'web')] };

const answer = (extra: Record<string, unknown> = {}) => ({
  base: { project: 'api', node_count: 10, edge_count: 20 },
  target: { project: 'web', node_count: 12, edge_count: 22 },
  nodes: { added: { items: [{ qualified_name: 'web.fn', label: 'Function', file_path: 'a.ts' }, { qualified_name: 'web.bare' }] }, removed: { items: [] } },
  edges: {
    added: {
      items: [
        { type: 'CALLS', source: { qualified_name: 'web.a' }, target: { qualified_name: 'web.b' } },
        { source: { qualified_name: 'web.c' }, target: { qualified_name: 'web.d' } },
      ],
    },
    removed: { items: [] },
  },
  ...extra,
});

describe('the lists', () => {
  test('a symbol without a kind or a file, a call without a type, and nothing at all', () => {
    const nodes = render(
      <KnCompareList
        title="Only in web"
        kind="nodes"
        items={[
          { qn: 'web.a', name: 'a', label: 'Class', file: 'x.ts', start: null, end: null },
          { qn: 'web.b', name: 'b', label: '', file: null, start: null, end: null },
        ]}
      />,
    ).container;
    expect([...nodes.querySelectorAll('.kn-result-where')].map((e) => e.textContent)).toEqual(['x.ts', '']);
    expect(nodes.querySelectorAll('.kn-label')).toHaveLength(1);
    const edges = render(
      <KnCompareList
        title="Calls"
        kind="edges"
        items={[
          { type: 'CALLS', from: 'a', to: 'b', fromFile: null },
          { type: null, from: 'c', to: 'd', fromFile: null },
        ]}
      />,
    ).container;
    expect([...edges.querySelectorAll('.kn-label')].map((e) => e.textContent)).toEqual(['CALLS', '']);
    expect(render(<KnCompareList title="None" kind="nodes" items={[]} />).container.textContent).toContain('None');
  });
});

describe('the view', () => {
  test('without a status, or with one indexed folder, it says it needs two', () => {
    expect(renderKnowledgeView(KnowledgeCompare).container.textContent).toContain('Compare needs two indexed folders');
    knState(project()).status = { folders: [ready('/work/api', 'api'), { path: '/work/web', indexed: false }] };
    expect(renderKnowledgeView(KnowledgeCompare).container.textContent).toContain('Compare needs two indexed folders');
  });

  test('two folders with the same path are told apart by their place in the list', () => {
    knState(project()).status = { folders: [ready('/work/api', 'api'), ready('/work/api', 'api')] };
    const view = renderKnowledgeView(KnowledgeCompare);
    expect(view.container.querySelector<HTMLSelectElement>('[data-kn-field="target"]')?.value).toBe('/work/api');
  });

  test('picks the two folders, compares them, and says the answer is complete or partial', async () => {
    knState(project()).status = TWO;
    h.answers.knowledgeCompare = () => answer();
    const view = renderKnowledgeView(KnowledgeCompare);
    expect(view.container.querySelector('.kn-empty')?.textContent).toBe('Pick the two folders, then Compare.');
    fireEvent.submit(pick(view.container, 'form'));
    expect(view.container.querySelector('.kn-loading')?.textContent).toBe('Comparing…');
    await settle();
    expect(h.calls.find((c) => c[0] === 'knowledgeCompare')?.[1]).toEqual(['p1', '/work/api', '/work/web', { limit: 1000 }]);
    expect(view.container.querySelector('.kn-results-meta')?.textContent).toBe('api: 10 nodes · web: 12 nodes');
    expect(view.container.querySelector('.kn-results-meta .kn-error-text')).toBeNull();
    expect(view.container.querySelectorAll('.kn-impact-grid .ws-card')).toHaveLength(4);
    h.answers.knowledgeCompare = () => answer({ nodes: { added: { items: [], truncated: true }, removed: { items: [] } } });
    fireEvent.submit(pick(view.container, 'form'));
    await settle();
    expect(view.container.querySelector('.kn-results-meta .kn-error-text')?.textContent).toMatch(/^partial/);
  });

  test('an error of the comparison is shown as text; the same folder on both sides compares nothing', async () => {
    knState(project()).status = TWO;
    h.answers.knowledgeCompare = () => ({ error: 'graph busy' });
    const view = renderKnowledgeView(KnowledgeCompare);
    fireEvent.submit(pick(view.container, 'form'));
    await settle();
    expect(view.container.querySelector('.kn-notice-error')?.textContent).toBe('graph busy');
    const same = pickOf(view.container, '[data-kn-field="target"]', HTMLSelectElement);
    fireEvent.change(same, { target: { value: '/work/api' } });
    const before = h.calls.length;
    fireEvent.submit(pick(view.container, 'form'));
    await settle();
    expect(h.calls).toHaveLength(before);
  });

  test('a form without its selects keeps the folders it had; a view that went away while it compared draws nothing', async () => {
    knState(project()).status = TWO;
    const waiting: (() => void)[] = [];
    h.answers.knowledgeCompare = () =>
      new Promise((resolve) => {
        waiting.push(() => {
          resolve(answer());
        });
      });
    const view = renderKnowledgeView(KnowledgeCompare);
    const form = pick(view.container, 'form');
    for (const select of Array.from(form.querySelectorAll('select'))) select.remove();
    await act(async () => {
      fireEvent.submit(form);
      await Promise.resolve();
    });
    expect(h.calls.find((c) => c[0] === 'knowledgeCompare')?.[1]).toEqual(['p1', '/work/api', '/work/web', { limit: 1000 }]);
    view.unmount();
    waiting.forEach((done) => {
      done();
    });
    await settle();
    expect(document.querySelector('.kn-results-meta')).toBeNull();
  });
});
