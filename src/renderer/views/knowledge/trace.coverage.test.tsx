// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Node Knowledge tab's Trace view (trace.tsx) in the cases its golden does not draw: the graph and its bar, the
// nodes that open a step or are picked, the lists, an ambiguous name, a trace with no calls, a failure, recorded call
// paths, and what the form is read as.
import { act, fireEvent } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import { KnowledgeTrace } from './trace';
import * as ExploreState from './explore-state';
import { knTraceState } from './explore-state';
import { knState } from './state';
import { knowledgeHarness, project, renderKnowledgeView, settle } from './knowledge.scenarios';
import { pick, pickOf } from '../../../../testing/dom-query';
import { fieldsOf } from '../../../common/unknown-values';
import { wireProjectPage } from '../../app/wire/project-page';

wireProjectPage();

const h = knowledgeHarness();
const P = project();
const rows = (data: unknown[][]) => ({ cols: ['qn', 'name', 'label', 'file', 'hop', 'risk'], rows: data });
const data = () => knTraceState(knState(P), '/work/api');
const traced = (extra: Record<string, unknown> = {}) => ({
  function: 'shop.charge',
  callers: rows([
    ['a.up', 'up', 'Function', 'a.ts', 1, 'HIGH'],
    ['a.up2', 'up2', null, null, 1, null],
  ]),
  callees: rows([['a.down', 'down', 'Function', 'd.ts', undefined, 'LOW']]),
  ...extra,
});
const queries = () => h.calls.filter((c) => c[0] === 'knowledgeQuery').map((c) => fieldsOf(c[1][3]));
const trace = async (init: Record<string, unknown> = {}, answer: unknown = traced()) => {
  h.answers.knowledgeQuery = () => answer;
  Object.assign(data(), init);
  const view = renderKnowledgeView(KnowledgeTrace);
  await settle();
  return view;
};
const run = async (view: { container: HTMLElement }) => {
  fireEvent.submit(pick(view.container, 'form'));
  await settle();
};

describe('the graph', () => {
  test('a root with the callers on its left and the callees on its right; a node that is picked fills the bar below, the root has no Trace from here', async () => {
    const open = vi.spyOn(ExploreState, 'knOpenSymbolPanel').mockImplementation(() => undefined);
    const again = vi.spyOn(ExploreState, 'knOpenTrace').mockImplementation(() => undefined);
    const view = await trace({ name: 'shop.charge', label: null });
    await run(view);
    expect(view.container.querySelectorAll('.kn-node')).toHaveLength(4);
    expect(view.container.querySelector('.kn-node--root')?.getAttribute('title')).toBe('shop.charge');
    const node = (id: string) => pick(view.container, `[data-kn-node="${id}"]`);
    expect(node('c/a.up').getAttribute('title')).toBe('a.up · HIGH');
    act(() => {
      fireEvent.click(node('root'));
    });
    expect(view.container.querySelector('.kn-node-bar-name')?.textContent).toBe('shop.charge');
    expect(view.container.querySelector('[data-kn-act="node-trace"]')).toBeNull();
    fireEvent.click(pick(view.container, '[data-kn-act="node-code"]'));
    expect(open).toHaveBeenCalledWith(P, '/work/api', 'shop.charge');
    h.answers.knowledgeQuery = () => traced({ callers: rows([['b.far', 'far', 'Function', 'b.ts', 1, null]]), callees: rows([]) });
    await act(async () => {
      fireEvent.click(node('c/a.up'));
      await Promise.resolve();
    });
    await settle();
    expect(node('c/a.up').className).toContain('selected');
    expect(view.container.querySelector('.kn-node-bar')?.textContent).toContain('a.up');
    expect(view.container.querySelector('.kn-risk')).not.toBeNull();
    fireEvent.click(pick(view.container, '[data-kn-act="node-trace"]'));
    expect(again).toHaveBeenCalledWith(P, '/work/api', 'a.up', 'up');
  });

  test('a node without a risk has no risk in the bar, and one already open is only picked', async () => {
    const view = await trace({ name: 'shop.charge', label: 'Charge' });
    await run(view);
    h.answers.knowledgeQuery = () => traced({ callers: rows([]), callees: rows([]) });
    const node = (id: string) => pick(view.container, `[data-kn-node="${id}"]`);
    await act(async () => {
      fireEvent.click(node('c/a.up2'));
      await Promise.resolve();
    });
    await settle();
    act(() => {
      fireEvent.click(node('c/a.up2'));
    });
    expect(node('c/a.up2').className).toContain('selected');
    expect(view.container.querySelector('.kn-node-bar .kn-risk')).toBeNull();
  });

  test('a graph drawn for a view that went away while a node opened is not drawn again', async () => {
    const view = await trace({ name: 'shop.charge', label: 'Charge' });
    await run(view);
    const waiting: (() => void)[] = [];
    h.answers.knowledgeQuery = () =>
      new Promise((resolve) => {
        waiting.push(() => {
          resolve(traced());
        });
      });
    fireEvent.click(pick(view.container, '[data-kn-node="c/a.up"]'));
    view.container.remove();
    waiting.forEach((done) => {
      done();
    });
    await settle();
    expect(view.container.querySelector('.kn-graph')).not.toBeNull();
  });
});

describe('the form', () => {
  test('a depth that is not a number starts it at 3 steps', async () => {
    const view = await trace({ show: 'list', depth: 0 });
    expect(view.container.querySelector<HTMLInputElement>('[data-kn-field="depth"]')?.value).toBe('3');
  });

  test('a trace that ends after the view went away draws nothing more', async () => {
    const view = await trace({ name: 'shop.charge' });
    const waiting: (() => void)[] = [];
    h.answers.knowledgeQuery = () =>
      new Promise((resolve) => {
        waiting.push(() => {
          resolve(traced());
        });
      });
    fireEvent.submit(pick(view.container, 'form'));
    view.container.remove();
    waiting.forEach((done) => {
      done();
    });
    await settle();
    expect(view.container.querySelector('.kn-graph')).toBeNull();
  });
});

describe('the lists', () => {
  test('both sides with their hop, risk, name and file; one side only for a direction; a side with nothing says None', async () => {
    const view = await trace({ name: 'shop.charge', show: 'list' });
    await run(view);
    expect([...view.container.querySelectorAll('.kn-trace-side .ws-card-title')].map((e) => e.textContent)).toEqual(['Called by', 'Calls']);
    expect(view.container.querySelector('[data-kn-trace="c0"] .kn-risk')?.textContent).toBe('HIGH');
    expect(view.container.querySelector('[data-kn-trace="c1"] .kn-risk')?.textContent).toBe('');
    expect(view.container.querySelector('[data-kn-trace="c1"] .kn-result-where')?.textContent).toBe('');
    expect(view.container.querySelector('[data-kn-trace="e0"] .kn-hop')?.textContent).toBe('');
    expect(view.container.querySelector<HTMLInputElement>('[data-kn-field="depth"]')?.value).toBe('3');
    const open = vi.spyOn(ExploreState, 'knOpenSymbolPanel').mockImplementation(() => undefined);
    fireEvent.click(pick(view.container, '[data-kn-trace="e0"]'));
    expect(open).toHaveBeenCalledWith(P, '/work/api', 'a.down');
    fireEvent.change(pick(view.container, '[data-kn-field="direction"]'), { target: { value: 'inbound' } });
    h.answers.knowledgeQuery = () => traced({ callers: rows([]) });
    await run(view);
    expect([...view.container.querySelectorAll('.kn-trace-side .ws-card-title')].map((e) => e.textContent)).toEqual(['Called by']);
    expect(view.container.querySelector('.kn-trace-side')?.textContent).toContain('None');
    fireEvent.change(pick(view.container, '[data-kn-field="direction"]'), { target: { value: 'outbound' } });
    await run(view);
    expect([...view.container.querySelectorAll('.kn-trace-side .ws-card-title')].map((e) => e.textContent)).toEqual(['Calls']);
  });

  test('Graph and List switch the way of showing, and ask again only when a name is typed; the steps are read from the form', async () => {
    const view = await trace({});
    fireEvent.click(pick(view.container, '[data-kn-show="graph"]'));
    expect(h.calls).toEqual([]);
    fireEvent.click(pick(view.container, '[data-kn-show="list"]'));
    await settle();
    expect(h.calls).toEqual([]);
    expect(data().show).toBe('list');
    data().name = 'shop.charge';
    fireEvent.change(pick(view.container, '[data-kn-field="name"]'), { target: { value: 'shop.charge' } });
    fireEvent.change(pick(view.container, '[data-kn-field="depth"]'), { target: { value: '5' } });
    fireEvent.click(pick(view.container, '[data-kn-field="tests"]'));
    fireEvent.change(pick(view.container, '[data-kn-field="mode"]'), { target: { value: 'data_flow' } });
    h.answers.knowledgeQuery = () => traced();
    fireEvent.click(pick(view.container, '[data-kn-show="graph"]'));
    await settle();
    expect(queries()[0]).toMatchObject({ function_name: 'shop.charge', depth: 1, mode: 'data_flow', include_tests: true });
    expect(data()).toMatchObject({ depth: 5, show: 'graph' });
    fireEvent.click(pick(view.container, '[data-kn-show="list"]'));
    await settle();
    fireEvent.change(pick(view.container, '[data-kn-field="depth"]'), { target: { value: '0' } });
    fireEvent.submit(pick(view.container, 'form'));
    await settle();
    expect(data().depth).toBe(3);
  });
});

describe('what a trace can answer', () => {
  test('a name that is not one symbol offers the choices, and a choice traces it', async () => {
    const view = await trace(
      { name: 'charge' },
      {
        status: 'ambiguous',
        message: 'Two functions',
        suggestions: [
          { qualified_name: 'a.charge', name: 'charge' },
          { qualified_name: 'b.charge', name: 'charge' },
        ],
      },
    );
    await run(view);
    expect(view.container.querySelector('.ws-help')?.textContent).toBe('Two functions');
    h.answers.knowledgeQuery = () => traced();
    fireEvent.click(pick(view.container, '[data-kn-result="a1"]'));
    await settle();
    expect(queries()).toHaveLength(2);
    expect(queries()[1]).toMatchObject({ function_name: 'b.charge' });
    expect(data()).toMatchObject({ name: 'b.charge', label: 'charge' });
    expect(pickOf(view.container, '[data-kn-field="name"]', HTMLInputElement).value).toBe('b.charge');
  });

  test('a trace with no calls shows what CBM said; one that failed shows the failure; one that runs says so', async () => {
    const view = await trace({ name: 'lonely' }, { function: 'lonely' });
    await run(view);
    expect(view.container.querySelector('.kn-source')?.textContent).toContain('"function": "lonely"');
    h.answers.knowledgeQuery = () => ({ error: 'unknown function' });
    await run(view);
    expect(view.container.querySelector('.kn-notice-error')?.textContent).toBe('unknown function');
    const waiting: (() => void)[] = [];
    h.answers.knowledgeQuery = () =>
      new Promise((resolve) => {
        waiting.push(() => {
          resolve(traced());
        });
      });
    fireEvent.submit(pick(view.container, 'form'));
    expect(view.container.querySelector('.kn-loading')?.textContent).toBe('Tracing…');
    waiting.forEach((done) => {
      done();
    });
    await settle();
  });

  test('nothing typed says what a trace is; a name typed over the one a graph was opened with forgets its label; a trace that starts on its own runs once', async () => {
    const view = await trace({ name: '', label: 'Old' });
    expect(view.container.querySelector('.kn-empty')?.textContent).toMatch(/^Trace a function/);
    fireEvent.change(pick(view.container, '[data-kn-field="name"]'), { target: { value: 'shop.refund' } });
    await run(view);
    expect(data().label).toBeNull();
    view.unmount();
    const own = await trace({ name: 'shop.charge', label: 'Charge', autorun: true });
    expect(queries().at(-1)).toMatchObject({ function_name: 'shop.charge' });
    expect(data().autorun).toBe(false);
    fireEvent.submit(pick(own.container, 'form'));
    await settle();
    expect(data().label).toBe('Charge');
  });

  test('a form that lost its fields keeps the values of the view', async () => {
    const view = await trace({ name: 'shop.charge', mode: 'calls', direction: 'both', depth: 4, show: 'list' });
    for (const field of Array.from(view.container.querySelectorAll('[data-kn-field]'))) field.remove();
    fireEvent.submit(pick(view.container, 'form'));
    await settle();
    expect(data()).toMatchObject({ name: '', mode: 'calls', direction: 'both', depth: 4, tests: false });
  });
});

describe('the recorded call paths', () => {
  const importer = async () => {
    const view = await trace({});
    return {
      view,
      click: async () => {
        fireEvent.click(pick(view.container, '[data-kn-act="import-traces"]'));
        await settle();
      },
    };
  };

  test('a file is read, what was recorded is said, and what was left out', async () => {
    const { view, click } = await importer();
    h.answers.knowledgeImportTracesFile = () => ({ sent: 3, skipped: 2, label: 'run-1' });
    await click();
    expect(view.container.querySelector('.kn-trace-notice')?.textContent).toMatch(/^Recorded 3 call paths as "run-1" \(2 left out: not two names, or not a path\)\./);
    h.answers.knowledgeImportTracesFile = () => ({ sent: 1, skipped: 0, label: 'run-2' });
    await click();
    expect(view.container.querySelector('.kn-trace-notice')?.textContent).toMatch(/^Recorded 1 call path as "run-2"\. Names/);
  });

  test('a file that is not chosen, or that fails, says nothing new', async () => {
    const { view, click } = await importer();
    h.answers.knowledgeImportTracesFile = () => ({ canceled: true });
    await click();
    expect(view.container.querySelector('.kn-trace-notice')).toBeNull();
    const alerts: string[] = [];
    vi.spyOn(window, 'alert').mockImplementation((text: unknown) => {
      alerts.push(String(text));
    });
    h.answers.knowledgeImportTracesFile = () => ({ error: 'not JSON' });
    await click();
    expect(alerts).toEqual(['not JSON']);
    expect(view.container.querySelector('.kn-trace-notice')).toBeNull();
  });
});
