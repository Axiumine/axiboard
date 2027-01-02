// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The previews on screen: Markdown with its links, a JSON tree, an HTML page, a PDF and a presentation.
import { getTreeSitterClient } from '@opentui/core';
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import type { ReactNode } from 'react';
import type { ViewDefinition, ViewTarget } from '../../../src/ui/contract';
import { useStore } from '../../../src/ui/store';
import { EditorTabsView } from '../../../src/views/files/editor-tabs-view';
import { EditorView } from '../../../src/views/files/editor-view';
import { createFakeLink, type FakeLink } from '../../support/fake-link';
import { deck, helloPdf, pdfObject, pdfOf, plainDeck, zip } from '../../support/documents';
import { png } from '../../support/png';
import { createHosts, renderInShell, type Hosts, type Rendered } from '../../support/render-view';
import { V1, V2 } from '../fixtures';
import { answer, notice, pause, titleOfDialog } from '../screen';
import { renderView } from '../support/screens';

after(() => getTreeSitterClient().destroy());

const view: ViewDefinition = { id: 'files.editor', title: 'Editor', scope: 'project', component: EditorView };
const at = (path: string, more: Record<string, string> = {}): ViewTarget => ({ projectId: 'p1', folder: '/w', focusOn: { path, ...more } });
const text = (content: string, version = V1) => ({ ok: true, previewType: 'text', content, version });
const SIZE = { width: 100, height: 80 };

const engine = (content: string, computer: Record<string, unknown> = {}): FakeLink => createFakeLink({ 'read-project-file': text(content) }, { computer: { 'watch-file': { ok: true }, 'unwatch-file': { ok: true }, ...computer } });

const open = (link: FakeLink, target: ViewTarget): Promise<Rendered> => renderView(view, target, link, SIZE);

const run = (screen: Rendered, id: string): Promise<void> =>
  screen.run(() =>
    screen.hosts.stores.commands.offered
      .get()
      .flat()
      .find((one) => one.id === id)
      ?.run(),
  );

const DOCUMENT = [
  '# Top',
  '',
  '[below](#the-end) [web](https://example.test/x) [other](other.md#a) [gone](gone.md) [dir](sub) [out](/elsewhere) [bad](#nowhere) [ext](/z/n.md) [boom](boom.md) [](#top)',
  '',
  '![](https://example.test/q.png)',
  '',
  '![bin](bin.png)',
  '',
  '![local](pic.png)',
  '',
  '![remote](https://example.test/p.png)',
  '',
  '![nothing](missing.png)',
  '',
  '## The end',
].join('\n');

const FOUND: Readonly<Record<string, unknown>> = {
  'other.md': { filePath: '/w/other.md', line: 3, column: 1 },
  sub: { filePath: '/w/sub', directory: true },
  '/elsewhere': { filePath: '/x', directory: true },
  'pic.png': { filePath: '/w/pic.png' },
  'bin.png': { filePath: '/w/bin.png' },
  '/z/n.md': { filePath: '/z/n.md' },
};

const markdownEngine = (): FakeLink =>
  engine(DOCUMENT, {
    'resolve-document-link': (href: string) => {
      if (href === 'boom.md') throw new Error('no answer');
      return FOUND[href] ?? null;
    },
    'read-file-for-panel': (path: string) => (path === '/w/bin.png' ? { ok: false, code: 'PREVIEW_UNAVAILABLE' } : { ok: true, previewType: 'image', base64: png(4, 4) }),
  });

async function follow(screen: Rendered, index: number): Promise<void> {
  await screen.press('l');
  assert.equal(titleOfDialog(screen), 'Links');
  await answer(screen, String(index));
}

test('Markdown opens as its preview, with its pictures, and its links are followed', async () => {
  const screen = await open(markdownEngine(), at('a.md'));
  const frame = await screen.frame();
  assert.match(frame, /Top/);
  assert.doesNotMatch(frame, /# Top/);
  assert.match(frame, /Picture: https:\/\/example\.test\/q\.png \(not loaded\)[\s\S]*There is no picture at bin\.png/);
  assert.match(frame, /local · PNG picture[\s\S]*Picture: remote \(not loaded\)/);
  assert.match(frame, /There is no picture at missing\.png/);
  await follow(screen, 0);
  await follow(screen, 1);
  assert.match(notice(screen) ?? '', /https:\/\/example\.test\/x\nSent to the clipboard/);
  await follow(screen, 2);
  assert.deepEqual(screen.place(), { viewId: 'files.editor', target: at('other.md', { line: '3', column: '1', anchor: 'a' }) });
  await follow(screen, 3);
  assert.equal(notice(screen), 'There is no file at gone.md.');
  await follow(screen, 4);
  assert.deepEqual(screen.place(), { viewId: 'files.tree', target: { projectId: 'p1', folder: '/w', focusOn: { path: 'sub' } } });
  await follow(screen, 5);
  assert.equal(notice(screen), '/x is a folder.');
  await follow(screen, 6);
  assert.equal(notice(screen), 'There is no section "nowhere" here.');
  await follow(screen, 7);
  assert.deepEqual(screen.place(), { viewId: 'files.listed-editor', target: { focusOn: { filePath: '/z/n.md', panel: '1' } } });
  await follow(screen, 8);
  assert.equal(notice(screen), 'no answer');
  await screen.press('l');
  await answer(screen, null);
  await screen.destroy();
});

test('ctrl+t and the palette switch to the source, which is remembered, and a find goes to it', async () => {
  const link = engine('# Top\n');
  const hosts: Hosts = createHosts(link, view.id, at('a.md'));
  const show = (): Promise<Rendered> => renderInShell(<EditorView target={at('a.md')} focused />, hosts, SIZE);
  const screen = await show();
  await screen.press('ctrl+t');
  assert.match(await screen.frame(), /# Top/);
  await screen.destroy();
  const again = await show();
  assert.match(await again.frame(), /# Top/);
  await run(again, 'file-preview');
  assert.doesNotMatch(await again.frame(), /# Top/);
  await again.press('ctrl+f');
  assert.match(await again.frame(), /# Top/);
  await again.press('escape', 'ctrl+t', 'escape');
  await again.destroy();
});

test('a file with an anchor opens at it, and one at a line or new opens as its source', async () => {
  const anchored = await open(engine(`[a](#end)\n${'x\n\n'.repeat(60)}## End`), at('a.md', { anchor: 'end' }));
  assert.match(await anchored.frame(), /End/);
  await anchored.destroy();
  const lined = await open(engine('# Top\ntwo'), at('a.md', { line: '2' }));
  assert.match(await lined.frame(), /# Top/);
  await lined.destroy();
  const fresh = await open(createFakeLink({ 'read-project-file': { ok: false, code: 'ENOENT' } }), at('new.md', { create: '1' }));
  await fresh.type('# New');
  assert.match(await fresh.frame(), /# New/);
  await fresh.destroy();
});

test('a preview follows what is written to the file', async () => {
  const link = engine('# One\n');
  const screen = await open(link, at('a.md'));
  link.answer('read-project-file', text('# Two\n', V2));
  await screen.run(() => link.emit('file-changed', '/w/a.md'));
  assert.match(await screen.frame(), /Two/);
  await screen.destroy();
});

/** The tabbed editor as the shell draws it: with the target of the place on top. */
function Tabbed({ hosts }: Readonly<{ hosts: Hosts }>): ReactNode {
  const { top } = useStore(hosts.navigation.places);
  return <EditorTabsView target={top.target} focused />;
}

test('the tabs share one target: a section or a line asked is of the file it names', async () => {
  const link = createFakeLink({ 'read-project-file': (_root: string, path: string) => text(`# Head ${path}\n\nbody\n`) }, { computer: { 'watch-file': { ok: true }, 'unwatch-file': { ok: true }, 'get-file-change-base': { base: null } } });
  const hosts = createHosts(link, view.id, at('a.md'));
  const screen = await renderInShell(<Tabbed hosts={hosts} />, hosts, SIZE);
  await screen.settle();
  const goTo = (next: ViewTarget): Promise<void> => screen.run(() => hosts.navigation.navigation.open(view.id, next));
  assert.doesNotMatch(await screen.frame(), /# Head/);
  await goTo(at('b.md', { anchor: 'head-bmd' }));
  assert.equal(notice(screen), undefined);
  // One open already, asked at a line, shows its source.
  await goTo(at('a.md', { line: '3' }));
  assert.match(await screen.frame(), /# Head a\.md/);
  await screen.destroy();
});

test('a file outside the projects has its preview too', async () => {
  const link = createFakeLink({}, { computer: { 'read-file-for-panel': text('# Far\n'), 'watch-file': { ok: true }, 'unwatch-file': { ok: true } } });
  const screen = await open(link, { focusOn: { filePath: '/n/a.md', panel: '1' } });
  assert.doesNotMatch(await screen.frame(), /# Far/);
  await screen.destroy();
});

const big = JSON.stringify({ a: 1, list: Array.from({ length: 600 }, () => 0) }).replace('{', '{"a":0,');

test('JSON opens as a tree that folds and pages, with repeated keys said', async () => {
  const screen = await open(engine(big), at('a.json'));
  assert.match(await screen.frame(), /"a": 0[\s\S]*duplicate key[\s\S]*"list": \[/);
  // Left on a value goes to the top, and once more closes it; again changes nothing.
  await screen.press('down', 'left', 'left');
  assert.match(await screen.frame(), /\{…\}/);
  await screen.press('left', 'right');
  assert.match(await screen.frame(), /"a": 0/);
  await screen.press('end', 'right', 'end');
  assert.match(await screen.frame(), /Show 100 more \(100 left\)/);
  await screen.press('return', 'end');
  assert.match(await screen.frame(), /599: 0/);
  await screen.press('left', 'left', 'return', 'return', 'right', 'up', 'right');
  await screen.press('/');
  await screen.type('list');
  await screen.press('escape');
  assert.match(await screen.frame(), /"list"/);
  await screen.press('escape');
  // To the text and back, which is remembered.
  await screen.press('ctrl+t');
  assert.match(await screen.frame(), /"a":0/);
  await screen.press('ctrl+t');
  assert.match(await screen.frame(), /duplicate key/);
  await screen.destroy();
});

test('a broken JSON says where, and Enter goes there in the source', async () => {
  const screen = await open(engine('{"a":}'), at('a.jsonc'));
  assert.match(await screen.frame(), /This file is not valid JSON: Expected a value \(line 1, column 6\)\./);
  await screen.press('return');
  await screen.type('7');
  assert.match(await screen.frame(), /\{"a":7\}/);
  await screen.destroy();
});

test('an HTML page opens as its preview', async () => {
  const screen = await open(engine('<h1>Hi</h1><p>there</p>'), at('a.html'));
  const frame = await screen.frame();
  assert.match(frame, /Hi[\s\S]*there/);
  assert.doesNotMatch(frame, /<h1>/);
  await screen.press('ctrl+t');
  assert.match(await screen.frame(), /<h1>Hi/);
  await screen.press('ctrl+t');
  assert.doesNotMatch(await screen.frame(), /<h1>/);
  await screen.destroy();
});

const documentOf = (previewType: string, bytes: Buffer): FakeLink => createFakeLink({ 'read-project-file': { ok: true, previewType, base64: bytes.toString('base64') } }, { computer: { 'watch-file': { ok: true }, 'unwatch-file': { ok: true } } });

/** A document is read after a frame that says so. */
async function openRead(link: FakeLink, target: ViewTarget): Promise<Rendered> {
  const screen = await open(link, target);
  await pause(screen, 20);
  return screen;
}

test('a PDF shows its text page by page', async () => {
  const screen = await openRead(documentOf('pdf', helloPdf()), at('a.pdf'));
  assert.match(await screen.frame(), /Path: \/w\/a\.pdf[\s\S]*Page 1 of 2[\s\S]*Hello/);
  await screen.press('right', 'right');
  assert.match(await screen.frame(), /Page 2 of 2[\s\S]*This page has no text/);
  await screen.press('left', 'p');
  await answer(screen, '2');
  assert.match(await screen.frame(), /Page 2 of 2/);
  await screen.press('p');
  await answer(screen, 'x');
  await screen.press('p');
  await answer(screen, null);
  assert.match(await screen.frame(), /Page 2 of 2/);
  await screen.destroy();
});

test('a document that cannot be read says what it is and why', async () => {
  const screen = await openRead(documentOf('pdf', Buffer.from('GIF89a')), at('a.pdf'));
  assert.match(await screen.frame(), /This is not a PDF file\.[\s\S]*Name: a\.pdf[\s\S]*Type: PDF document/);
  await screen.destroy();
});

test('a presentation shows its slides with their pictures and notes', async () => {
  const screen = await openRead(documentOf('pptx', deck(Buffer.from(png(4, 4), 'base64'))), at('a.pptx'));
  assert.match(await screen.frame(), /Slide 1 of 2[\s\S]*Tides & waves[\s\S]*One more/);
  await screen.press('end');
  assert.match(await screen.frame(), /Say this/);
  await screen.press('right');
  assert.match(await screen.frame(), /Slide 2 of 2[\s\S]*Second/);
  await screen.destroy();
});

test('a slide with no title starts with its text', async () => {
  const screen = await openRead(documentOf('pptx', plainDeck()), at('b.pptx'));
  assert.match(await screen.frame(), /Slide 1 of 1[\s\S]*only text/);
});

test('what a document holds too much of is said to be left out', async () => {
  const pages = pdfObject(1, '<< /Type /Catalog /Pages 2 0 R >>') + pdfObject(2, '<< /Type /Pages /Kids [3 0 R] >>') + pdfObject(3, '<< /Type /Page /Contents 4 0 R >>');
  const pdf = await openRead(documentOf('pdf', pdfOf(pages, pdfObject(4, '', 'x'.repeat(33 * 1024 * 1024), true))), at('a.pdf'));
  assert.match(await pdf.frame(), /Not all of this page is shown/);
  assert.doesNotMatch(await pdf.frame(), /may be a scan/);
  await pdf.destroy();
  const slides = zip({
    'ppt/presentation.xml': '<p:sldId r:id="a"/>'.repeat(501),
    'ppt/_rels/presentation.xml.rels': '<Relationship Id="a" Target="slides/a.xml"/>',
    'ppt/slides/a.xml': '<a:blip r:embed="p"/>'.repeat(13),
    'ppt/slides/_rels/a.xml.rels': '<Relationship Id="p" Target="../media/a.png"/>',
    'ppt/media/a.png': Buffer.from(png(4, 4), 'base64'),
  });
  const shown = await openRead(documentOf('pptx', slides), at('c.pptx'));
  assert.match(await shown.frame(), /Only the first 500 of 501 slides are shown\.[\s\S]*Pictures of this slide that are not shown: 1\./);
  await shown.destroy();
});
