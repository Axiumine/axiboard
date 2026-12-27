// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The viewer panel (viewer-panel.ts), files with a preview and no text: images, PDF, PowerPoint and HTML, how they
// are drawn, what the toolbar hides for them, and how they give way to a text file.
import { act, fireEvent } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

vi.mock('../../ui/overlay-target', () => ({ alertOnTarget: () => {} }));

import { must } from '../../../../testing/test-dom';
import { IMAGE, editorOf, installPanelWorld, makePanel, removePanelWorld } from './viewer-panel.scenarios';
import type { PanelWorld } from './viewer-panel.scenarios';
import { unchecked } from '../../../../testing/stand-in';

let world: PanelWorld;

const DECK = { previewType: 'pptx', previewUrl: 'axiboard-preview://abc123/pptx-preview.html', base64: 'AAEC' };
const frameOf = (container: Element): HTMLIFrameElement => must(container.querySelector('iframe'));

beforeEach(() => {
  localStorage.clear();
  world = installPanelWorld();
});

afterEach(() => {
  removePanelWorld();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe('an image', () => {
  test('is drawn from an object URL, with no editor and no text controls, and cannot be saved', async () => {
    const onSave = vi.fn();
    const panel = makePanel({ onSave });
    panel.open('Code', '/app.js', 'x');
    const old = editorOf(panel);
    panel.open('Image', '/pic.png', undefined, IMAGE);
    expect(old.destroyed).toBe(true);
    expect(panel.editorView).toBeNull();
    expect(panel.previewMode).toBe(true);
    const image = must(panel.previewEl.querySelector('img'));
    expect([image.alt, image.getAttribute('src'), panel.previewEl.className, panel.previewEl.style.display]).toEqual(['pic.png', 'blob:1', 'viewer-media-preview viewer-media-preview--image', 'flex']);
    expect(panel.editorEl.style.display).toBe('none');
    for (const button of [panel.toolbar.saveBtn, panel.toolbar.wrapBtn, panel.toolbar.findBtn, panel.toolbar.copyContentBtn, panel.toolbar.previewBtn]) expect(button?.style.display).toBe('none');
    await panel._save();
    expect(onSave).not.toHaveBeenCalled();
    expect(panel.openFind()).toBe(false);
    expect(world.api.watchFile).toHaveBeenLastCalledWith('/pic.png');
  });

  test('says it could not be displayed when the file is damaged, and releases its URL when the next file comes', () => {
    const panel = makePanel();
    panel.open('Image', '/pic.png', undefined, IMAGE);
    fireEvent.error(must(panel.previewEl.querySelector('img')));
    expect(panel.previewEl.querySelector('.viewer-preview-error')).not.toBeNull();
    panel.open('Text', '/a.txt', 'back to text');
    expect(world.revokedUrls).toEqual(['blob:1']);
    expect([panel.getContent(), panel.previewEl.children.length, panel.editorEl.style.display, panel.toolbar.saveBtn?.style.display]).toEqual(['back to text', 0, '', '']);
  });

  test('is read without a base64 text as an empty file, and replaced by the next image', () => {
    const panel = makePanel();
    panel.open('Image', '/a.png', undefined, { previewType: 'image', mimeType: 'image/png' });
    expect(world.objectUrls).toEqual(['blob:1']);
    panel.open('Image', '/b.png', undefined, IMAGE);
    expect(world.revokedUrls).toEqual(['blob:1']);
    panel.destroy();
    expect(world.revokedUrls).toEqual(['blob:1', 'blob:2']);
  });

  test('is read again from disk when it changes, and a read that comes after the file changed is ignored', async () => {
    const panel = makePanel();
    panel.open('Image', '/pic.png', undefined, IMAGE);
    world.api.readFileForPanel.mockResolvedValueOnce({ ...IMAGE, base64: 'AwQF' });
    await panel._reloadFromDisk();
    expect(must(panel.previewEl.querySelector('img')).getAttribute('src')).toBe('blob:2');
    expect(world.revokedUrls).toEqual(['blob:1']);
    let answer: (value: unknown) => void = () => {};
    world.api.readFileForPanel.mockReturnValueOnce(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    const pending = panel._reloadFromDisk();
    panel.open('Text', '/a.txt', 'keep this');
    answer({ ...IMAGE });
    await pending;
    expect(panel.getContent()).toBe('keep this');
    world.api.readFileForPanel.mockResolvedValueOnce({ ok: false });
    await panel._reloadFromDisk();
    expect(panel.getContent()).toBe('keep this');
  });
});

describe('a PDF', () => {
  test('is a frame on the object URL, with no sandbox', () => {
    const panel = makePanel();
    panel.open('Doc', '/doc.pdf', undefined, { previewType: 'pdf', mimeType: 'application/pdf', base64: 'AAEC' });
    const frame = frameOf(panel.previewEl);
    expect([frame.title, frame.getAttribute('src'), frame.hasAttribute('sandbox'), panel.previewEl.className, panel.previewEl.style.display]).toEqual(['PDF preview: doc.pdf', 'blob:1', false, 'viewer-media-preview', 'block']);
  });
});

describe('a PowerPoint file', () => {
  test('is an isolated frame that gets its bytes once it loaded, and the page theme', () => {
    const framed = vi.fn();
    Object.assign(window, { AppTheme: { frame: framed, current: () => null } });
    const panel = makePanel();
    panel.open('Deck', '/slides.pptx', undefined, DECK);
    const frame = frameOf(panel.previewEl);
    expect([frame.title, frame.getAttribute('src'), frame.getAttribute('sandbox')]).toEqual(['PowerPoint preview: slides.pptx', DECK.previewUrl, 'allow-scripts']);
    expect(world.objectUrls).toEqual([]);
    const messages: unknown[][] = [];
    Object.defineProperty(frame, 'contentWindow', { value: { postMessage: (...args: unknown[]) => messages.push(args) }, configurable: true });
    act(() => {
      frame.dispatchEvent(new Event('load'));
    });
    const [message, origin, transfer] = unchecked<[{ type: string; buffer: ArrayBuffer }, string, ArrayBuffer[]]>(messages[0]);
    expect([message.type, [...new Uint8Array(message.buffer)], origin, transfer[0] === message.buffer]).toEqual(['axiboard-pptx', [0, 1, 2], '*', true]);
    expect(framed).toHaveBeenCalledWith(frame, 'pptx-preview.css');
    delete (window as { AppTheme?: unknown }).AppTheme;
  });

  test('sends nothing to a frame that went, and works in a page without a theme', () => {
    const panel = makePanel();
    panel.open('Deck', '/slides.pptx', undefined, DECK);
    const frame = frameOf(panel.previewEl);
    const post = vi.fn();
    Object.defineProperty(frame, 'contentWindow', { value: { postMessage: post }, configurable: true });
    panel.open('Text', '/a.txt', 'x');
    act(() => {
      frame.dispatchEvent(new Event('load'));
    });
    expect(post).not.toHaveBeenCalled();
    panel.open('Deck', '/slides.pptx', undefined, DECK);
    const second = frameOf(panel.previewEl);
    Object.defineProperty(second, 'contentWindow', { value: null, configurable: true });
    act(() => {
      second.dispatchEvent(new Event('load'));
    });
    const third = makePanel();
    third.open('Deck', '/slides.pptx', undefined, DECK);
    const loaded = frameOf(third.previewEl);
    Object.defineProperty(loaded, 'contentWindow', { value: { postMessage: () => {} }, configurable: true });
    act(() => {
      loaded.dispatchEvent(new Event('load'));
    });
    expect(third._presentationBytes).toBeNull();
  });

  test('is replaced by a new frame when it changes on disk', async () => {
    const panel = makePanel();
    panel.open('Deck', '/slides.pptx', undefined, DECK);
    const first = frameOf(panel.previewEl);
    world.api.readFileForPanel.mockResolvedValueOnce({ ...DECK, ok: true });
    await panel._reloadFromDisk();
    expect(frameOf(panel.previewEl)).not.toBe(first);
  });
});

describe('an HTML file', () => {
  test('is drawn in an isolated frame whose page may only reach its own assets', () => {
    const panel = makePanel();
    panel.open('Page', '/site/index.html', '<h1>Hello</h1><script>1</script>', { previewUrl: 'axiboard-preview://a1b2/index.html' });
    expect(panel.previewMode).toBe(true);
    const frame = frameOf(panel.previewEl);
    const doc = must(frame.getAttribute('srcdoc'));
    expect(doc.startsWith('<!DOCTYPE html>\n<html><head>')).toBe(true);
    expect(doc).toContain('<h1>Hello</h1>');
    expect(doc).toContain("script-src 'unsafe-inline' axiboard-preview://a1b2/ https: http:");
    expect(doc).toContain("connect-src axiboard-preview://a1b2/; base-uri axiboard-preview://a1b2/; form-action 'none'");
    expect(doc).toContain('<base href="axiboard-preview://a1b2/index.html">');
    expect([frame.title, frame.getAttribute('sandbox'), frame.referrerPolicy]).toEqual(['HTML preview: index.html', 'allow-scripts', 'no-referrer']);
  });

  test('has no assets to reach when it has no address, and then cannot connect anywhere', () => {
    const panel = makePanel();
    panel.open('Page', '/index.html', '<p>x</p>');
    const doc = must(frameOf(panel.previewEl).getAttribute('srcdoc'));
    expect(doc).toContain("connect-src 'none'; base-uri 'none'");
    expect(doc).not.toContain('<base');
    const named = makePanel();
    named.open('Page', '/index.htm', '<p>x</p>', { previewType: 'html', previewUrl: 'https://example.com/' });
    expect(must(frameOf(named.previewEl).getAttribute('srcdoc'))).not.toContain('<base');
  });

  test('goes back to the text with the Preview button, which it labels as the HTML preview', () => {
    const panel = makePanel();
    panel.open('Page', '/index.html', '<p>x</p>');
    must(panel.toolbar.previewBtn).click();
    expect([panel.previewMode, panel.previewEl.children.length, panel.editorEl.style.display]).toEqual([false, 0, '']);
    expect(panel.toolbar.previewBtn?.title).toBe('Preview HTML');
  });
});
