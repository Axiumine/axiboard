// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The markup of a viewer panel (ViewerPanelView.tsx): the bars above the editor, the slots, and each kind of
// preview, drawn from the panel's state.
import { act, cleanup, fireEvent } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { mountIsland } from '../../app/mount';
import { must, nth } from '../../../../testing/test-dom';
import { ViewerPanelView, initialViewerPanelUi } from './ViewerPanelView';
import type { ViewerPanelHooks, ViewerPanelUi } from './ViewerPanelView';
import { unchecked } from '../../../../testing/stand-in';

function makeHooks(): ViewerPanelHooks & { kept: Record<string, HTMLElement | null>; clicks: string[] } {
  const kept: Record<string, HTMLElement | null> = {};
  const clicks: string[] = [];
  const keep =
    (name: string) =>
    (element: HTMLElement | null): void => {
      kept[name] = element;
    };
  return {
    kept,
    clicks,
    editor: keep('editor'),
    compare: keep('compare'),
    findAnchor: keep('findAnchor'),
    preview: keep('preview'),
    notice: keep('notice'),
    conflict: keep('conflict'),
    onPreviewClick: (event) => {
      clicks.push(`preview:${unchecked<HTMLElement>(event.target).tagName}`);
    },
    onConflictClick: (event) => {
      clicks.push(`conflict:${unchecked<HTMLElement>(event.target).dataset.act}`);
    },
  };
}

/** The view in a root of its own, as the panel mounts it (StrictMode: effects run twice). */
function draw(ui: Partial<ViewerPanelUi>, hooks = makeHooks()): { host: HTMLElement; hooks: ReturnType<typeof makeHooks> } {
  const host = document.createElement('div');
  document.body.append(host);
  mountIsland(host, <ViewerPanelView ui={{ ...initialViewerPanelUi(), ...ui }} hooks={hooks} />, { sync: true });
  return { host, hooks };
}

afterEach(() => {
  cleanup();
  document.body.replaceChildren();
});

describe('the panel markup', () => {
  test('starts with the editor slot, the find anchor and a hidden Markdown preview, and keeps the elements it is asked to', () => {
    const { host, hooks } = draw({});
    expect([...host.children].map((child) => child.className)).toEqual(['viewer-panel-editor', 'viewer-find-anchor', 'markdown-preview']);
    expect(hooks.kept.editor).toBe(host.children[0]);
    expect(hooks.kept.preview).toBe(host.children[2]);
    expect(hooks.kept.findAnchor).toBe(host.children[1]);
    expect(unchecked<HTMLElement>(host.children[2]).style.display).toBe('none');
    expect(nth(host.children, 2).getAttribute('tabindex')).toBe('-1');
    expect(unchecked<HTMLElement>(host.children[0]).style.display).toBe('');
  });

  test('hides the editor, and has the compare slot after it while comparing', () => {
    const { host, hooks } = draw({ editorHidden: true, compareHost: true });
    expect(unchecked<HTMLElement>(host.children[0]).style.display).toBe('none');
    expect(nth(host.children, 1).className).toBe('viewer-panel-editor viewer-compare');
    expect(hooks.kept.compare).toBe(host.children[1]);
  });

  test('puts the bars above the editor in the order given, the notice with its text', () => {
    const { host, hooks } = draw({ bars: ['conflict', 'notice'], noticeText: 'Gone from disk', noticeHidden: true });
    expect([...host.children].slice(0, 2).map((child) => child.className)).toEqual(['viewer-conflict-bar', 'viewer-conflict-bar viewer-notice-bar']);
    const notice = must(hooks.kept.notice);
    expect([notice.textContent, notice.hidden, notice.getAttribute('role')]).toEqual(['Gone from disk', true, 'alert']);
    expect(must(hooks.kept.conflict).hidden).toBe(false);
  });

  test('the conflict bar offers Reload, Keep Mine and Compare, and says what it compares', () => {
    const { host, hooks } = draw({ bars: ['conflict'], conflictHidden: true });
    const bar = must(hooks.kept.conflict);
    expect(bar.hidden).toBe(true);
    expect(bar.querySelector('.viewer-conflict-text')?.textContent).toBe('This file changed on disk, and you have unsaved changes.');
    expect([...bar.querySelectorAll('button')].map((button) => button.textContent)).toEqual(['Reload', 'Keep Mine', 'Compare']);
    for (const button of bar.querySelectorAll('button')) fireEvent.click(button);
    expect(hooks.clicks).toEqual(['conflict:reload', 'conflict:keep', 'conflict:compare']);
    cleanup();
    host.remove();
    const compared = draw({ bars: ['conflict'], comparing: true });
    const text = must(compared.hooks.kept.conflict);
    expect(text.querySelector('.viewer-conflict-text')?.textContent).toBe('Red is the file on disk, green your unsaved changes.');
    expect(text.querySelector('[data-act="compare"]')?.textContent).toBe('Back to Editor');
  });
});

describe('the preview', () => {
  test('shows the Markdown html the panel gives it, and tells the panel of a click', () => {
    const { host, hooks } = draw({ previewDisplay: 'block', preview: { kind: 'markdown', html: '<h1>Title</h1><a href="#x">go</a>' } });
    const preview = must(hooks.kept.preview);
    expect(preview.innerHTML).toBe('<h1>Title</h1><a href="#x">go</a>');
    expect(preview.style.display).toBe('block');
    fireEvent.click(must(host.querySelector('a')));
    expect(hooks.clicks).toEqual(['preview:A']);
  });

  test('draws an image, and says it could not be shown when the file is damaged', () => {
    const { host } = draw({ previewClass: 'viewer-media-preview', previewDisplay: 'flex', preview: { kind: 'image', key: 1, alt: 'pic.png', src: 'blob:1' } });
    const image = must(host.querySelector('img'));
    expect([image.alt, image.getAttribute('src')]).toEqual(['pic.png', 'blob:1']);
    fireEvent.error(image);
    expect(host.querySelector('img')).toBeNull();
    expect(host.querySelector('.viewer-preview-error')?.textContent).toMatch(/could not be displayed/);
  });

  test('draws a frame at its address, isolated or not, and tells the panel when it loaded', () => {
    const onLoad = vi.fn();
    const { host } = draw({ previewDisplay: 'block', preview: { kind: 'frame', key: 1, title: 'PDF preview: a.pdf', src: 'blob:pdf', isolated: false, onLoad } });
    const frame = must(host.querySelector('iframe'));
    expect([frame.title, frame.getAttribute('src'), frame.hasAttribute('sandbox'), frame.referrerPolicy]).toEqual(['PDF preview: a.pdf', 'blob:pdf', false, undefined]);
    act(() => {
      frame.dispatchEvent(new Event('load'));
    });
    expect(onLoad).toHaveBeenCalledWith(frame);
    onLoad.mockClear();
    act(() => {
      frame.dispatchEvent(new Event('load'));
    });
    expect(onLoad).not.toHaveBeenCalled();
  });

  test('draws an isolated frame from a text, with a sandbox that runs scripts and no referrer', () => {
    const { host } = draw({ preview: { kind: 'frame', key: 2, title: 'HTML preview: a.html', srcDoc: '<p>hi</p>', isolated: true } });
    const frame = must(host.querySelector('iframe'));
    expect([frame.getAttribute('sandbox'), frame.referrerPolicy, frame.getAttribute('srcdoc')]).toEqual(['allow-scripts', 'no-referrer', '<p>hi</p>']);
    act(() => {
      frame.dispatchEvent(new Event('load'));
    });
  });

  test('draws a frame that has neither an address nor a text as an empty one', () => {
    const { host } = draw({ preview: { kind: 'frame', key: 3, title: 'Blank', isolated: false } });
    const frame = must(host.querySelector('iframe'));
    expect([frame.hasAttribute('src'), frame.hasAttribute('srcdoc')]).toEqual([false, false]);
  });

  test('draws the JSON tree, and a JSON error with the way to the editor', () => {
    const state = { open: new Set(['']) };
    const { host } = draw({ previewClass: 'json-reader', preview: { kind: 'json', key: 4, tree: { type: 'array', items: [{ type: 'null' }] }, state, firstRender: true } });
    expect(host.querySelectorAll('.json-reader-node')).toHaveLength(1);
    cleanup();
    host.remove();
    const jump = vi.fn();
    const failed = draw({ previewClass: 'json-reader', preview: { kind: 'json-error', key: 5, message: 'Not valid', onJump: jump } });
    expect(failed.host.querySelector('.json-reader-error div')?.textContent).toBe('Not valid');
    fireEvent.click(must(failed.host.querySelector('.json-reader-jump')));
    expect(jump).toHaveBeenCalledTimes(1);
  });

  test('draws nothing for no preview', () => {
    const { hooks } = draw({ preview: null });
    expect(must(hooks.kept.preview).childNodes).toHaveLength(0);
  });
});
