// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Node Knowledge tab's Impact view (impact.tsx) in the cases its golden does not draw: what an analysis answers
// when it is the tests, when the base is a branch or a commit, when it has no base, one file or one symbol, a longer
// list, and what is sent when the tab reads the form again.
import { act, fireEvent, render } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import { ImpactResultView, KnowledgeImpact, knImpact, knImpactArgs, knRunImpact } from './impact';
import type { ImpactView } from './impact';
import * as AgentsModule from './agents';
import * as Files from './state';
import { knState, knowledgeTabs } from './state';
import { knowledgeHarness, project, renderKnowledgeView, settle } from './knowledge.scenarios';
import { pick, pickOf } from '../../../../testing/dom-query';
import type { TestImpact } from '../../../../shared/src/knowledge-model';
import { fieldsOf } from '../../../common/unknown-values';
import { partly } from '../../../../testing/stand-in';
import { wireProjectPage } from '../../app/wire/project-page';

wireProjectPage();

const h = knowledgeHarness();
const P = project();

const page = (extra: Record<string, unknown> = {}) => ({
  base: 'main',
  changed_files: ['a.ts'],
  changed_total: 1,
  seed_symbols: 1,
  impacted_total: 1,
  impacted: { cols: ['qn', 'name', 'label', 'file', 'hop', 'via_qn', 'via_edge'], rows: [['x.a', 'a', 'Function', 'a.ts', 1, 'x.b', 'CALLS']] },
  impacted_modules: [{ module: 'x', count: 3 }],
  ...extra,
});
/** A new Impact data of the folder, with what a test sets in it. */
const view = (init: Partial<ImpactView> = {}): ImpactView => {
  knowledgeTabs.delete(P.id);
  return Object.assign(knImpact(knState(P), '/work/api'), init);
};
const queries = () => h.calls.filter((c) => c[0] === 'knowledgeQuery').map((c) => fieldsOf(c[1][3]));

describe('the arguments', () => {
  test('a depth that is not a number is 2; a reference that is empty names no base', () => {
    const base = { scope: 'impact', depth: Number.NaN, fixpoint: false, against: 'since', ref: '   ' };
    expect(knImpactArgs(base)).toMatchObject({ depth: 2 });
    expect(knImpactArgs(base).since).toBeUndefined();
    expect(knImpactArgs({ ...base, depth: 0 }).depth).toBe(2);
    expect(knImpactArgs({ ...base, against: 'branch' }).base_branch).toBeUndefined();
    expect(knImpactArgs({ ...base, against: 'other', ref: 'x' })).not.toHaveProperty('since');
  });
});

describe('running the analysis', () => {
  test("an error is the view's; the tests are asked for as a scope of their own", async () => {
    const d = view({ scope: 'tests' });
    h.answers.knowledgeQuery = () => ({ error: 'no diff' });
    await knRunImpact(P, '/work/api', d);
    expect(d.error).toBe('no diff');
    h.answers.knowledgeQuery = () => ({ test_impact: { decision: 'run_all', totals: { tests: 9, suites: 2 } } });
    await knRunImpact(P, '/work/api', d);
    expect(d.result).toMatchObject({ tests: { decision: 'run_all', tests: 9 } });
    expect(d.error).toBeNull();
  });

  test('the next page is added to the first one; a first page has no earlier one; a page after the tests starts again', async () => {
    const d = view({ scope: 'impact' });
    h.answers.knowledgeQuery = () => page({ impacted_has_more: true, impacted_next_cursor: 'c1' });
    await knRunImpact(P, '/work/api', d);
    expect(d.result).toMatchObject({ impactedCursor: 'c1' });
    h.answers.knowledgeQuery = () => page({ impacted: { cols: ['qn', 'name'], rows: [['x.c', 'c']] } });
    await knRunImpact(P, '/work/api', d, { more: true });
    expect(queries().at(-1)).toMatchObject({ impact_cursor: 'c1' });
    expect(d.result).toHaveProperty('impacted.length', 2);
    d.result = { tests: partly<TestImpact>({}) };
    await knRunImpact(P, '/work/api', d, { more: true });
    expect(queries().at(-1)).not.toHaveProperty('impact_cursor');
    expect(d.result).toHaveProperty('impacted.length', 1);
    Object.assign(d, { result: null });
    await knRunImpact(P, '/work/api', d, { more: true });
    expect(d).toHaveProperty('result.impacted.length', 1);
  });
});

describe('what the answer shows', () => {
  const draw = (d: ImpactView) => render(<ImpactResultView project={P} folder="/work/api" d={d} run={vi.fn(() => Promise.resolve())} />).container;

  test('the tests: no decision, the reasons to run everything, the warnings', () => {
    const bare = draw(view({ result: { tests: { decision: null, experimental: true, lanes: [], tests: 0, suites: 0, runAllReasons: [], warnings: [] } } }));
    expect(bare.textContent).toContain('No decision · 0 suites · 0 tests');
    expect(bare.textContent).not.toContain('Run everything because');
    const full = draw(view({ result: { tests: { decision: 'run_all', experimental: true, lanes: [], tests: 4, suites: 1, runAllReasons: ['a', 'b'], warnings: ['careful'] } } }));
    expect(full.textContent).toContain('Decision: run_all · 1 suites · 4 tests');
    expect(full.textContent).toContain('Run everything because: a; b');
    expect(full.textContent).toContain('careful');
  });

  test('one file and one symbol read in the singular, and a base is named only when there is one', async () => {
    h.answers.knowledgeQuery = () => page({ base: null, changed_total: 1, seed_symbols: 1 });
    const d = view();
    await knRunImpact(P, '/work/api', d);
    expect(draw(d).querySelector('.kn-results-meta')?.textContent).toBe('1 file changed · 1 symbol in them · 1 reached');
    h.answers.knowledgeQuery = () => page({ base: 'main', changed_total: 2, seed_symbols: 3 });
    await knRunImpact(P, '/work/api', d);
    expect(draw(d).querySelector('.kn-results-meta')?.textContent).toBe('2 files changed against main · 3 symbols in them · 1 reached');
  });

  test('no changed files, no impacted symbols, no modules; an impacted symbol with no step, kind, file or origin', async () => {
    h.answers.knowledgeQuery = () => page({ changed_files: [], impacted: { cols: ['qn', 'name'], rows: [] }, impacted_modules: [] });
    const d = view();
    await knRunImpact(P, '/work/api', d);
    const empty = draw(d);
    expect(empty.textContent).toContain('No changed files.');
    expect(empty.textContent).toContain('Nothing calls the changed symbols.');
    expect(empty.querySelector('.kn-chips')).toBeNull();
    expect(empty.querySelector('[data-kn-act="more"]')).toBeNull();
    h.answers.knowledgeQuery = () => page({ impacted: { cols: ['qn', 'name'], rows: [['x.a', 'a']] }, impacted_has_more: true, impacted_next_cursor: 'c' });
    await knRunImpact(P, '/work/api', d);
    const bare = draw(d);
    expect(bare.querySelector('.kn-hop')?.textContent).toBe('');
    expect(bare.querySelector('[data-kn-impact] .kn-label')).toBeNull();
    expect(bare.querySelector('.kn-result-meta')).toBeNull();
    expect(bare.querySelector('[data-kn-impact] .kn-result-where')?.textContent).toBe('');
    expect(bare.querySelector('[data-kn-act="more"]')).not.toBeNull();
  });

  test('a way in that is not a call is named; clicks open the file, the symbol, and more', async () => {
    const open = vi.spyOn(Files, 'knOpenInFiles').mockImplementation(() => Promise.resolve());
    h.answers.knowledgeQuery = () => page({ impacted: { cols: ['qn', 'name', 'via_qn', 'via_edge'], rows: [['x.a', 'a', 'x.b', 'IMPORTS']] }, impacted_has_more: true, impacted_next_cursor: 'c' });
    const d = view();
    await knRunImpact(P, '/work/api', d);
    const run = vi.fn(() => Promise.resolve());
    const { container } = render(<ImpactResultView project={P} folder="/work/api" d={d} run={run} />);
    expect(container.querySelector('.kn-result-meta')?.textContent).toBe('via b (IMPORTS)');
    fireEvent.click(pick(container, '[data-kn-file]'));
    fireEvent.click(pick(container, '[data-kn-act="more"]'));
    expect(run).toHaveBeenCalledWith({ more: true });
    expect(open).toHaveBeenCalledWith(P, '/work/api', 'a.ts');
  });

  test('an error, a first read, and nothing yet', () => {
    expect(draw(view({ error: 'bad' })).textContent).toBe('bad');
    expect(draw(view({ loading: true })).textContent).toBe('Reading the change…');
    expect(draw(view()).textContent).toMatch(/^See what a change touches/);
    const reading = draw(view({ loading: true, result: { tests: { decision: 'skip', experimental: true, lanes: [], tests: 0, suites: 0, runAllReasons: [], warnings: [] } } }));
    expect(reading.textContent).toContain('Tests to run');
  });
});

describe('the form', () => {
  const impact = () => renderKnowledgeView(KnowledgeImpact);

  test('a depth that is not a number starts the form at 2 steps', () => {
    knImpact(knState(P), '/work/api').depth = 0;
    expect(impact().container.querySelector<HTMLInputElement>('[data-kn-field="depth"]')?.value).toBe('2');
  });

  test("a branch asks for its base, and its reference is asked in the form's own words", async () => {
    knImpact(knState(P), '/work/api').against = 'branch';
    h.answers.knowledgeQuery = () => page();
    const { container } = impact();
    expect(container.querySelector<HTMLInputElement>('[data-kn-field="ref"]')?.placeholder).toMatch(/^base branch/);
    fireEvent.change(pick(container, '[data-kn-field="ref"]'), { target: { value: ' dev ' } });
    fireEvent.submit(pick(container, 'form'));
    await settle();
    expect(queries().at(-1)).toMatchObject({ base_branch: 'dev' });
  });

  test('the form read again after the comparison changed: the reference, the depth and the end are the ones typed', async () => {
    h.answers.knowledgeQuery = () => page();
    const { container } = impact();
    expect(container.querySelector('[data-kn-field="ref"]')).toBeNull();
    fireEvent.change(pick(container, '[data-kn-field="against"]'), { target: { value: 'since' } });
    const ref = pickOf(container, '[data-kn-field="ref"]', HTMLInputElement);
    expect(ref.placeholder).toBe('commit, tag or ref');
    fireEvent.change(ref, { target: { value: 'v1' } });
    fireEvent.change(pick(container, '[data-kn-field="depth"]'), { target: { value: '5' } });
    fireEvent.click(pick(container, '[data-kn-field="fixpoint"]'));
    fireEvent.submit(pick(container, 'form'));
    await settle();
    expect(queries().at(-1)).toMatchObject({ since: 'v1', depth: 5, fixpoint: true });
  });

  test('a form that lost its fields keeps what the view had; picking a scope asks again with it', async () => {
    h.answers.knowledgeQuery = () => page();
    const { container } = impact();
    for (const field of Array.from(container.querySelectorAll('[data-kn-field]'))) field.remove();
    fireEvent.click(pick(container, '[data-kn-scope="files"]'));
    await settle();
    expect(queries().at(-1)).toMatchObject({ scope: 'files', depth: 2, since: 'HEAD' });
    expect(knImpact(knState(P), '/work/api').fixpoint).toBe(false);
  });

  test('a view that went away while it read draws nothing more; an analysis that starts on its own runs once', async () => {
    const answers: (() => void)[] = [];
    h.answers.knowledgeQuery = () =>
      new Promise((resolve) => {
        answers.push(() => {
          resolve(page());
        });
      });
    const d = knImpact(knState(P), '/work/api');
    d.autorun = true;
    const first = impact();
    expect(queries()).toHaveLength(1);
    expect(d.autorun).toBe(false);
    first.unmount();
    answers.forEach((done) => {
      done();
    });
    await settle();
    expect(document.querySelector('.kn-impact-grid')).toBeNull();
  });

  test('the review button starts from the change the form describes', () => {
    const ask = vi.spyOn(AgentsModule, 'knAskAgent').mockImplementation(() => undefined);
    const d = knImpact(knState(P), '/work/api');
    const { container, props } = impact();
    const button = () => pick(container, '[data-kn-ask="review"]');
    fireEvent.click(button());
    expect(ask).toHaveBeenLastCalledWith(props.project, '/work/api', 'review', { change: 'the uncommitted changes', base_branch: '' });
    d.against = 'branch';
    d.ref = '';
    act(() => {
      fireEvent.click(button());
    });
    expect(ask).toHaveBeenLastCalledWith(props.project, '/work/api', 'review', { change: 'this branch', base_branch: '' });
    d.ref = ' dev ';
    fireEvent.click(button());
    expect(ask).toHaveBeenLastCalledWith(props.project, '/work/api', 'review', { change: 'dev', base_branch: 'dev' });
    d.against = 'since';
    fireEvent.click(button());
    expect(ask).toHaveBeenLastCalledWith(props.project, '/work/api', 'review', { change: 'dev', base_branch: '' });
  });
});
