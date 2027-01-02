// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The picture component: what it draws, what it says of what it cannot, and that it gives the picture back.
import { ImageRenderable, type Renderable } from '@opentui/core';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { useState, type ReactNode } from 'react';
import { MOST_PICTURE_BYTES, Picture, PicturesOff, WholeImage } from '../../src/ui/picture';
import { createStore } from '../../src/ui/store';
import { createFakeLink } from '../support/fake-link';
import { png, pngOfRows } from '../support/png';
import { createHosts, renderInShell, type Rendered } from '../support/render-view';

const draw = (node: ReactNode): Promise<Rendered> => renderInShell(node, createHosts(createFakeLink(), 'x.y', {}), { width: 80, height: 20 });

const bytesOf = (text: string): string => Buffer.from(text, 'latin1').toString('base64');

function imageIn(node: Renderable): ImageRenderable | undefined {
  if (node instanceof ImageRenderable) return node;
  return node
    .getChildren()
    .map(imageIn)
    .find((found) => found !== undefined);
}

/** A 1 by 1 GIF. */
const GIF = 'R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==';

test('a picture is drawn with its name, type, size and pixels under it, and given back when it goes', async () => {
  const state: { set?: (base64: string | null) => void } = {};
  function Probe(): ReactNode {
    const [base64, setBase64] = useState<string | null>(png(4, 2));
    state.set = setBase64;
    return base64 === null ? (
      <text>gone</text>
    ) : (
      <Picture base64={base64} name="logo.png">
        <text>more</text>
      </Picture>
    );
  }
  const screen = await draw(<Probe />);
  assert.match(await screen.frame(), /logo\.png · PNG picture · \d+ B · 4 × 2[\s\S]*more/);
  const image = imageIn(screen.setup.renderer.root);
  assert.ok(image?.image);
  await screen.run(() => state.set?.(GIF));
  assert.match(await screen.frame(), /GIF picture · \d+ B · 1 × 1/);
  await screen.run(() => state.set?.(null));
  assert.match(await screen.frame(), /gone/);
  assert.equal(image.isDestroyed, true);
  assert.equal(image.image, null);
  await screen.destroy();
});

test('what is not a picture the terminal draws says why, with its name, type and size', async () => {
  for (const [name, said] of [
    ['drawing.svg', 'SVG picture'],
    ['noname', 'Picture'],
  ] as const) {
    const screen = await draw(<Picture base64={bytesOf('<svg/>')} name={name} />);
    const frame = await screen.frame();
    assert.ok(frame.includes(`The terminal cannot show this file. ${name} · ${said} · 6 B`), frame);
    assert.equal(imageIn(screen.setup.renderer.root), undefined);
    await screen.destroy();
  }
});

test('a picture that is not whole is not given to the decoder: it falls back to what the caller draws', async () => {
  for (const head of ['\u0089PNG broken', '\u00ff\u00d8\u00ff broken', 'RIFF....WEBP broken', 'GIF89a broken']) {
    const screen = await draw(<Picture base64={bytesOf(head)} name="a" fallback={(reason) => <text>{`no: ${reason}`}</text>} />);
    assert.match(await screen.frame(), /no: The picture is damaged\./);
    assert.equal(imageIn(screen.setup.renderer.root), undefined);
    await screen.destroy();
  }
});

test('a PNG whose data does not match its size is said to be damaged, with its name, type and size, and the screen goes on', async () => {
  // One row of data under a header that says four, and four under a header that says one.
  for (const [height, rows] of [
    [4, 1],
    [1, 4],
  ] as const) {
    const base64 = pngOfRows(height, rows);
    const screen = await draw(<Picture base64={base64} name="cut.png" />);
    const frame = await screen.frame();
    assert.match(frame, /The picture is damaged\. cut\.png · PNG picture · \d+ B/);
    assert.equal(imageIn(screen.setup.renderer.root), undefined);
    await screen.destroy();
  }
});

test('what is whole and the decoder refuses all the same says why, by its reason', async () => {
  // A GIF of a screen and its trailer, with no picture: of this version, of one there is none of, and of a huge screen.
  const empty = (version: string, side: number): string => Buffer.from([...Buffer.from(version), side, side, side, side, 0, 0, 0, 0x3b]).toString('base64');
  for (const [base64, said] of [
    [empty('GIF89a', 1), /The picture is damaged\. no\.gif · GIF picture/],
    [empty('GIF80a', 1), /The terminal cannot show this file\. no\.gif · GIF picture/],
    [empty('GIF89a', 0xff), /The picture is too large to draw\. no\.gif/],
  ] as const) {
    const screen = await draw(<Picture base64={base64} name="no.gif" />);
    assert.match(await screen.frame(), said);
    await screen.destroy();
  }
});

test('once the pictures are off none is drawn: each says so, or shows what stands in its place', async () => {
  const off = createStore(false);
  const bytes = new Uint8Array(Buffer.from(png(4, 4), 'base64'));
  const screen = await draw(
    <PicturesOff.Provider value={off}>
      <box flexDirection="column" flexGrow={1}>
        <Picture base64={png(4, 4)} name="logo.png" />
        <WholeImage bytes={bytes} instead={<text>AB</text>} width={2} height={1} />
        <WholeImage bytes={new Uint8Array(Buffer.from(pngOfRows(4, 1), 'base64'))} width={2} height={1} />
      </box>
    </PicturesOff.Provider>,
  );
  assert.doesNotMatch(await screen.frame(), /AB|Pictures are off/);
  await screen.run(() => off.set(() => true));
  assert.match(await screen.frame(), /Pictures are off since the screen could not be drawn\. logo\.png[\s\S]*AB/);
  assert.equal(imageIn(screen.setup.renderer.root), undefined);
  await screen.destroy();
});

test('only this file draws an image: what is not a whole picture never reaches the decoder', () => {
  const source = fileURLToPath(new URL('../../src', import.meta.url));
  // Without its comment lines, which may name the element.
  const code = (file: string): string =>
    readFileSync(join(source, file), 'utf8')
      .split('\n')
      .filter((line) => !line.trimStart().startsWith('//'))
      .join('\n');
  const drawing = readdirSync(source, { recursive: true, encoding: 'utf8' }).filter((file) => /\.tsx?$/.test(file) && /<image[\s/]/.test(code(file)));
  assert.deepEqual(drawing, [join('ui', 'picture.tsx')]);
});

test('a picture of too many bytes or too many pixels says it is too large', async () => {
  const heavy = Buffer.alloc(MOST_PICTURE_BYTES + 1);
  heavy.write('\u0089PNG', 'latin1');
  for (const base64 of [heavy.toString('base64'), png(20_000, 1)]) {
    const screen = await draw(<Picture base64={base64} name="big.png" />);
    assert.match(await screen.frame(), /The picture is too large to draw\./);
    await screen.destroy();
  }
});
