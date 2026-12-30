// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Node Knowledge tab (KnowledgeTab.tsx) in the cases its test does not draw: a graph without a date, a view that
// asks for the whole tab to be drawn again, a status that cannot be read, and the project with one folder.
import { act } from 'react';
import { describe, expect, test, vi } from 'vitest';
import { drawKnowledgeTab } from './KnowledgeTab';
import { registerKnowledgeView } from './registry';
import type { KnowledgeViewProps } from './registry';
import { knState } from './state';
import { knowledgeHarness, newBody, project, ready, settle } from './knowledge.scenarios';
import { pickOf } from '../../../../testing/dom-query';
import { must } from '../../../../testing/dom-query';
import { wireProjectPage } from '../../app/wire/project-page';

wireProjectPage();

const h = knowledgeHarness();

describe('the bar', () => {
  test('the size of the graph shown, with its date when it has one and without when it has not', async () => {
    const body = newBody(h);
    h.answers.getKnowledgeStatus = () => ({ binary: { found: { path: '/x', version: '1', ok: true } }, settings: { enabled: true }, folders: [{ path: '/work/api', indexed: true, index: { nodes: 1500, edges: 3 } }, ready('/work/web', 'web')] });
    act(() => {
      drawKnowledgeTab(must(h.page.selected), body);
    });
    await settle();
    expect(body.querySelector('.kn-subnav-meta')?.textContent).toBe('1,500 nodes · 3 links');
    act(() => {
      pickOf(body, '.kn-folder-select', HTMLSelectElement).value = '/work/web';
    });
    knState(must(h.page.selected)).folder = '/work/web';
    act(() => {
      drawKnowledgeTab(must(h.page.selected), body);
    });
    expect(body.querySelector('.kn-subnav-meta')?.textContent).toMatch(/^10 nodes · 20 links · /);
  });

  test('a project with one folder names it instead of offering a choice', async () => {
    const one = project(['/work/api']);
    one.root = '';
    h.page.selected = one;
    h.answers.getKnowledgeStatus = () => ({ binary: { found: { path: '/x', version: '1', ok: true } }, folders: [ready('/work/api', 'api')] });
    const body = newBody(h);
    act(() => {
      drawKnowledgeTab(one, body);
    });
    await settle();
    expect(body.querySelector('.kn-folder-select')).toBeNull();
    expect(body.querySelector('.kn-folder-one')?.getAttribute('title')).toBe('/work/api');
  });
});

describe('the whole tab', () => {
  test('a view can ask for it to be drawn again, and it is', async () => {
    let seen: KnowledgeViewProps | null = null;
    registerKnowledgeView('search', (props) => {
      seen = props;
      return <div className="probe" />;
    });
    const proj = must(h.page.selected);
    knState(proj).view = 'search';
    const body = newBody(h);
    act(() => {
      drawKnowledgeTab(proj, body);
    });
    await settle();
    const first = body.querySelector('.probe');
    const props = seen as KnowledgeViewProps | null;
    act(() => {
      props?.redrawTab();
    });
    expect(body.querySelector('.probe')).not.toBe(first);
  });

  test('a status that cannot be read leaves the tab as it was', async () => {
    h.answers.getKnowledgeStatus = () => Promise.reject(new Error('offline'));
    const body = newBody(h);
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    act(() => {
      drawKnowledgeTab(must(h.page.selected), body);
    });
    await settle();
    process.off('unhandledRejection', unhandled);
    expect(unhandled).not.toHaveBeenCalled();
    expect(body.querySelector('.kn-loading')).not.toBeNull();
  });
});
