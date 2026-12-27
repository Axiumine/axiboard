// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph's live roots (root.tsx): drawing into an element, redrawing what others changed, the topics parts
// redraw on, the overlays at the end of the body and the hosts the tab shows and places.
// Run: npx vitest run src/renderer/views/git-graph/root.coverage.test.tsx
import { act, render } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { ReactElement } from 'react';
import { mountIsland } from '../../app/mount';
import { gitGraphDraw, gitGraphDrawCount, gitGraphDrawInBody, gitGraphHoldHost, gitGraphHostStyle, gitGraphHostStyleOf, gitGraphNotify, gitGraphUndraw, gitGraphUndrawInBody, useGgDraw, useGitGraphTopic } from './root';
import { first } from '../../../../testing/must';
import { callLoosely } from '../../../../testing/git-graph/kit';
import { stateWith } from '../../../../testing/git-graph/state-with';

afterEach(() => {
  document.body.replaceChildren();
});

const host = (): HTMLElement => document.body.appendChild(document.createElement('div'));
const p = (text: string): ReactElement => <p>{text}</p>;

test('what is not an element is left as it is, by a draw and by taking the root away', () => {
  for (const nothing of [null, undefined, document.createTextNode('text')]) {
    expect(() => {
      callLoosely(gitGraphDraw, nothing, p('x'));
    }).not.toThrow();
    expect(() => {
      callLoosely(gitGraphUndraw, nothing);
    }).not.toThrow();
  }
  expect(gitGraphDrawCount(null)).toBe(0);
  expect(gitGraphDrawCount(undefined)).toBe(0);
  expect(gitGraphDrawCount(host())).toBe(0);
});

test('a draw is the whole content of the element and is counted; null empties it', () => {
  const el = host();
  gitGraphDraw(el, p('one'));
  expect(el.innerHTML).toBe('<p>one</p>');
  gitGraphDraw(el, p('two'));
  expect(el.innerHTML).toBe('<p>two</p>');
  expect(gitGraphDrawCount(el)).toBe(2);
  gitGraphDraw(el, null);
  expect(el.innerHTML).toBe('');
});

test('a draw that keeps its elements keeps the node, a draw that does not makes a new one', () => {
  const el = host();
  gitGraphDraw(el, p('one'), { keep: true });
  const first = el.firstChild;
  gitGraphDraw(el, p('two'), { keep: true });
  expect(el.firstChild).toBe(first);
  gitGraphDraw(el, p('three'));
  expect(el.firstChild).not.toBe(first);
});

test('an element drawn as a part of the tab hands its handlers the project, the state and the body, and the number of the draw', () => {
  const el = host();
  const seen: unknown[] = [];
  function Probe(): ReactElement {
    seen.push(useGgDraw());
    return <i />;
  }
  const ctx = { project: { id: 'p' }, state: stateWith(), body: el };
  gitGraphDraw(el, <Probe />, { ctx });
  gitGraphDraw(el, <Probe />, { ctx, keep: true });
  expect(seen[0]).toMatchObject({ project: { id: 'p' }, body: el, draw: 1 });
  expect(seen.at(-1)).toMatchObject({ draw: 2 });
  const outside = render(<Probe />);
  expect(seen.at(-1)).toBeNull();
  outside.unmount();
});

test('what was added to the element after a draw goes at the next one', () => {
  const el = host();
  gitGraphDraw(el, p('one'), { keep: true });
  el.appendChild(document.createElement('span'));
  gitGraphDraw(el, p('two'), { keep: true });
  expect(el.innerHTML).toBe('<p>two</p>');
});

test('what replaced the content of the element is drawn over, and the root lets go of its own nodes', () => {
  const el = host();
  gitGraphDraw(el, p('one'), { keep: true });
  el.innerHTML = '<em>foreign</em>';
  gitGraphDraw(el, p('two'), { keep: true });
  expect(el.innerHTML).toBe('<p>two</p>');
  el.innerHTML = '<em>again</em>';
  gitGraphUndraw(el);
  expect(el.innerHTML).toBe('');
});

test('an element that holds a root of another kind is drawn over without a record of the nodes drawn', () => {
  const el = host();
  mountIsland(el, <b>mounted elsewhere</b>, { sync: true });
  gitGraphDraw(el, p('over'));
  expect(el.innerHTML).toBe('<p>over</p>');
});

test('a draw lets go of the roots inside the element and of the roots of tabs that left the page', () => {
  const outer = host();
  const inner = document.createElement('div');
  const gone = host();
  gitGraphDraw(gone, p('tab'));
  gone.remove();
  gitGraphDraw(outer, <div id="slot" />);
  const slot = first(outer, '#slot');
  gitGraphDraw(slot, p('inside'));
  gitGraphDraw(outer, p('next'));
  expect(outer.innerHTML).toBe('<p>next</p>');
  expect(gone.innerHTML).toBe('');
  expect(inner.innerHTML).toBe('');
});

test('a part listens to a topic of its owner and redraws when it is told, once per change', () => {
  const owner = {};
  let draws = 0;
  function Reader(): ReactElement {
    draws += 1;
    return <span>{useGitGraphTopic(owner, 'count')}</span>;
  }
  const view = render(<Reader />);
  expect(view.container.textContent).toBe('0');
  act(() => {
    gitGraphNotify(owner, 'count');
  });
  expect(view.container.textContent).toBe('1');
  expect(draws).toBeGreaterThan(1);
  view.unmount();
  expect(() => {
    gitGraphNotify(owner, 'count');
  }).not.toThrow();
  expect(() => {
    gitGraphNotify({}, 'nobody');
  }).not.toThrow();
});

test('an overlay is drawn at the end of the body, a dialog brings the window forward, and it goes with its root', () => {
  const plain = gitGraphDrawInBody(<div id="plain" />);
  expect(document.body.lastElementChild).toBe(plain);
  const dialog = gitGraphDrawInBody(<div id="dialog" className="x-overlay" />, document, { dialog: true });
  expect(document.body.lastElementChild).toBe(dialog);
  gitGraphUndrawInBody(dialog);
  gitGraphUndrawInBody(plain);
  expect(document.body.children).toHaveLength(0);
});

test('taking out an overlay that is not there, was never drawn, or was taken out already does nothing more', () => {
  expect(() => {
    gitGraphUndrawInBody(null);
  }).not.toThrow();
  expect(() => {
    gitGraphUndrawInBody(undefined);
  }).not.toThrow();
  const stray = document.body.appendChild(document.createElement('div'));
  gitGraphUndrawInBody(stray);
  expect(stray.isConnected).toBe(false);
  const moved = gitGraphDrawInBody(<div id="moved" />);
  const elsewhere = host();
  elsewhere.appendChild(moved);
  expect(() => {
    gitGraphUndrawInBody(moved);
  }).not.toThrow();
  expect(moved.isConnected).toBe(true);
});

test('a host the tab did not draw gets its style written, and none at all is left alone', () => {
  expect(() => {
    gitGraphHostStyle(null, { display: 'block' });
  }).not.toThrow();
  const el = host();
  gitGraphHostStyle(el, { display: 'block', top: '4px' });
  expect(el.style.display).toBe('block');
  expect(el.style.top).toBe('4px');
  expect(gitGraphHostStyleOf(el, 1)).toBeNull();
});

test("a host the tab drew keeps its style in the tab's state, starts hidden again at a new draw, and tells its parts", () => {
  const body = host();
  const el = host();
  gitGraphHoldHost(el, body);
  gitGraphDraw(body, p('tab'));
  const draw = gitGraphDrawCount(body);
  const heard = vi.fn();
  function Part(): ReactElement {
    heard(useGitGraphTopic(el, 'host'));
    return <i />;
  }
  const view = render(<Part />);
  act(() => {
    gitGraphHostStyle(el, { top: '3px' });
  });
  expect(gitGraphHostStyleOf(el, draw)).toEqual({ display: 'none', top: '3px' });
  act(() => {
    gitGraphHostStyle(el, { display: 'block' });
  });
  expect(gitGraphHostStyleOf(el, draw)).toEqual({ display: 'block', top: '3px' });
  expect(el.style.display).toBe('');
  gitGraphDraw(body, p('tab again'));
  expect(gitGraphHostStyleOf(el, gitGraphDrawCount(body))).toBeNull();
  act(() => {
    gitGraphHostStyle(el, { top: '9px' });
  });
  expect(gitGraphHostStyleOf(el, gitGraphDrawCount(body))).toEqual({ display: 'none', top: '9px' });
  expect(gitGraphHostStyleOf(null, 1)).toBeNull();
  expect(heard).toHaveBeenCalled();
  view.unmount();
});
