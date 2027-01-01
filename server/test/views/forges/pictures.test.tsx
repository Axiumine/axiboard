// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The pictures of a text (src/views/forges/pictures.ts, picture-view.tsx, over.tsx), with a network that is made up.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { ReactNode } from 'react';
import { MOST_PICTURE_BYTES } from '../../../src/ui/picture';
import { escapeIsHeld, useKeys } from '../../../src/ui/hooks';
import { Message } from '../../../src/ui/kit';
import { Overlaid, useOver } from '../../../src/views/forges/over';
import { usePictures } from '../../../src/views/forges/picture-view';
import { loadPicture, picturesInHtml, picturesInMarkdown, type PictureRef } from '../../../src/views/forges/pictures';
import { createFakeLink } from '../../support/fake-link';
import { createHosts, renderInShell, type Rendered } from '../../support/render-view';

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

test('the pictures of GitHub’s rendering are its img tags, each address once, the web’s alone', () => {
  const html = '<p><img alt="a &amp; b" src="https://one.example.test/a.png?x=1&amp;y=2"></p><img src="https://one.example.test/b.png"><img src="https://one.example.test/b.png"><img src="file:///etc/x"><img width="3">';
  assert.deepEqual(picturesInHtml(html), [
    { url: 'https://one.example.test/a.png?x=1&y=2', alt: 'a & b' },
    { url: 'https://one.example.test/b.png', alt: '' },
  ]);
  assert.deepEqual(picturesInHtml(''), []);
});

test('the pictures of GitLab’s Markdown are its images and tags, an upload made whole', () => {
  const text = 'See ![one](/uploads/h/one.png) and ![two](https://x.example.test/two.png "Two") <img src="https://x.example.test/three.png"> ![no]( and ![plain] text ![rel](docs/a.png)';
  assert.deepEqual(
    picturesInMarkdown(text, { host: 'git.example.test', path: 'g/p' }).map((one) => one.url),
    ['https://git.example.test/g/p/uploads/h/one.png', 'https://x.example.test/two.png', 'https://x.example.test/three.png'],
  );
  assert.deepEqual(picturesInMarkdown('![one](/uploads/h/one.png)', null), []);
});

function answering(t: TestContext, response: () => Response): string[] {
  const asked: string[] = [];
  t.mock.method(globalThis, 'fetch', (url: string) => {
    asked.push(url);
    return Promise.resolve(response());
  });
  return asked;
}

test('a picture is read as its bytes, with no page and no more than is drawn', async (t) => {
  const url = 'https://one.example.test/a.png';
  const asked = answering(t, () => new Response('abc', { headers: { 'content-type': 'image/png' } }));
  assert.equal(await loadPicture(url), Buffer.from('abc').toString('base64'));
  assert.deepEqual(asked, [url]);
  answering(t, () => new Response(null));
  assert.equal(await loadPicture(url), '');
  answering(t, () => new Response('gone', { status: 404 }));
  await assert.rejects(loadPicture(url), /The picture could not be read: 404\./);
  answering(t, () => new Response('<html>', { headers: { 'content-type': 'text/html; charset=utf-8' } }));
  await assert.rejects(loadPicture(url), /it may need your sign-in/);
  answering(t, () => new Response(new Uint8Array(MOST_PICTURE_BYTES + 1)));
  await assert.rejects(loadPicture(url), /too large to draw/);
});

const PICTURES: readonly PictureRef[] = [
  { url: 'https://one.example.test/first.png', alt: 'The first' },
  { url: 'https://one.example.test/second.png', alt: '' },
];

function Probe({ pictures }: Readonly<{ pictures: readonly PictureRef[] }>): ReactNode {
  const over = useOver();
  const show = usePictures(over);
  return (
    <Overlaid over={over} focused>
      {(live) => <Under live={live} show={() => show(pictures)} />}
    </Overlaid>
  );
}

function Under({ live, show }: Readonly<{ live: boolean; show: () => void }>): ReactNode {
  useKeys(live, [{ key: 'i', run: show }]);
  return <Message text="The page under it" />;
}

async function shown(t: TestContext, pictures: readonly PictureRef[]): Promise<Rendered> {
  const screen = await renderInShell(<Probe pictures={pictures} />, createHosts(createFakeLink(), 'probe', {}), { width: 100, height: 24 });
  t.after(() => screen.destroy());
  await screen.press('i');
  return screen;
}

test('the pictures are shown one at a time over the page, and escape goes back to it', async (t) => {
  const asked = answering(t, () => new Response(Buffer.from(PNG, 'base64'), { headers: { 'content-type': 'image/png' } }));
  const screen = await shown(t, PICTURES);
  const frame = await screen.frame();
  assert.match(frame, /Picture 1 of 2/);
  assert.match(frame, /first\.png/);
  assert.match(frame, /The first/);
  assert.doesNotMatch(frame, /The page under it/);
  await screen.press(']');
  assert.match(await screen.frame(), /Picture 2 of 2/);
  await screen.press(']');
  assert.match(await screen.frame(), /Picture 1 of 2/);
  await screen.press('[');
  assert.match(await screen.frame(), /Picture 2 of 2/);
  await screen.press('y');
  assert.match(screen.hosts.dialogs.notice.get()?.text ?? '', /Sent to the clipboard|cannot copy/);
  await screen.press('r');
  assert.ok(asked.length >= 4);
  await screen.press('escape');
  assert.match(await screen.frame(), /The page under it/);
});

test('one picture has no other to go to, and a text with none says so', async (t) => {
  answering(t, () => new Response('no', { status: 500 }));
  const screen = await shown(t, PICTURES.slice(0, 1));
  assert.match(await screen.frame(), /The picture could not be read: 500\./);
  assert.ok(!screen.hints().some((hint) => hint.label === 'next'));
  const none = await shown(t, []);
  assert.equal(none.hosts.dialogs.notice.get()?.text, 'No picture here.');
});

function Away(): ReactNode {
  const over = useOver();
  useKeys(true, [{ key: 'i', run: () => over.open(() => <Message text="Over it" />) }]);
  return (
    <Overlaid over={over} focused={false}>
      {() => <Message text="Under it" />}
    </Overlaid>
  );
}

test('a page over a page that has no keyboard leaves Escape to the others', async (t) => {
  const screen = await renderInShell(<Away />, createHosts(createFakeLink(), 'probe', {}), { width: 100, height: 24 });
  t.after(() => screen.destroy());
  await screen.press('i');
  assert.match(await screen.frame(), /Over it/);
  assert.equal(escapeIsHeld(), false);
});
