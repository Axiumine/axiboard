// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The small pieces of the Node Knowledge tab's pages (components.tsx, explore-common.tsx) in their less usual cases,
// and the dialogs of the agents' integration (agents.tsx) answered and submitted.
import { act, fireEvent, render, renderHook } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { knAskAgent, knInstallAgents, AskAgentButton } from './agents';
import { KnBars, KnBusy, KnIcon, KnNotice, KnOption, KnProjectTag, KnTable, KnWorktreeTag } from './components';
import { KN_LABELS, KnOpt, KnSymbolRow, knErrorText, knField, useAlive, useFullRedraw, useOnceAfterDraw, useRepaint, viewConnected } from './explore-common';
import { pageDeps } from './page-deps';
import * as Overlay from '../../ui/overlay-target';
import { at, knowledgeHarness, project } from './knowledge.scenarios';
import { pick } from '../../../../testing/dom-query';
import type { FormDialogHandle } from '../../ui/form-dialog';
import { fieldsOf } from '../../../common/unknown-values';
import { partly } from '../../../../testing/stand-in';
import { wireProjectPage } from '../../app/wire/project-page';

wireProjectPage();

const h = knowledgeHarness();

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the notice', () => {
  test('a title alone, with a text, with actions', () => {
    const bare = render(<KnNotice title="Nothing yet" />).container;
    expect(bare.querySelector('.kn-notice-title')?.textContent).toBe('Nothing yet');
    expect(bare.querySelector('.kn-notice-text')).toBeNull();
    expect(bare.querySelector('.kn-notice-actions')).toBeNull();
    const full = render(<KnNotice title="t" text="why" actions={<button type="button">Do it</button>} />).container;
    expect(full.querySelector('.kn-notice-text')?.textContent).toBe('why');
    expect(full.querySelector('.kn-notice-actions button')?.textContent).toBe('Do it');
  });
});

describe('the tags, icons and options', () => {
  test('the worktree and project folder tags show for their own mode only', () => {
    expect(render(<KnWorktreeTag folder={null} />).container.textContent).toBe('');
    expect(render(<KnWorktreeTag folder={{ path: '/a', mode: 'in-place' }} />).container.textContent).toBe('');
    const worktree = render(<KnWorktreeTag folder={{ path: '/a', mode: 'worktree', branch: 'dev' }} />).container.querySelector('.kn-label');
    expect(worktree?.textContent).toBe('worktree');
    expect(worktree?.getAttribute('title')).toContain('branch dev');
    expect(render(<KnProjectTag folder={undefined} />).container.textContent).toBe('');
    expect(render(<KnProjectTag folder={{ path: '/a', mode: 'worktree' }} />).container.textContent).toBe('');
    expect(render(<KnProjectTag folder={{ path: '/a', mode: 'project' }} />).container.textContent).toBe('project folder');
  });

  test('the busy dot, an icon with or without a size, an option that is selected or not', () => {
    expect(
      render(<KnBusy />)
        .container.querySelector('.kn-busy')
        ?.getAttribute('aria-hidden'),
    ).toBe('true');
    expect(render(<KnIcon name="folder" />).container.querySelector('svg')).not.toBeNull();
    expect(
      render(<KnIcon name="folder" size={20} />)
        .container.querySelector('svg')
        ?.getAttribute('width'),
    ).toBe('20');
    const chosen = render(
      <select>
        <KnOption value="a" label="A" selected />
        <KnOption value="b" label="B" selected={false} />
      </select>,
    ).container;
    expect(chosen.querySelector('option[value="a"]')?.hasAttribute('selected')).toBe(true);
    expect(chosen.querySelector('option[value="b"]')?.hasAttribute('selected')).toBe(false);
    const again = render(
      <select>
        <KnOption value="a" label="A" selected={false} />
      </select>,
    );
    again.rerender(
      <select>
        <KnOption value="a" label="A" selected />
      </select>,
    );
    again.rerender(
      <select>
        <KnOption value="a" label="A" selected={false} />
      </select>,
    );
    expect(again.container.querySelector('option')?.hasAttribute('selected')).toBe(false);
    const opt = render(
      <select>
        <KnOpt value="x" label="X" selected title="why" />
        <KnOpt value="y" label="Y" selected={false} />
      </select>,
    ).container;
    expect(opt.querySelector('option[value="x"]')?.getAttribute('title')).toBe('why');
    expect(opt.querySelector('option[value="y"]')?.hasAttribute('selected')).toBe(false);
  });
});

describe('the table', () => {
  test('an empty table says None', () => {
    expect(render(<KnTable columns={['a']} rows={[]} />).container.textContent).toBe('None');
  });

  test('rows of objects, labelled columns, the names cut to their last part, the rest said', () => {
    const rows = [
      { qn: 'shop.api.charge', fan_in: 3, top_nodes: ['a', 'b'], other_thing: null },
      { qn: 'shop.api.refund', fan_in: 1, top_nodes: [], other_thing: 'x' },
    ];
    const { container } = render(<KnTable columns={['qn', 'fan_in', 'top_nodes', 'other_thing']} rows={rows} max={1} qnColumn="qn" />);
    expect([...container.querySelectorAll('th')].map((th) => th.textContent)).toEqual(['symbol', 'called by', 'main symbols', 'other thing']);
    expect(container.querySelectorAll('tbody tr')).toHaveLength(1);
    expect(container.querySelector('td[title="shop.api.charge"]')).not.toBeNull();
    expect(container.querySelector('.kn-row-link')?.getAttribute('data-kn-row')).toBe('0');
    expect(container.textContent).toContain('1 more');
  });

  test('a click on a linked row hands over the row and its place; a table without links has no row link', () => {
    const onRow = vi.fn();
    const rows = [{ file: 'a.ts' }, { file: 'b.ts' }];
    const linked = render(<KnTable columns={['file']} rows={rows} fileColumn="file" onRow={onRow} />).container;
    fireEvent.click(at(linked.querySelectorAll('tbody tr'), 1));
    expect(onRow).toHaveBeenCalledWith(rows[1], 1);
    const noHandler = render(<KnTable columns={['file']} rows={rows} fileColumn="file" />).container;
    fireEvent.click(pick(noHandler, 'tbody tr'));
    const plain = render(<KnTable columns={['file']} rows={rows} onRow={onRow} />).container;
    expect(plain.querySelector('.kn-row-link')).toBeNull();
    fireEvent.click(pick(plain, 'tbody tr'));
    expect(onRow).toHaveBeenCalledTimes(1);
  });

  test('bars: the biggest value is full, a value that is not a number is zero, at most twelve rows', () => {
    const rows = Array.from({ length: 14 }, (_, i) => ({ name: `n${i}`, count: i === 1 ? 'many' : i * 10 }));
    const { container } = render(<KnBars rows={rows} labelKey="name" valueKey="count" />);
    expect(container.querySelectorAll('.kn-bar-row')).toHaveLength(12);
    const widths = [...container.querySelectorAll<HTMLElement>('.kn-bar-fill')].map((f) => f.style.width);
    expect(widths[0]).toBe('2%');
    expect(widths[1]).toBe('2%');
    expect(widths[11]).toBe('85%');
    expect(at(container.querySelectorAll('.kn-bar-value'), 1).textContent).toBe('0');
    expect(render(<KnBars rows={[]} labelKey="a" valueKey="b" />).container.querySelectorAll('.kn-bar-row')).toHaveLength(0);
    expect(render(<KnBars rows={[{ a: 'z', b: 0 }]} labelKey="a" valueKey="b" />).container.querySelector<HTMLElement>('.kn-bar-fill')?.style.width).toBe('2%');
  });
});

describe('the pieces the explore views share', () => {
  test('an error as the text written, and the kinds the Search view offers', () => {
    expect(knErrorText(null)).toBe('');
    expect(knErrorText(undefined)).toBe('');
    expect(knErrorText(new Error('x'))).toBe('Error: x');
    expect(knErrorText(404)).toBe('404');
    expect(KN_LABELS[0]).toBe('');
  });

  test('a symbol row: its name or its qualified name, its kind, its place with or without a line', () => {
    const full = render(<KnSymbolRow item={{ qn: 'a.b', name: 'b', label: 'Function', file: 'x.ts', start: 4, end: null }} id={2} extra={<i className="extra" />} />).container;
    expect(full.querySelector('.kn-result-name')?.textContent).toBe('b');
    expect(full.querySelector('.kn-label')?.textContent).toBe('Function');
    expect(full.querySelector('.kn-result-where')?.textContent).toBe('x.ts:4');
    expect(full.querySelector('.extra')).not.toBeNull();
    const onClick = vi.fn();
    const bare = render(<KnSymbolRow item={{ qn: 'a.c', name: '', label: '', file: 'y.ts', start: 0, end: null }} id="k" onClick={onClick} />).container;
    expect(bare.querySelector('.kn-result-name')?.textContent).toBe('a.c');
    expect(bare.querySelector('.kn-label')).toBeNull();
    expect(bare.querySelector('.kn-result-where')?.textContent).toBe('y.ts');
    fireEvent.click(pick(bare, 'button'));
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(render(<KnSymbolRow item={{ qn: 'a.d', name: 'd', label: '', file: '', start: 3, end: null }} id={0} />).container.querySelector('.kn-result-where')?.textContent).toBe('');
  });

  test('a full redraw counts, now or at the end of the event', () => {
    const { result } = renderHook(() => useFullRedraw());
    expect(result.current[0]).toBe(0);
    act(() => {
      result.current[1]();
    });
    expect(result.current[0]).toBe(1);
    act(() => {
      result.current[1](true);
    });
    expect(result.current[0]).toBe(2);
  });

  test('a repaint, whether the component is on the page, and the work done once after the first draw', () => {
    let draws = 0;
    const repaint = renderHook(() => {
      draws += 1;
      return useRepaint();
    });
    const before = draws;
    act(() => {
      repaint.result.current();
    });
    expect(draws).toBeGreaterThan(before);
    const alive = renderHook(() => useAlive());
    expect(alive.result.current.current).toBe(true);
    alive.unmount();
    expect(alive.result.current.current).toBe(false);
    const work = vi.fn();
    const once = renderHook(() => {
      useOnceAfterDraw(work);
    });
    once.rerender();
    expect(work).toHaveBeenCalledTimes(1);
  });

  test("the view's host and the fields in it", () => {
    const ref = createRef<HTMLDivElement>();
    expect(viewConnected(ref)).toBe(false);
    expect(knField(ref, 'q')).toBeNull();
    const { container } = render(
      <div ref={ref}>
        <input data-kn-field="q" defaultValue="x" />
      </div>,
    );
    expect(viewConnected(ref)).toBe(true);
    expect(knField(ref, 'q')?.value).toBe('x');
    expect(knField(ref, 'none')).toBeNull();
    container.remove();
    expect(viewConnected(ref)).toBe(false);
  });
});

describe('the Ask an agent button', () => {
  test('carries its kind, its title and its click', () => {
    const onClick = vi.fn();
    const explore = pick(render(<AskAgentButton kind="explore" onClick={onClick} />).container, 'button');
    const review = pick(render(<AskAgentButton kind="review" onClick={onClick} />).container, 'button');
    expect(explore.getAttribute('data-kn-ask')).toBe('explore');
    expect(explore.title).toMatch(/answers a question/);
    expect(review.title).toMatch(/reviews this change/);
    fireEvent.click(review);
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});

describe('the dialogs of the agents', () => {
  type Opened = { options: Parameters<typeof pageDeps.gitGraphOpenDialog>[0]; handle: { close: ReturnType<typeof vi.fn>; dialog: HTMLDivElement } };
  function captureDialogs(): Opened[] {
    const opened: Opened[] = [];
    vi.spyOn(pageDeps, 'gitGraphOpenDialog').mockImplementation((options) => {
      const dialog = document.createElement('div');
      dialog.replaceChildren(...new DOMParser().parseFromString(options.bodyHtml, 'text/html').body.childNodes);
      const handle = { close: vi.fn(), dialog };
      opened.push({ options, handle });
      return partly<FormDialogHandle>(handle);
    });
    return opened;
  }
  const field = (o: Opened, name: string) => {
    const found = pick(o.handle.dialog, `[data-kn-field="${name}"]`);
    if (found instanceof HTMLInputElement || found instanceof HTMLTextAreaElement || found instanceof HTMLSelectElement) return found;
    throw new Error(`${name} is not a field`);
  };
  const TARGET = { projectPath: '/work/proj', projectId: 'p1', trackId: null, projectName: 'Shop' };

  test("a question to the agent starts a session with CBM's prompt; no question is refused; an error of CBM stays in the dialog", async () => {
    const opened = captureDialogs();
    const launch = vi.spyOn(pageDeps, 'launchNewSession').mockImplementation(() => undefined);
    vi.spyOn(pageDeps, 'launchTargetFor').mockReturnValue(TARGET);
    vi.spyOn(pageDeps, 'resolveDefaultSessionOptions').mockImplementation(() => Promise.resolve({ model: 'm' }));
    h.answers.knowledgePrompt = () => ({ text: 'Explore the graph first' });
    knAskAgent(project(), '/work/api', 'explore');
    const o = at(opened, 0);
    expect(o.options.title).toBe('Ask an agent about the code');
    await expect(o.options.onSubmit?.()).rejects.toThrow('Write the question first');
    field(o, 'question').value = ' How does a request reach the database? ';
    field(o, 'cli').value = 'codex';
    await o.options.onSubmit?.();
    expect(h.calls.find((c) => c[0] === 'knowledgePrompt')?.[1]).toEqual(['p1', '/work/api', 'explore_codebase', { question: 'How does a request reach the database?' }]);
    expect(launch).toHaveBeenCalledWith(TARGET, { model: 'm', runtime: 'codex', initialPrompt: 'Explore the graph first' });
    expect(o.handle.close).toHaveBeenCalledTimes(1);
    h.answers.knowledgePrompt = () => ({ error: 'no graph' });
    await expect(o.options.onSubmit?.()).rejects.toThrow('no graph');
  });

  test('a review sends the change and the base branch, with the defaults the dialog starts from; with no agent chosen it is Claude', async () => {
    const opened = captureDialogs();
    const launch = vi.spyOn(pageDeps, 'launchNewSession').mockImplementation(() => undefined);
    vi.spyOn(pageDeps, 'launchTargetFor').mockReturnValue(TARGET);
    vi.spyOn(pageDeps, 'resolveDefaultSessionOptions').mockImplementation(() => Promise.resolve({}));
    h.answers.knowledgePrompt = () => ({ text: 'Review it' });
    knAskAgent(project(), '/work/api', 'review', { change: 'HEAD~2', base_branch: 'dev' });
    knAskAgent(project(), '/work/api', 'review');
    const withDefaults = at(opened, 0);
    const plain = at(opened, 1);
    expect(field(withDefaults, 'change').value).toBe('HEAD~2');
    expect(field(withDefaults, 'base').value).toBe('dev');
    expect(field(plain, 'change').value).toBe('the uncommitted changes');
    field(plain, 'cli').remove();
    await plain.options.onSubmit?.();
    expect(h.calls.find((c) => c[0] === 'knowledgePrompt')?.[1]).toEqual(['p1', '/work/api', 'review_change_impact', { change: 'the uncommitted changes', base_branch: '' }]);
    expect(launch).toHaveBeenCalledWith(TARGET, { runtime: 'claude', initialPrompt: 'Review it' });
  });

  test('the installer shows what it would change; Install runs it, tells what it printed on an error, and says when it is done', async () => {
    const opened = captureDialogs();
    h.answers.knowledgeInstallAgents = (arg) => (fieldsOf(arg).dryRun ? {} : { ok: true });
    const done = vi.fn();
    await knInstallAgents(done);
    const o = at(opened, 0);
    expect(o.handle.dialog.querySelector('.kn-install-preview')?.textContent).toBe('Nothing to change.');
    await o.options.onSubmit?.();
    expect(o.handle.close).toHaveBeenCalledTimes(1);
    expect(done).toHaveBeenCalledWith({ ok: true });
    h.answers.knowledgeInstallAgents = (arg) => (fieldsOf(arg).dryRun ? { output: 'plan' } : { error: 'denied', output: `${'x'.repeat(700)}END` });
    await knInstallAgents();
    const failing = at(opened, 1);
    await expect(failing.options.onSubmit?.()).rejects.toThrow(/^denied\n.*END$/s);
    h.answers.knowledgeInstallAgents = (arg) => (fieldsOf(arg).dryRun ? { output: 'plan' } : { error: 'denied' });
    await expect(failing.options.onSubmit?.()).rejects.toThrow(/^denied$/);
    await knInstallAgents();
    h.answers.knowledgeInstallAgents = () => ({ error: 'no installer', output: '' });
    const alert = vi.spyOn(Overlay, 'alertOnTarget').mockImplementation(() => undefined);
    await knInstallAgents();
    expect(alert).toHaveBeenCalledWith('no installer');
    expect(opened).toHaveLength(3);
  });
});
